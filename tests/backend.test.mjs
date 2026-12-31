/*
 * The real backend/Code.gs, run against the pretend Google in tools/dev-server.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { CODE, build, read } from '../tools/build-backend.mjs';
import { fakeGoogle, playRun } from '../tools/dev-server.mjs';

const require = createRequire(import.meta.url);
const Engine = require('../js/engine.js');
const JakeEngine = require('../js/jake.js');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const HEADERS = ['When', 'Name', 'Score', 'Scenes', 'Best streak', 'Player', 'Run', 'Hide'];
const [WHEN, NAME, SCORE, , , PLAYER, RUN, HIDE] = HEADERS.map((_, i) => i + 1);

const pidOf = (player) => createHash('md5').update(player).digest('hex');
const tagOf = (pid) => createHash('sha256').update(pid).digest('hex').slice(0, 10);

// A run without mistakes. More scenes, more points.
const run = (scenes, seed = scenes) => playRun(seed, { scenes });
const jakeRun = (scenes, seed = scenes) => playRun(seed, { scenes, rules: JakeEngine });

// What the page posts for a run, with anything in it changed.
const entry = ({ seed, moves, score }, name = 'ANN', changes = {}) => (
  { v: Engine.VERSION, pid: pidOf(name), name, seed, moves, score, ...changes }
);
const jakeEntry = (played, name, changes) => entry(played, name, { v: JakeEngine.VERSION, game: 'jake', ...changes });

const names = (rows) => rows.map((row) => row.name);
const linesOf = (google, tab) => google.sheet(tab).values().slice(1);
const scoreLines = (google) => linesOf(google, 'Scores');
const tabs = (google) => google.book.sheets.map((sheet) => sheet.name);
const NOBODY_YET = { all: [], week: [], players: 0 };

// ------------------------------------------------------------------ Code.gs

test('Code.gs is up to date', () => {
  assert.ok(read(CODE) === build(), 'engine.js, jake.js or server.js has changed since. Run "npm run build".');
});

test('Code.gs asks Google for its own Sheet and nothing more', () => {
  // Google reads the source to decide what the owner has to allow.
  const code = read(CODE);
  assert.equal(code.split('\n')[0], '/** @OnlyCurrentDoc */');
  assert.doesNotMatch(code, /\b(DriveApp|MailApp|GmailApp|UrlFetchApp|ScriptApp|HtmlService|Session|getUi|openByUrl)\b/);
});

test('pasting it twice does no harm', () => {
  const code = read(CODE);
  assert.equal(fakeGoogle({ code: `${code}\n${code}` }).get().ok, true);
});

// ----------------------------------------------------------------- contract

test('the first visitor finds an empty board, and the owner a Sheet that is ready', () => {
  const google = fakeGoogle();
  assert.deepEqual(google.get(), {
    ok: true, v: Engine.VERSION, ...NOBODY_YET, jake: { v: JakeEngine.VERSION, ...NOBODY_YET }
  });
  assert.deepEqual(tabs(google), ['Scores', 'Jake Mode', 'Sheet1']);
  for (const tab of ['Scores', 'Jake Mode']) {
    assert.deepEqual(google.sheet(tab).values(), [HEADERS]);
    assert.equal(google.sheet(tab).frozen, 1);
    assert.match(google.sheet(tab).lines[500][WHEN - 1].format, /yyyy/);
  }
});

test('a posted run lands in the Sheet and on both boards', () => {
  const google = fakeGoogle();
  const played = playRun(7, { scenes: 12, slip: 6 });
  const { seed, moves, score, scenes, bestStreak } = played;
  assert.deepEqual(google.post(entry(played)), { ok: true, score, rank: 1, players: 1, best: score });

  const tag = tagOf(pidOf('ANN'));
  const [[when, name, points, answered, streak, player, stored, hide]] = scoreLines(google);
  assert.ok(Math.abs(when - Date.now()) < MINUTE);
  assert.deepEqual([name, points, answered, streak, player, hide], ['ANN', score, scenes, bestStreak, tag, '']);
  assert.deepEqual(JSON.parse(stored), { seed, moves });

  // A page from before Jake reads all but the last of these.
  const row = { name: 'ANN', score, scenes, streak: bestStreak, at: when.getTime(), tag };
  assert.deepEqual(google.get(), {
    ok: true, v: Engine.VERSION, all: [row], week: [row], players: 1, jake: { v: JakeEngine.VERSION, ...NOBODY_YET }
  });
});

test('the longest run there is fits', () => {
  const longest = { scenes: Infinity, ms: Infinity };
  const played = [playRun(1, longest), playRun(1, { ...longest, rules: JakeEngine })];
  for (const { scenes } of played) assert.equal(scenes, Engine.MAX_SCENES);
  assert.equal(fakeGoogle().post(entry(played[0])).score, played[0].score);
  assert.equal(fakeGoogle().post(jakeEntry(played[1])).score, played[1].score);
});

test('a player is known by the start of a SHA-256, and the secret behind it stays secret', () => {
  const google = fakeGoogle();
  const players = Array.from({ length: 40 }, (_, i) => `P${i}`);
  players.forEach((name, i) => google.post(entry(run(3, i), name)));
  const board = google.get();
  assert.deepEqual(new Set(board.all.map((row) => row.tag)), new Set(players.map((name) => tagOf(pidOf(name)))));
  const everywhere = JSON.stringify([board, google.sheet().values(), [...google.cache], [...google.properties]]);
  for (const name of players) assert.ok(!everywhere.includes(pidOf(name)));
});

test('friends who share a phone each get their own row', () => {
  const google = fakeGoogle();
  const post = (scenes, name) => google.post(entry(run(scenes), 'one phone', { name }));
  assert.deepEqual(post(8, 'BOB'), { ok: true, score: run(8).score, rank: 1, players: 1, best: run(8).score });
  assert.deepEqual(post(4, 'ANN'), { ok: true, score: run(4).score, rank: 2, players: 2, best: run(4).score });
  assert.deepEqual(post(9, 'ANN'), { ok: true, score: run(9).score, rank: 1, players: 2, best: run(9).score });
  assert.equal(post(3, 'bob ').rank, 2, 'the same Bob');
  const { all, week } = google.get();
  assert.deepEqual([names(all), names(week)], [['ANN', 'BOB'], ['ANN', 'BOB']]);
});

test('one row per player, their best, and the first to a score stays in front', () => {
  const google = fakeGoogle();
  for (const [name, scenes] of [['ANN', 5], ['BOB', 8], ['CAT', 8], ['ANN', 6], ['ANN', 4]]) {
    google.post(entry(run(scenes), name));
    google.ahead += 1000;
  }
  const { all, players } = google.get();
  const best = [['BOB', run(8).score], ['CAT', run(8).score], ['ANN', run(6).score]];
  assert.deepEqual(all.map((row) => [row.name, row.score]), best);
  assert.equal(players, 3);
  assert.equal(scoreLines(google).length, 5);
});

test('the answer is where the player stands, whatever this run was worth', () => {
  const google = fakeGoogle();
  google.post(entry(run(10), 'ANN'));
  google.post(entry(run(7), 'BOB'));
  const worse = run(3);
  assert.deepEqual(google.post(entry(worse, 'BOB')), { ok: true, score: worse.score, rank: 2, players: 2, best: run(7).score });
});

test('a board shows fifty rows and counts everybody', () => {
  const google = fakeGoogle();
  for (let i = 1; i <= 55; i++) {
    assert.equal(google.post(entry(run(i % 9 + 1, i), `P${i}`)).players, i);
    google.ahead += 5000;
  }
  const { all, week, players } = google.get();
  assert.deepEqual([all.length, week.length, players], [50, 50, 55]);
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].score >= all[i].score);
});

test('the week is the last seven days', () => {
  const google = fakeGoogle();
  google.post(entry(run(10), 'ANN'));
  google.ahead += 6 * DAY;
  google.post(entry(run(5), 'BOB'));
  assert.deepEqual(names(google.get().week), ['ANN', 'BOB']);
  google.ahead += 2 * DAY;
  assert.deepEqual(names(google.get().week), ['BOB']);
  google.post(entry(run(3), 'ANN'));
  assert.deepEqual(names(google.get().week), ['BOB', 'ANN']);
  assert.deepEqual(google.get().all.map((row) => row.score), [run(10).score, run(5).score]);
});

test('the same run again is not a second score', () => {
  const google = fakeGoogle();
  const played = run(6);
  google.post(entry(run(9), 'BOB'));
  const first = google.post(entry(played));
  google.post(entry(run(9, 1), 'CAT'));
  const again = { ...first, rank: 3, players: 3, duplicate: true };
  assert.deepEqual(google.post(entry(played)), again);
  assert.deepEqual(google.post(entry(run(4, played.seed))), again, 'cut short');
  assert.deepEqual(google.post(entry(played, 'ANN', { name: 'ANNIE' })), again, 'under another name');
  assert.equal(scoreLines(google).length, 3);

  assert.equal(google.post(entry(played, 'DAN')).duplicate, undefined, 'the same bathrooms, another player');
  for (const seed of [123, 12, 23, 1]) assert.equal(google.post(entry(run(2, seed))).duplicate, undefined, `seed ${seed}`);
});

// --------------------------------------------------------------- jake mode

test('Jake has a tab and a board of his own', () => {
  const google = fakeGoogle();
  google.post(entry(run(9), 'ANN'));
  google.post(entry(run(4), 'BOB'));
  const played = playRun(7, { scenes: 12, slip: 6, rules: JakeEngine });
  const { seed, moves, score, scenes, bestStreak } = played;
  assert.deepEqual(google.post(jakeEntry(played, 'BOB')), { ok: true, score, rank: 1, players: 1, best: score });
  assert.equal(google.post(jakeEntry(jakeRun(3), 'CAT')).rank, 2);

  assert.deepEqual(scoreLines(google).map((line) => line[NAME - 1]), ['ANN', 'BOB']);
  const [[when, name, points, answered, streak, player, stored, hide], second] = linesOf(google, 'Jake Mode');
  assert.deepEqual([name, points, answered, streak, player, hide], ['BOB', score, scenes, bestStreak, tagOf(pidOf('BOB')), '']);
  assert.deepEqual(JSON.parse(stored), { seed, moves });
  assert.equal(second[NAME - 1], 'CAT');

  const { v, all, players, jake } = google.get();
  assert.deepEqual([v, names(all), players], [Engine.VERSION, ['ANN', 'BOB'], 2]);
  assert.deepEqual([jake.v, names(jake.all), names(jake.week), jake.players], [JakeEngine.VERSION, ['BOB', 'CAT'], ['BOB', 'CAT'], 2]);
  assert.deepEqual(jake.all[0], { name: 'BOB', score, scenes, streak: bestStreak, at: when.getTime(), tag: tagOf(pidOf('BOB')) });
});

test('polite manners are worth nothing to Jake, and his are worth nothing elsewhere', () => {
  const google = fakeGoogle();
  const [polite, rude] = [run(6), jakeRun(6)];
  for (const sent of [jakeEntry(polite), entry(rude), jakeEntry(rude, 'ANN', { score: rude.score + 1 }),
    jakeEntry(rude, 'ANN', { moves: rude.moves.map(([choice]) => [choice, 1]) }), jakeEntry({ ...rude, moves: [] })]) {
    assert.deepEqual(google.post(sent), { ok: false, error: 'invalid' });
  }
  assert.deepEqual(tabs(google), ['Sheet1'], 'the Sheet was not even opened');
  // Two versions that each belong to the other game.
  assert.deepEqual(google.post(jakeEntry(rude, 'ANN', { v: Engine.VERSION })), { ok: false, error: 'version', v: JakeEngine.VERSION });
  assert.deepEqual(google.post(entry(polite, 'ANN', { v: JakeEngine.VERSION })), { ok: false, error: 'version', v: Engine.VERSION });
});

test('the same bathrooms count once in each game', () => {
  const google = fakeGoogle();
  for (const duplicate of [undefined, true]) {
    assert.equal(google.post(entry(run(5))).duplicate, duplicate);
    assert.equal(google.post(jakeEntry(jakeRun(5))).duplicate, duplicate);
  }
  assert.deepEqual([scoreLines(google).length, linesOf(google, 'Jake Mode').length], [1, 1]);
});

test('names have to be decent here, too, and a flood is a flood', () => {
  const google = fakeGoogle();
  google.ahead = MINUTE - (Date.now() % MINUTE); // a fresh minute
  assert.deepEqual(google.post(jakeEntry(jakeRun(3), 'ANN', { name: rot13('FUVG') })), { ok: false, error: 'name' });
  let taken = 0;
  while (google.post((taken % 2 ? jakeEntry : entry)((taken % 2 ? jakeRun : run)(1, taken), `P${taken}`)).ok) taken++;
  assert.ok(taken >= 30 && taken <= 120, `${taken} in a minute`);
});

test('a Sheet from before Jake gets his tab, and keeps what it has', () => {
  const google = threeScores();
  google.sheet().name = 'Leaderboard';
  const before = google.sheet('Leaderboard').values();
  google.ahead += MINUTE;
  assert.deepEqual(tabs(google), ['Leaderboard', 'Sheet1'], 'nobody has asked for Jake yet');
  const { all, jake } = google.get();
  assert.deepEqual([names(all), jake.all], [['ANN', 'BOB', 'CAT'], []]);
  assert.deepEqual(tabs(google), ['Leaderboard', 'Jake Mode', 'Sheet1']);
  assert.deepEqual(google.sheet('Leaderboard').values(), before);
});

test('the owner can do with his tab whatever they like', () => {
  const google = threeScores();
  for (const [name, scenes] of [['DAN', 9], ['EVE', 5], ['FAY', 3]]) google.post(jakeEntry(jakeRun(scenes), name));
  const jakes = () => { google.ahead += MINUTE; return names(google.get().jake.all).join(); };
  google.sheet('Jake Mode').type(3, HIDE, 'x');
  assert.equal(jakes(), 'DAN,FAY');
  google.sheet('Jake Mode').name = 'That guy';
  assert.equal(jakes(), 'DAN,FAY');
  assert.equal(google.post(jakeEntry(jakeRun(4), 'GUS')).rank, 2);
  assert.equal(jakes(), 'DAN,GUS,FAY');
  google.book.sheets.reverse();
  assert.equal(jakes(), 'DAN,GUS,FAY');
  google.book.sheets = google.book.sheets.filter((sheet) => sheet.name !== 'That guy');
  assert.equal(jakes(), '');
  assert.deepEqual(names(google.get().all), ['ANN', 'BOB', 'CAT']);
  assert.deepEqual(scoreLines(google).map((line) => line[NAME - 1]), ['ANN', 'BOB', 'CAT']);
});

test('a tab the owner made by hand will do, whatever its capitals', () => {
  for (const name of ['Jake Mode', 'JAKE MODE']) {
    const google = threeScores();
    google.sheet('Sheet1').name = name;
    google.ahead += MINUTE;
    assert.equal(google.get().players, 3);
    assert.equal(google.post(jakeEntry(jakeRun(5), 'DAN')).rank, 1);
    assert.deepEqual([tabs(google), linesOf(google, name).length], [['Scores', name], 1]);
  }
});

// ------------------------------------------------------------ hostile input

test('nothing but a real run gets in', () => {
  const google = fakeGoogle();
  const played = run(6);
  const { moves, score } = played;
  const wrong = {
    v: [undefined, null, String(Engine.VERSION), [Engine.VERSION], {}],
    pid: [undefined, null, 5, '', 'abc', 'A'.repeat(32), 'g'.repeat(32), 'a'.repeat(33), ` ${'a'.repeat(32)}`, ['a'.repeat(32)]],
    name: [undefined, null, 5, true, {}, ['ANN'], 'A'.repeat(1e5)],
    seed: [undefined, null, String(played.seed), -1, 1.5, 2 ** 32, 1e99, played.seed + 1, [played.seed], {}],
    moves: [undefined, null, 'all of them', {}, [], [[]], [null], { ...moves, length: moves.length },
      moves.slice(1), Array(1e4).fill(moves[0]), moves.map(([choice]) => [choice, 1]), moves.map(([choice]) => [choice, 1e9]),
      moves.map(([, ms]) => [99, ms]), moves.map(([choice, ms]) => [String(choice), ms]),
      moves.map(([choice, ms]) => [choice, ms, 'hello'])],
    score: [undefined, null, 0, -score, score + 1, score - 1, score * 10, String(score), [score], {}]
  };
  const games = [null, 0, '', 'rush', 'Jake', 'constructor', '__proto__', ['jake'], {}];
  for (const [field, values] of Object.entries(wrong)) {
    for (const value of values) {
      const answer = google.post(entry(played, 'ANN', { [field]: value }));
      assert.deepEqual(answer, { ok: false, error: 'invalid' }, `${field}: ${JSON.stringify(value)?.slice(0, 80)}`);
    }
  }
  assert.equal(google.sheet(), undefined, 'the Sheet was not even opened');
  assert.equal(google.properties.size, 0, 'and nothing went wrong inside');
  // Whatever else it is called, it is Rush Hour.
  for (const game of games) assert.equal(google.post(entry(played, 'ANN', { game })).score, score);
  assert.deepEqual([scoreLines(google).length, google.sheet('Jake Mode')], [1, undefined]);
});

test('nonsense gets an answer, never an error page', () => {
  const google = fakeGoogle();
  const bodies = ['', ' ', '{', 'null', 'true', '7', '"hello"', '[]', '{}', '<h1>hello</h1>', '\u0000', '['.repeat(4000),
    '{"__proto__":{"v":1}}'];
  for (const body of bodies) assert.deepEqual(google.post(body), { ok: false, error: 'invalid' }, body.slice(0, 40));
  for (const event of [undefined, null, {}, { postData: null }, { postData: {} }, { postData: { contents: 7 } }]) {
    const { text, type } = google.call('doPost', event);
    assert.equal(type, 'application/json');
    assert.deepEqual(JSON.parse(text), { ok: false, error: 'invalid' });
  }
  assert.equal(JSON.parse(google.call('doGet').text).ok, true);
  assert.equal(google.properties.has('LAST_ERROR'), false);
});

test('a run that earned nothing is not recorded', () => {
  const google = fakeGoogle();
  const played = playRun(3, { slip: 1 });
  assert.deepEqual([played.score, played.scenes], [0, Engine.MAX_DIGNITY]);
  assert.deepEqual(google.post(entry(played)), { ok: false, error: 'invalid' });
});

test('a page with other rules is told so', () => {
  const google = fakeGoogle();
  for (const v of [Engine.VERSION + 1, Engine.VERSION - 1, 0.5]) {
    assert.deepEqual(google.post(entry(run(3), 'ANN', { v })), { ok: false, error: 'version', v: Engine.VERSION });
  }
});

// -------------------------------------------------------------------- names

test('names are tidied up', () => {
  const google = fakeGoogle();
  const tidy = [
    ['  bob   smith ', 'BOB SMITH'], ['', 'ANON'], ['   ', 'ANON'], ['\u{1F6BD}\u{1F4A9}', 'ANON'], ['\u5C0F\u4FBF', 'ANON'],
    ['Zo\u00EB', 'ZOE'], ['\uFF22\uFF2F\uFF22', 'BOB'], ['O\u2019Brien', "O'BRIEN"], ['A\u2014B', 'A-B'], ['A\tB\nC', 'A B C'],
    ['ABCDEFGHIJKLM', 'ABCDEFGHIJ'], ['ABCDEFGHI JKL', 'ABCDEFGHI'], ['<b>Al</b>', 'BALB'], ['who?!', 'WHO?!'], ['=1+1', '11']
  ];
  tidy.forEach(([typed, shown], i) => {
    assert.equal(google.post(entry(run(3, i), `P${i}`, { name: typed })).ok, true);
    assert.equal(scoreLines(google)[i][NAME - 1], shown);
  });
});

// In ROT13, like the list in server.js.
const rot13 = (words) => words.replace(/[A-Z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 52) % 26 + 65));

test('some names are refused, disguised or not', () => {
  const google = fakeGoogle();
  const plain = 'SHPX,SHPXRE,ZBSHPXRE,FUVG,FUVGURNQ,OHYYFUVG,PHAG,PHAGF,OVGPU,OVGPURF,NFFUBYR,PBPX,PBPXF,CHFFL,GJNG,JUBER,FYHG,' +
    'AVTTRE,AVTTN,SNTTBG,SNT,XVXR,PUVAX,FCVP,TBBX,ERGNEQ,ERGNEQRQ,GENAAL,ANMV,UVGYRE,ENCVFG,CRQB,XXX';
  const disguised = 'FU1G,FU!G,5U1G,P0PX,O1GPU,N55UBYR,A1TT3E,4FFUBYR,UVGY3E,S.H.P.X,S H P X,S_H-P_X,F U 1 G,SHHHPX,SHPXXX,PHHAG,' +
    'K SHPX K,SHPX LBH,LBH FYHG,FYHG!,FUVG 99,99 PBPX,PBPX7,1FUVG1';
  for (const name of rot13(`${plain},${disguised}`).split(',')) {
    assert.deepEqual(google.post(entry(run(3), 'ANN', { name })), { ok: false, error: 'name' }, rot13(name));
  }
  assert.equal(google.sheet(), undefined);
});

test('bathroom humour is welcome, and so are people whose names only look suspicious', () => {
  const google = fakeGoogle();
  const fine = 'PEE,POOP,POO,BUTT,WIZZ,WEE WEE,FART,TURD,PISS,TINKLE,NO 1,NUMBER 2,BIG GUY,HOT WATER,SALTWATER,FLUSH IT,PLUNGER,' +
    'ASS,BASS,GLASS,CASSIE,DICK,DICKENS,HARSHIT,AKSHITA,MATSUSHITA,FUKUDA,FUKS,PHUC,NIGEL,NIGER,NIGERIA,SNIGDHA,ASHKENAZI,NAZIR,' +
    'SLUTSKY,PAKISTAN,JAPAN,JAAP,RAPPE,GRAPE,DRAPER,THERAPIST,TORPEDO,RACCOON,TYCOON,COCOON,SPICE,SPICY,HOSPICE,COCKTAIL,PEACOCK,' +
    'HANCOCK,PUSSYCAT,WHITTLER,HOMER,THOMAS,CUCUMBER,DOCUMENT,WOGAN,DAGOBAH,KIDD,SCUNTHORPE,VAN DYKE,MAINE COON,CUM LAUDE,' +
    'BIT CHILLY,BRET ARDEN,WHO REALLY,A 55,1337,8008135,B0B,X,?,!!!,...,- -,\'TIS';
  fine.split(',').forEach((name, i) => {
    google.ahead += 5000;
    assert.equal(google.post(entry(run(1, i), `P${i}`, { name })).ok, true, name);
    assert.equal(scoreLines(google)[i][NAME - 1], name);
  });
});

test('a name or a tag is text, however much it looks like something else', () => {
  const lookalikes = ['007', '1E5', '1.5', '.5', '-5', '0', 'TRUE', 'FALSE', '3-2', '1-1-2026', '1.2.3', 'MAY 5', 'DEC 2026',
    'NAN', "'TIS", "'", "''"];
  // One tag in a hundred is all digits, or digits with an E in the middle.
  const digits = [];
  for (let i = 0; digits.length < 6; i++) if (isFinite(tagOf(pidOf(`N${i}`)))) digits.push(`N${i}`);

  // The owner may have set the columns to Plain text, where an apostrophe may or may not stick.
  for (const [format, sticky] of [['', true], ['', false], ['@', true], ['@', false]]) {
    const google = Object.assign(fakeGoogle(), { sticky });
    google.get();
    google.sheet().lines.forEach((line) => [NAME, PLAYER, RUN].forEach((column) => { line[column - 1].format = format; }));
    const posted = [...lookalikes.map((name, i) => [name, `P${i}`]), ...digits.map((player) => ['ANN', player])];
    posted.forEach(([name, player], i) => google.post(entry(run(3, i), player, { name })));

    const expected = posted.map(([name, player]) => [name, tagOf(pidOf(player))]);
    assert.deepEqual(scoreLines(google).map((line) => [line[NAME - 1], line[PLAYER - 1]]), expected);
    google.ahead += MINUTE;
    assert.deepEqual(google.get().all.map((row) => [row.name, row.tag]), expected);
    posted.forEach(([, player], i) => assert.equal(google.post(entry(run(3, i), player)).duplicate, true));
  }
});

// ---------------------------------------------------------------- the owner

// ANN, BOB and CAT in lines 2, 3 and 4, best first. CAT has as many points as BOB.
function threeScores() {
  const google = fakeGoogle();
  for (const [name, scenes] of [['ANN', 10], ['BOB', 7], ['CAT', 7]]) {
    google.post(entry(run(scenes), name));
    google.ahead += 1000;
  }
  return google;
}

const COLUMN_TYPES = ['string', 'number', 'number', 'number', 'number', 'string']; // name, score, scenes, streak, at, tag
const blankLine = (sheet) => sheet.lines.at(-1).map((cell) => ({ ...cell, value: '' }));

// What the owner does, who is on the board a minute later, and who on the week's if that differs.
const EDITS = {
  'deletes a row': [(sheet) => sheet.lines.splice(2, 1), 'ANN,CAT'],
  'deletes every score': [(sheet) => sheet.lines.splice(1, 3), ''],
  'sorts upside down': [(sheet) => sheet.lines.splice(1, 3, ...sheet.lines.slice(1, 4).reverse()), 'ANN,BOB,CAT'],
  'sorts the header in too': [(sheet) => sheet.lines.splice(0, 4, ...sheet.lines.slice(0, 4).reverse()), 'ANN,BOB,CAT'],
  'leaves gaps': [(sheet) => [4, 3, 2, 1].forEach((line) => sheet.lines.splice(line, 0, blankLine(sheet))), 'ANN,BOB,CAT'],
  'deletes the header': [(sheet) => sheet.lines.splice(0, 1), 'ANN,BOB,CAT'],
  'deletes the empty rows': [(sheet) => sheet.lines.splice(4), 'ANN,BOB,CAT'],
  'changes a name': [(sheet) => sheet.type(3, NAME, 'robert the bold'), 'ANN,ROBERT THE,CAT'],
  'changes a name to a number': [(sheet) => sheet.type(3, NAME, '007'), 'ANN,7,CAT'],
  'changes a name to a date': [(sheet) => sheet.type(3, NAME, 'May 5'), 'ANN,TUE MAY 05,CAT'],
  'changes a name to a formula': [(sheet) => sheet.type(3, NAME, '=A1'), 'ANN,ERROR!,CAT'],
  'empties a name': [(sheet) => sheet.type(3, NAME, ''), 'ANN,ANON,CAT'],
  'types x in Hide': [(sheet) => sheet.type(3, HIDE, 'x'), 'ANN,CAT'],
  'types a reason in Hide': [(sheet) => sheet.type(3, HIDE, 'no'), 'ANN,CAT'],
  'types a number in Hide': [(sheet) => sheet.type(3, HIDE, '0'), 'ANN,CAT'],
  'types a space in Hide': [(sheet) => sheet.type(3, HIDE, ' '), 'ANN,BOB,CAT'],
  'makes Hide checkboxes': [(sheet) => sheet.lines.forEach((line, i) => { line[HIDE - 1].value = i === 2; }), 'ANN,CAT'],
  'changes a score': [(sheet) => sheet.type(4, SCORE, '1000000'), 'CAT,ANN,BOB'],
  'breaks a score': [(sheet) => sheet.type(3, SCORE, 'lots'), 'ANN,CAT'],
  'makes a score negative': [(sheet) => sheet.type(3, SCORE, '-5'), 'ANN,CAT'],
  'breaks a date': [(sheet) => sheet.type(3, WHEN, 'yesterday'), 'ANN,BOB,CAT', 'ANN,CAT'],
  'empties Player': [(sheet) => [2, 3].forEach((line) => sheet.type(line, PLAYER, '')), 'ANN,BOB,CAT'],
  'empties Run': [(sheet) => sheet.type(3, RUN, ''), 'ANN,BOB,CAT'],
  'adds a score by hand': [
    (sheet) => { sheet.type(5, NAME, 'gran'); sheet.type(5, SCORE, '5'); }, 'ANN,BOB,CAT,GRAN', 'ANN,BOB,CAT'],
  'writes notes underneath': [(sheet) => sheet.type(9, NAME, 'remember to buy soap'), 'ANN,BOB,CAT'],
  'writes notes to the side': [(sheet) => sheet.type(2, 12, 'suspicious'), 'ANN,BOB,CAT'],
  'leaves a filter on': [(sheet) => { sheet.filter = true; }, 'ANN,BOB,CAT'],
  'renames the tab': [(sheet) => { sheet.name = 'Leaderboard'; }, 'ANN,BOB,CAT'],
  'renames the tab in capitals': [(sheet) => { sheet.name = 'SCORES'; }, 'ANN,BOB,CAT']
};

for (const [what, [edit, all, week = all]] of Object.entries(EDITS)) {
  test(`nothing breaks when the owner ${what}`, () => {
    const google = threeScores();
    const sheet = google.sheet();
    edit(sheet);
    google.ahead += MINUTE;
    const board = google.get();
    assert.deepEqual([names(board.all).join(), names(board.week).join()], [all, week]);
    for (const row of board.all) assert.deepEqual(Object.values(row).map((value) => typeof value), COLUMN_TYPES);

    // The next score goes on a line of its own, under everything else.
    const before = sheet.values().filter((line) => line.slice(0, 7).join(''));
    assert.equal(google.post(entry(run(1), 'DAN')).ok, true);
    const after = sheet.values().filter((line) => line.slice(0, 7).join(''));
    assert.deepEqual(after.slice(0, -1), before);
    assert.equal(after.at(-1)[NAME - 1], 'DAN');
    for (const wait of [0, MINUTE]) {
      google.ahead += wait;
      for (const rows of [google.get().all, google.get().week]) assert.ok(names(rows).includes('DAN'));
    }
    assert.equal(google.properties.has('LAST_ERROR'), false);
  });
}

test('nothing breaks when the owner clears or deletes the whole tab', () => {
  const clear = (google) => google.sheet().lines.forEach((line) => line.forEach((cell) => { cell.value = ''; }));
  const remove = (google) => { google.book.sheets.shift(); };
  for (const wipe of [clear, remove]) {
    const google = threeScores();
    wipe(google);
    google.ahead += MINUTE;
    assert.equal(google.get().players, 0);
    assert.deepEqual(google.sheet().values(), [HEADERS]);
    assert.equal(google.post(entry(run(3))).rank, 1);
  }
});

test('checkboxes down to the last row do not push new scores to the bottom', () => {
  const google = threeScores();
  google.sheet().lines.slice(1).forEach((line) => { line[HIDE - 1].value = false; });
  google.post(entry(run(1), 'DAN'));
  assert.equal(google.sheet().lines[4][NAME - 1].value, 'DAN');
});

test('a hidden score stays hidden, and the player is not told', () => {
  const google = threeScores();
  google.sheet().type(3, HIDE, 'x');
  const answer = google.post(entry(run(7), 'BOB'));
  assert.deepEqual(answer, { ok: true, score: run(7).score, rank: 2, players: 3, best: run(7).score, duplicate: true });
  assert.deepEqual(names(google.get().all), ['ANN', 'CAT']);
  assert.equal(google.get().players, 2);
  google.post(entry(run(5), 'BOB'));
  assert.deepEqual(names(google.get().all), ['ANN', 'CAT', 'BOB'], 'only that one run was hidden');
});

// ------------------------------------------------------------ Google's moods

test('the Sheet is read once a minute at most, and a new score shows at once', () => {
  const google = threeScores();
  google.ahead += MINUTE;
  google.get();
  const { reads } = google;
  google.sheet().type(2, NAME, 'ANNA');
  google.ahead += MINUTE - 1000;
  assert.equal(google.get().all[0].name, 'ANN');
  assert.equal(google.reads, reads);
  google.ahead += 1000;
  assert.equal(google.get().all[0].name, 'ANNA');

  google.post(entry(run(12), 'DAN'));
  assert.equal(google.get().all[0].name, 'DAN');
});

test('when the lock cannot be had, the answer is busy and nothing is written', () => {
  const google = threeScores();
  google.get();
  google.jammed = true;
  assert.deepEqual(google.post(entry(run(12), 'DAN')), { ok: false, error: 'busy' });
  assert.equal(google.get().players, 3, 'the cached board does not need the lock');
  google.ahead += MINUTE;
  assert.deepEqual(google.get(), { ok: false, error: 'busy' });
  assert.equal(scoreLines(google).length, 3);
  google.jammed = false;
  assert.equal(google.post(entry(run(12), 'DAN')).rank, 1);
});

test('a flood of scores is turned away until the next minute', () => {
  const google = fakeGoogle();
  google.ahead = MINUTE - (Date.now() % MINUTE); // a fresh minute
  const post = (i) => google.post(entry(run(1, i), `P${i}`));
  let taken = 0;
  while (post(taken).ok) taken++;
  assert.deepEqual(post(taken), { ok: false, error: 'busy' });
  assert.equal(scoreLines(google).length, taken);
  assert.ok(taken >= 30 && taken <= 120, `${taken} in a minute`);
  google.ahead += MINUTE;
  assert.equal(post(taken).ok, true);
});

test('when Google trips up, the player gets JSON and the owner a note', () => {
  const google = threeScores();
  google.ahead += MINUTE;
  google.broken = true;
  assert.deepEqual(google.get(), { ok: false, error: 'server' });
  assert.deepEqual(google.post(entry(run(12), 'DAN')), { ok: false, error: 'server' });
  assert.match(google.properties.get('LAST_ERROR'), /^\d{4}-\d\d-\d\dT.* Error: Service Spreadsheets failed/);
  google.broken = false;
  assert.equal(google.post(entry(run(12), 'DAN')).rank, 1, 'the lock was let go');
});

test('a script that was not made from a Sheet tells the owner', () => {
  const google = fakeGoogle();
  google.book = null;
  assert.deepEqual(google.get(), { ok: false, error: 'server' });
  assert.match(google.properties.get('LAST_ERROR'), /Start again from a Google Sheet/);
});
