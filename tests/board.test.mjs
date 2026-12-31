/*
 * js/board.js, on a page that can lose its signal, its storage and its patience.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { fakeGoogle, playRun, startServer } from '../tools/dev-server.mjs';

const require = createRequire(import.meta.url);
const UrinalEngine = require('../js/engine.js');
const JakeEngine = require('../js/jake.js');
const source = readFileSync(new URL('../js/board.js', import.meta.url), 'utf8');
const EXEC = 'https://script.google.com/macros/s/AKfycb_09-xyz/exec';

const run = (scenes, name = 'ANN') => ({ name, ...playRun(scenes, { scenes }) });
const jakeRun = (scenes, name = 'ANN') => ({ game: 'jake', name, ...playRun(scenes, { scenes, rules: JakeEngine }) });

// Lets everything that is not waiting for the clock finish.
async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => { setImmediate(resolve); });
}

const works = (disk) => ({ getItem: (key) => disk.get(key) ?? null, setItem: (key, value) => { disk.set(key, value); } });

/*
 * A page with board.js on it. `network` stands in for fetch, `disk` for what
 * localStorage holds, so a second page with the same disk is a reload. Time only
 * passes when a test says so.
 */
function open({ url = EXEC, disk = new Map(), network = noSignal, storage = works, crypto = webcrypto } = {}) {
  let clock = 0;
  let id = 0;
  const timers = new Map();
  const page = { disk, network, requests: [], warnings: [], later: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) };
  const window = {
    UrinalEngine,
    JakeEngine,
    crypto,
    UG_CONFIG: { leaderboardUrl: url },
    get localStorage() { return storage(disk); },
    fetch: (to, options) => {
      page.requests.push({ to, ...options });
      return page.network(to, options);
    }
  };
  const setTimeout = (callback, ms) => {
    timers.set(++id, { callback, at: clock + ms });
    return id;
  };
  vm.compileFunction(source, ['window', 'console', 'setTimeout', 'clearTimeout'])(
    window, { warn: (text) => page.warnings.push(text) }, setTimeout, (timer) => timers.delete(timer)
  );
  page.board = window.UG.board;
  page.queue = (game) => JSON.parse(disk.get(game ? `ug.queue-${game}` : 'ug.queue') ?? '[]').map((waiting) => waiting.seed);
  page.pass = async (ms) => {
    const end = clock + ms;
    for (;;) {
      await settle();
      const [next] = [...timers].filter(([, timer]) => timer.at <= end).sort(([, a], [, b]) => a.at - b.at);
      if (!next) break;
      timers.delete(next[0]);
      clock = next[1].at;
      next[1].callback();
    }
    clock = end;
  };
  return page;
}

const noSignal = () => Promise.reject(new TypeError('Failed to fetch'));
const says = (answer) => async () => Response.json(answer);
// The real script, without the web in between.
const script = (google) => async (to, { method, body }) => Response.json(method === 'POST' ? google.post(body) : google.get());
// The same as it was before Jake: whatever is not version 1 of Rush Hour is out of date, and there is one board.
const scriptBeforeJake = (google) => async (to, options) => {
  const sent = options.method === 'POST' && JSON.parse(options.body);
  if (sent && sent.v !== UrinalEngine.VERSION) return Response.json({ ok: false, error: 'version', v: UrinalEngine.VERSION });
  const { jake, ...answer } = await (await script(google)(to, options)).json();
  return Response.json(answer);
};
// Never answers, until the page has had enough.
const silence = (to, { signal }) => new Promise((resolve, reject) => {
  signal.addEventListener('abort', () => reject(signal.reason));
});

// ------------------------------------------------------------- on the device

test('without a URL, scores stay on this device and nobody is asked anything', async () => {
  const { disk } = open();
  open({ disk }).board.submit(run(4)); // left over from when there was one
  for (const url of ['', '   ', null]) {
    const { board, requests } = open({ url, disk: new Map(disk) });
    assert.equal(board.online, false);
    board.addLocal(run(3));
    assert.equal(board.local().length, 1);
    assert.equal(board.cached(), null);
    assert.deepEqual(await board.submit(run(3)), { state: 'rejected', error: 'offline' });
    await board.flush();
    await assert.rejects(board.fetch());
    assert.equal(requests.length, 0);
  }
});

test('a name is cleaned the same way here and in the Sheet', () => {
  const { board } = open();
  const google = fakeGoogle();
  const pieces = [...'abcXYZ019   .!?\'`-_=+@#<>"\\/\t\n\0', '\u00E9', 'e\u0301', '\u00DF', '\u0130', '\uFB03', '\uFF21', '\u216B',
    '\u2018', '\u2019', '\u00B4', '\u2014', '\u2212', '\u00A0', '\u3000', '\u200B', '\u202E', '\u5C0F', '\u{1F6BD}', '\uD83D'];
  let dice = 7;
  const roll = (n) => { dice = (dice * 48271) % 2147483647; return dice % n; };
  for (let i = 0; i < 3000; i++) {
    const typed = Array.from({ length: roll(16) }, () => pieces[roll(pieces.length)]).join('');
    const clean = board.cleanName(typed);
    assert.equal(google.call('cleanName_', typed), clean, JSON.stringify(typed));
    assert.match(clean, /^$|^[A-Z0-9.!?'_-]([A-Z0-9 .!?'_-]{0,8}[A-Z0-9.!?'_-])?$/, JSON.stringify(typed));
    assert.equal(board.cleanName(clean), clean);
  }
  assert.deepEqual([undefined, null, '', '  ', '\u{1F6BD}'].map(board.cleanName), ['', '', '', '', '']);
});

test('the name and the player are remembered', async () => {
  const { board, disk } = open();
  assert.equal(board.name(), '');
  board.setName(' o\u2019brien  the third ');
  assert.equal(board.name(), "O'BRIEN TH");
  const again = open({ disk }).board;
  assert.equal(again.name(), "O'BRIEN TH");
  assert.match(await board.tag(), /^[0-9a-f]{10}$/);
  assert.equal(await again.tag(), await board.tag());
  assert.notEqual(await open().board.tag(), await board.tag());
});

test('the local list keeps the best twenty runs, best first', () => {
  const { board, disk } = open();
  for (let i = 0; i < 25; i++) board.addLocal(run((i * 7) % 25 + 1));
  const scores = open({ disk }).board.local().map((r) => r.score);
  assert.deepEqual(scores, Array.from({ length: 20 }, (_, i) => run(25 - i).score));
});

test('adding a run again changes its name and nothing else', async () => {
  const { board } = open();
  board.addLocal(run(5, ''));
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  board.addLocal({ ...run(5, 'BOB'), seed: 99 });
  const [first] = board.local();
  board.addLocal(run(5, 'ann'));
  assert.deepEqual(board.local().map((r) => r.name), ['ANN', 'BOB'], 'it was there first');
  assert.deepEqual(board.local()[0], { ...first, name: 'ANN' });
});

test('Jake has a list of his own', () => {
  const { board, disk } = open();
  for (const played of [run(5), jakeRun(8), jakeRun(3), run(3)]) board.addLocal(played);
  const again = open({ disk }).board;
  assert.deepEqual(again.local().map((r) => r.score), [run(5).score, run(3).score]);
  assert.deepEqual(again.local('jake').map((r) => r.score), [jakeRun(8).score, jakeRun(3).score]);
});

test('his best from before he was ranked was only a number, and goes on that list', () => {
  const disk = new Map([['ug.jake', '4200'], ['ug.name', '"ZOE"']]);
  const list = (page) => page.board.local('jake').map((r) => [r.name, r.score]);
  // This one takes nothing longer than what is there. The number has to outlive that.
  const brimful = (map) => ({
    ...works(map),
    setItem: (key, value) => {
      if (value.length > (map.get(key) ?? '').length) throw new Error('QuotaExceededError');
      map.set(key, value);
    }
  });
  for (const storage of [brimful, works, works]) {
    const page = open({ disk, storage });
    assert.deepEqual([list(page), page.board.local()], [[['ZOE', 4200]], []]);
  }
  // A tab from back then goes on writing it down that way.
  for (const [number, best] of [['300', 4200], ['5000', 5000]]) {
    disk.set('ug.jake', number);
    assert.deepEqual(list(open({ disk })), [['ZOE', best]]);
  }
  for (const rubbish of ['', '{', 'null', '"hello"', '0', '-5', '{}', '[]']) {
    assert.deepEqual(list(open({ disk: new Map([['ug.jake', rubbish]]) })), [], rubbish);
  }
});

// ---------------------------------------------------------------- the board

test('a run goes to Google and comes back as a row that is yours', async (t) => {
  const server = await startServer();
  t.after(() => server.close());
  const ann = open({ url: server.leaderboardUrl, network: fetch });
  const bob = open({ url: server.leaderboardUrl, network: fetch });
  assert.equal(ann.board.online, true);
  assert.deepEqual(await bob.board.submit(run(9, 'BOB')), { state: 'ok', rank: 1, players: 1, best: run(9).score });
  assert.deepEqual(await ann.board.submit(run(6)), { state: 'ok', rank: 2, players: 2, best: run(6).score });

  const { all, week, players, at, jake } = await ann.board.fetch();
  const rows = all.map(({ rank, name, score, me }) => [rank, name, score, me]);
  assert.deepEqual(rows, [[1, 'BOB', run(9).score, false], [2, 'ANN', run(6).score, true]]);
  assert.deepEqual(week, all);
  assert.equal(players, 2);
  assert.ok(Math.abs(at - Date.now()) < 60000);
  assert.deepEqual((await bob.board.fetch()).all.map((row) => row.me), [true, false]);
  assert.deepEqual(open({ disk: ann.disk }).board.cached(), { all, week, players, at, jake }, 'there at once next time');
  assert.deepEqual([ann.queue(), ann.warnings], [[], []]);
});

test('and so does one of Jake\'s, on a board of its own', async () => {
  const google = fakeGoogle();
  const network = script(google);
  const [ann, bob] = [open({ network }), open({ network })];
  await ann.board.submit(run(9));
  assert.deepEqual(await bob.board.submit(jakeRun(7, 'BOB')), { state: 'ok', rank: 1, players: 1, best: jakeRun(7).score });
  assert.deepEqual(await ann.board.submit(jakeRun(4)), { state: 'ok', rank: 2, players: 2, best: jakeRun(4).score });
  assert.equal(JSON.parse(ann.requests[0].body).game, undefined);
  assert.deepEqual([JSON.parse(ann.requests[1].body).game, JSON.parse(ann.requests[1].body).v], ['jake', JakeEngine.VERSION]);

  await ann.board.fetch();
  const who = (rows) => rows.map(({ rank, name, me }) => [rank, name, me]);
  for (const { board } of [ann, open({ disk: ann.disk })]) {
    assert.deepEqual([who(board.cached().all), board.cached().players], [[[1, 'ANN', true]], 1]);
    assert.deepEqual([who(board.cached('jake').all), board.cached('jake').players], [[[1, 'BOB', false], [2, 'ANN', true]], 2]);
    assert.deepEqual(board.cached('jake').week, board.cached('jake').all);
  }
  assert.deepEqual([ann.queue(), ann.queue('jake'), ann.warnings], [[], [], []]);
});

test('requests are ones Apps Script can answer, and the secret stays out of the URL', async () => {
  const google = fakeGoogle();
  const { board, disk, requests } = open({ network: script(google) });
  await board.submit(run(4));
  await board.fetch();
  const [post, get] = requests;
  const { seed, moves, score } = run(4);
  const pid = JSON.parse(disk.get('ug.pid'));
  assert.deepEqual(JSON.parse(post.body), { v: UrinalEngine.VERSION, pid, name: 'ANN', seed, moves, score });
  assert.match(pid, /^[0-9a-f]{32}$/);
  // Any other option risks a preflight, or Google's sign-in page.
  assert.deepEqual(Object.keys(post).sort(), ['body', 'credentials', 'method', 'signal', 'to']);
  assert.deepEqual(Object.keys(get).sort(), ['credentials', 'signal', 'to']);
  for (const { to, credentials } of requests) assert.deepEqual([to, credentials], [EXEC, 'omit']);
});

test('when the board cannot be had, the last one is still there', async () => {
  const google = fakeGoogle();
  const page = open({ network: script(google) });
  await page.board.submit(run(4));
  const board = await page.board.fetch();
  for (const network of [noSignal, says({ ok: false, error: 'busy' }), async () => new Response('<h1>Sorry</h1>')]) {
    page.network = network;
    const failed = assert.rejects(page.board.fetch());
    await page.pass(1000);
    await failed;
    assert.deepEqual(page.board.cached(), board);
    assert.deepEqual(page.warnings, []);
  }
});

test('without SHA-256, which plain http does not have, nobody is you', async () => {
  const google = fakeGoogle();
  const crypto = { getRandomValues: (bytes) => webcrypto.getRandomValues(bytes) };
  const { board } = open({ network: script(google), crypto });
  await board.submit(run(4));
  google.sheet().type(3, 3, '100'); // a score the owner typed in has no tag either
  google.ahead += 60000;
  assert.equal(await board.tag(), '');
  assert.deepEqual((await board.fetch()).all.map((row) => row.me), [false, false]);
});

// ---------------------------------------------------------------- the queue

test('a run is written down before it is sent', async () => {
  const google = fakeGoogle();
  const page = open();
  page.network = (...request) => {
    assert.deepEqual(page.queue(), [run(5).seed]);
    return script(google)(...request);
  };
  assert.equal((await page.board.submit(run(5))).state, 'ok');
  assert.deepEqual(page.queue(), []);
});

test('closing the tab half way loses nothing and posts nothing twice', async () => {
  const google = fakeGoogle();
  const page = open({ network: (to, { body }) => { google.post(body); return new Promise(() => {}); } });
  page.board.submit(run(5));
  assert.deepEqual(page.queue(), [run(5).seed]);

  const again = open({ disk: page.disk, network: script(google) });
  await again.board.flush();
  assert.equal(again.requests.length, 1);
  assert.deepEqual(again.queue(), []);
  assert.equal(google.sheet().values().length, 2, 'the header and one score');
});

const PASSING = {
  'there is no signal': noSignal,
  'the script crashed': async () => new Response('<h1>TypeError (line 1)</h1>'),
  'the script is gone': async () => new Response('<h1>Not found</h1>', { status: 404 }),
  'the script is busy': says({ ok: false, error: 'busy' }),
  'the script is in trouble': says({ ok: false, error: 'server' }),
  'the answer is cut off': async () => new Response('{"ok":tr'),
  'the answer is empty': async () => new Response(''),
  'the answer is something else': says(null),
  'nobody answers': silence
};

for (const [what, network] of Object.entries(PASSING)) {
  test(`a run is kept and sent later when ${what}`, async () => {
    const google = fakeGoogle();
    const page = open({ network });
    const sent = page.board.submit(run(5));
    await page.pass(20000);
    assert.deepEqual(await sent, { state: 'queued', behind: false });
    assert.deepEqual(page.queue(), [run(5).seed]);

    page.network = script(google);
    await page.pass(60000);
    assert.deepEqual(page.queue(), [], 'the page tries again by itself');
    assert.equal(google.get().all[0].score, run(5).score);
  });
}

test('a final no is not asked again', async () => {
  for (const [error, v] of [['invalid'], ['name'], ['version'], ['version', UrinalEngine.VERSION + 1]]) {
    const page = open({ network: says({ ok: false, error, v }) });
    assert.deepEqual(await page.board.submit(run(5)), { state: 'rejected', error });
    assert.deepEqual(page.queue(), []);
    await page.pass(600000);
    assert.equal(page.requests.length, 1);
  }
});

test('a page with newer rules than the script keeps its scores until the owner catches up', async () => {
  const google = fakeGoogle();
  const page = open({ network: says({ ok: false, error: 'version', v: UrinalEngine.VERSION - 1 }) });
  assert.deepEqual(await page.board.submit(run(5)), { state: 'queued', behind: true });
  page.network = script(google);
  await page.pass(60000);
  assert.deepEqual([page.queue(), google.get().all[0].score], [[], run(5).score]);
});

test('a script that has never heard of Jake keeps his runs waiting, and nothing else', async () => {
  const google = fakeGoogle();
  const page = open();
  for (const played of [jakeRun(4), jakeRun(6), run(5)]) page.board.submit(played);
  await page.pass(1000);
  page.network = scriptBeforeJake(google);
  await page.pass(60000);
  // In a queue of their own, because a tab from before Jake crosses off whatever this script refuses.
  assert.deepEqual([page.queue(), page.queue('jake').sort()], [[], [jakeRun(4).seed, jakeRun(6).seed]]);
  assert.deepEqual(await page.board.submit(jakeRun(4)), { state: 'queued', behind: true });
  assert.equal((await page.board.submit(run(7))).state, 'ok');

  await page.board.fetch();
  assert.equal(page.board.cached().all[0].me, true);
  assert.equal(page.board.cached('jake'), null);
  assert.match(page.warnings.join(), /no version of the rules for Jake Mode.*Deploy the latest backend\/Code\.gs/);

  page.network = script(google);
  await page.pass(60000);
  assert.deepEqual(page.queue('jake'), []);
  await page.board.fetch();
  assert.equal(page.board.cached('jake').all[0].score, jakeRun(6).score);
  assert.deepEqual([google.get().players, google.get().jake.players], [1, 1]);
});

test('the same seed in both games is two runs', async () => {
  const google = fakeGoogle();
  const page = open();
  page.board.submit(run(5));
  page.board.submit(jakeRun(5));
  assert.deepEqual([page.queue(), page.queue('jake')], [[5], [5]]);
  page.network = script(google);
  await page.pass(60000);
  assert.deepEqual([page.queue(), page.queue('jake')], [[], []]);
  assert.deepEqual([google.get().players, google.get().jake.players], [1, 1]);
});

test('a refused name can be changed', async () => {
  const google = fakeGoogle();
  const page = open({ network: says({ ok: false, error: 'name' }) });
  assert.equal((await page.board.submit(run(5, 'RUDE'))).error, 'name');
  page.network = script(google);
  assert.equal((await page.board.submit(run(5, 'ANN'))).state, 'ok');
  assert.equal(google.get().all[0].name, 'ANN');
});

test('a dropped connection gets one more try, a second later', async () => {
  const google = fakeGoogle();
  let calls = 0;
  const page = open({ network: (...request) => (++calls === 1 ? noSignal() : script(google)(...request)) });
  const sent = page.board.submit(run(5));
  await page.pass(999);
  assert.equal(calls, 1);
  await page.pass(1);
  assert.equal((await sent).state, 'ok');

  const dead = open();
  const failed = dead.board.submit(run(5));
  await dead.pass(10000);
  assert.deepEqual(await failed, { state: 'queued', behind: false });
  assert.equal(dead.requests.length, 2);
});

test('it waits twenty seconds for an answer and not a moment longer', async () => {
  const page = open({ network: silence });
  let answer = null;
  page.board.submit(run(5)).then((result) => { answer = result; });
  await page.pass(19999);
  assert.equal(answer, null);
  await page.pass(1);
  assert.deepEqual(answer, { state: 'queued', behind: false });
  assert.equal(page.requests.length, 1, 'whoever took that long will not be quicker now');
});

test('however many are waiting, it knocks once a minute', async () => {
  const page = open();
  for (const scenes of [3, 4, 5]) {
    page.board.submit(run(scenes));
    await page.pass(10000);
  }
  const { length } = page.requests;
  await page.pass(2 * 60000);
  assert.equal(page.requests.length, length + 4, 'twice, with one more try each');
});

test('nothing is sent twice at the same time', async () => {
  const google = fakeGoogle();
  const disk = new Map();
  const offline = open({ disk });
  for (const scenes of [3, 4, 5]) offline.board.submit(run(scenes));

  const page = open({ disk });
  let running = 0;
  page.network = async (...request) => {
    assert.equal(++running, 1, 'one at a time');
    await settle();
    running--;
    return script(google)(...request);
  };
  await Promise.all([page.board.flush(), page.board.flush(), page.board.submit(run(3)), page.board.flush()]);
  assert.equal(page.requests.length, 3);
  assert.deepEqual(page.queue(), []);
  assert.equal(google.sheet().values().length, 4);
});

test('one run the script chokes on does not hold up the others', async () => {
  const google = fakeGoogle();
  const page = open();
  for (const scenes of [3, 4, 5]) page.board.submit(run(scenes));
  await page.pass(1000);
  page.network = (to, options) => (
    JSON.parse(options.body).seed === run(3).seed ? says({ ok: false, error: 'server' })() : script(google)(to, options)
  );
  await page.pass(5 * 60000);
  assert.deepEqual(page.queue(), [run(3).seed]);
  assert.equal(google.sheet().values().length, 3);
});

test('nor does one game hold up the other', async () => {
  const google = fakeGoogle();
  const page = open();
  let busy = true;
  for (const played of [jakeRun(4), ...[3, 4, 5, 6, 7].map((scenes) => run(scenes))]) page.board.submit(played);
  await page.pass(1000);
  page.network = async (to, options) => {
    if (!JSON.parse(options.body).game) await page.later(15000);
    else if (busy) { busy = false; return says({ ok: false, error: 'busy' })(); }
    return script(google)(to, options);
  };
  await page.pass(2 * 60000 + 5000);
  assert.deepEqual([page.queue('jake'), page.queue().length], [[], 1], 'Jake got his second try before Rush Hour was through');
  await page.pass(60000);
  assert.deepEqual([page.queue(), google.sheet().values().length], [[], 6]);
});

test('a board gives a score that is on its way four seconds to land first', async () => {
  const google = fakeGoogle();
  const page = open({ network: async (to, options) => { await settle(); return script(google)(to, options); } });
  page.board.submit(run(5));
  assert.equal((await page.board.fetch()).players, 1);

  page.network = (to, options) => (options.method === 'POST' ? silence : script(google))(to, options);
  page.board.submit(run(6));
  const { length } = page.requests;
  const board = page.board.fetch();
  await page.pass(3999);
  assert.equal(page.requests.length, length);
  await page.pass(1);
  assert.equal((await board).players, 1);
});

// ------------------------------------------------------------------ storage

const off = () => { throw new Error('SecurityError'); };
const full = (disk) => ({ ...works(disk), setItem() { throw new Error('QuotaExceededError'); } });

test('with storage off or full, everything works until the tab closes', async () => {
  for (const storage of [off, full]) {
    const google = fakeGoogle();
    const page = open({ storage });
    page.board.setName('ann');
    assert.equal(page.board.name(), 'ANN');
    page.board.addLocal(run(5));
    page.board.addLocal(run(7));
    assert.deepEqual(page.board.local().map((r) => r.score), [run(7).score, run(5).score]);
    assert.equal(await page.board.tag(), await page.board.tag());

    const sent = page.board.submit(run(5));
    await page.pass(1000);
    assert.equal((await sent).state, 'queued');
    page.network = script(google);
    await page.board.flush();
    assert.equal((await page.board.fetch()).all[0].me, true);
    assert.equal(page.board.cached().players, 1);
    const { length } = page.requests;
    await page.board.flush();
    assert.equal(page.requests.length, length, 'the queue is empty');
  }
});

test('once storage works again, it is used', () => {
  let storage = full;
  const page = open({ storage: (disk) => storage(disk) });
  page.board.setName('ann');
  storage = works;
  page.board.setName('bob');
  assert.equal(page.board.name(), 'BOB');
  assert.equal(open({ disk: page.disk }).board.name(), 'BOB');
});

test('rubbish in storage is ignored', async () => {
  for (const rubbish of ['', '{', 'null', '7', '"hello"', '{}', '[]', '[null,7,"hello",{},[]]', '{"all":7}', '{"all":[]}',
    '{"jake":7}', '{"jake":{"all":[]}}']) {
    const google = fakeGoogle();
    const disk = new Map(['name', 'pid', 'local', 'local-jake', 'queue', 'queue-jake', 'board'].map((key) => [`ug.${key}`, rubbish]));
    const { board, requests } = open({ disk, network: script(google) });
    assert.equal(typeof board.name(), 'string');
    assert.deepEqual([board.local(), board.cached()], [[], null], rubbish);
    assert.deepEqual([board.local('jake'), board.cached('jake')], [[], null], rubbish);
    await board.flush();
    assert.equal(requests.length, 0);
    board.addLocal(run(5));
    assert.equal(board.local().length, 1);
    assert.equal((await board.submit(run(5))).state, 'ok');
    assert.equal((await board.fetch()).all[0].me, true);
  }
});

// ---------------------------------------------------------------- the owner

test('the console tells the owner about a wrong address or an old script', async () => {
  for (const url of ['', EXEC, ` ${EXEC} `, `"${EXEC}"`, 'http://localhost:8001/macros/s/dev/exec',
    'https://script.google.com/a/macros/example.com/s/AKfycb_09-xyz/exec']) {
    const { warnings, board } = open({ url });
    assert.deepEqual([warnings, board.badUrl, board.online], [[], false, url !== '']);
  }
  const sheet = 'https://docs.google.com/spreadsheets/d/1a2b/edit';
  for (const url of [EXEC.replace('exec', 'dev'), EXEC.replace('/s/', '/u/1/s/'), sheet, 'todo']) {
    const { warnings, board } = open({ url });
    assert.match(warnings.join(), /does not look like a web app URL/, url);
    assert.equal(board.badUrl, true);
  }

  const page = open({ network: says({ ok: true, v: UrinalEngine.VERSION + 1, all: [], week: [], players: 0 }) });
  await page.board.fetch();
  assert.match(page.warnings.join(), /Deploy the latest backend\/Code\.gs/);
});

test('the pretend Google redirects and refuses like the real one', async (t) => {
  const server = await startServer();
  t.after(() => server.close());
  const ask = (options) => fetch(server.leaderboardUrl, { redirect: 'manual', ...options });
  const allowed = (response) => response.headers.get('access-control-allow-origin');
  const type = (response) => response.headers.get('content-type');

  for (const options of [{}, { method: 'POST', body: '{}' }]) {
    const first = await ask(options);
    assert.deepEqual([first.status, allowed(first)], [302, '*']);
    const location = first.headers.get('location');
    assert.notEqual(new URL(location).origin, new URL(server.leaderboardUrl).origin);
    const second = await fetch(location);
    assert.deepEqual([second.status, allowed(second), type(second)], [200, '*', 'application/json; charset=utf-8']);
    assert.equal((await second.json()).ok, options.method !== 'POST');
  }
  // A browser that has to ask first gets no, and one that finds an error page may not read it.
  assert.equal(allowed(await ask({ method: 'OPTIONS' })), null);
  for (const [trouble, status] of [['error', 200], ['gone', 404]]) {
    server.trouble = trouble;
    const response = await ask();
    assert.deepEqual([response.status, allowed(response), type(response)], [status, null, 'text/html; charset=utf-8']);
  }
});

test('the dev server points the page at it and shows nothing private', async (t) => {
  const server = await startServer();
  t.after(() => server.close());
  const get = (path) => fetch(new URL(path, server.url));
  const window = {};
  vm.runInNewContext(await (await get('config.js')).text(), { window });
  assert.equal(window.UG_CONFIG.leaderboardUrl, server.leaderboardUrl);
  assert.match(await (await get('')).text(), /<title>The Urinal Game/);
  for (const path of ['.git/config', 'js/..%2f..%2f..%2fetc/passwd', 'nothing', 'js', '%']) {
    assert.equal((await get(path)).status, 404, path);
  }
});

test('a player is the start of the SHA-256 of the secret, on both sides', async () => {
  const { board, disk } = open();
  const tag = await board.tag();
  const pid = JSON.parse(disk.get('ug.pid'));
  assert.equal(tag, createHash('sha256').update(pid).digest('hex').slice(0, 10));
  assert.equal(fakeGoogle().call('tag_', pid), tag);
});
