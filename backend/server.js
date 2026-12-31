/*
 * The leaderboard: a Google Sheet behind a small web app.
 *
 * tools/build-backend.mjs joins js/engine.js, js/jake.js and this file into
 * Code.gs, which is what gets pasted into Apps Script.
 *
 * A browser can send anything, so nothing it says is taken on trust. A run
 * arrives as a seed and a list of moves, is played again here by the game's own
 * rules, and the score that goes in the Sheet is the one that comes out.
 */

// The two games that are ranked, each with a tab of its own: what it is called,
// where it goes, and where its ID is kept in case the owner renames it.
// var, so that a second pasted copy replaces the first instead of refusing to load.
var RUSH = { rules: UrinalEngine, tab: 'Scores', place: 0, id: 'TAB_ID' };
var JAKE = { rules: JakeEngine, tab: 'Jake Mode', place: 1, id: 'TAB_ID_JAKE' };

var HEADERS = ['When', 'Name', 'Score', 'Scenes', 'Best streak', 'Player', 'Run', 'Hide'];
var RUN = HEADERS.indexOf('Run') + 1;
var HIDE = HEADERS.indexOf('Hide') + 1;

var SHOWN = 50;            // rows on each board
var WEEK_MS = 7 * 24 * 60 * 60 * 1000;
var CACHE_SECONDS = 60;    // how long an edit in the Sheet can take to show up
var LOCK_MS = 8000;        // has to fit in the 20 seconds the page waits, slow start included
var ROWS_PER_MINUTE = 60;  // any more than this is somebody filling the Sheet on purpose
var MAX_BODY = 1000 + 40 * UrinalEngine.MAX_SCENES; // roomy enough for the longest run

// ---------------------------------------------------------------- web app

function doGet() {
  // Whoever had the lock before us has probably just done the work, so look again.
  const fresh = (game) => cachedBoard_(game) || publish_(game, readScores_(sheet_(game)).rows);
  return reply_(() => boards_(cachedBoard_) || locked_(() => boards_(fresh)));
}

// What GET sends, or nothing if either is missing. Jake's board sits inside the
// other one, where a page from before Jake does not look.
function boards_(boardOf) {
  const rush = boardOf(RUSH);
  const jake = rush && boardOf(JAKE);
  return jake && Object.assign({ ok: true }, rush, { jake: jake });
}

function doPost(e) {
  return reply_(() => submit_(e));
}

/*
 * Google answers an uncaught error with a web page that the game is not allowed
 * to read, so every problem is caught here and sent as JSON.
 */
function reply_(work) {
  let text;
  try {
    text = JSON.stringify(work());
  } catch (err) {
    rememberError_(err);
    text = JSON.stringify(refuse_('server'));
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

function refuse_(error) {
  return { ok: false, error: error };
}

// Google shows nobody what goes wrong for anonymous visitors. The owner finds it
// under Project Settings > Script properties.
function rememberError_(err) {
  try {
    PropertiesService.getScriptProperties()
      .setProperty('LAST_ERROR', new Date().toISOString() + ' ' + String((err && err.stack) || err).slice(0, 500));
  } catch (ignored) { /* the answer matters more */ }
}

// Everything that touches the Sheet goes through here, one request at a time.
function locked_(work) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_MS)) return refuse_('busy');
  try {
    const answer = work();
    SpreadsheetApp.flush(); // or the next request would read the Sheet as it was
    return answer;
  } finally {
    lock.releaseLock();
  }
}

// ------------------------------------------------------------- submissions

function submit_(e) {
  const sent = parse_(e);
  if (!sent) return refuse_('invalid');
  const game = sent.game === 'jake' ? JAKE : RUSH; // which goes without saying
  // With ours in the answer the page can tell which of us is behind.
  if (sent.v !== game.rules.VERSION) return Object.assign(refuse_('version'), { v: game.rules.VERSION });
  const name = cleanName_(sent.name) || 'ANON';
  if (isRude_(name)) return refuse_('name');
  const run = game.rules.replay(sent.seed, sent.moves);
  if (!run || !run.score || run.score !== sent.score) return refuse_('invalid');
  if (rowsThisMinute_() >= ROWS_PER_MINUTE) return refuse_('busy');
  const tag = tag_(sent.pid);

  return locked_(() => {
    const sheet = sheet_(game);
    const scores = readScores_(sheet);
    const rows = scores.rows;
    let row = findRun_(sheet, rows, tag, sent.seed);
    const duplicate = Boolean(row);
    if (!row) {
      row = {
        line: scores.free, at: Date.now(), name: name, score: run.score, scenes: run.scenes,
        streak: run.bestStreak, tag: tag, player: player_(tag, name), hidden: false
      };
      write_(sheet, row, JSON.stringify({ seed: sent.seed, moves: sent.moves }));
      rows.push(row);
      countRow_();
    }
    publish_(game, rows);

    // A run the owner has hidden still gets an ordinary answer. Hiding is meant to be quiet.
    const ranking = ranking_(rows.concat(Object.assign({}, row, { hidden: false })), -Infinity);
    const rank = ranking.findIndex((r) => r.player === row.player) + 1;
    const answer = {
      ok: true, score: row.score, rank: rank, players: ranking.length, best: ranking[rank - 1].score
    };
    if (duplicate) answer.duplicate = true;
    return answer;
  });
}

// What was sent, or null if it is not shaped like a submission. The seed, the
// moves and the score are the replay's business.
function parse_(e) {
  const text = e && e.postData && e.postData.contents;
  if (typeof text !== 'string' || text.length > MAX_BODY) return null;
  let sent;
  try { sent = JSON.parse(text); } catch (err) { return null; }
  const shaped = sent && typeof sent.v === 'number' && typeof sent.name === 'string' &&
    typeof sent.pid === 'string' && /^[0-9a-f]{32}$/.test(sent.pid);
  return shaped ? sent : null;
}

/*
 * The pid is a player's only proof of who they are, so it never reaches the
 * Sheet or another player. This is the public half: the start of its SHA-256.
 * Google returns signed bytes, hence the mask.
 */
function tag_(pid) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, pid, Utilities.Charset.UTF_8)
    .slice(0, 5)
    .map((byte) => ('0' + (byte & 255).toString(16)).slice(-2))
    .join('');
}

// Friends pass a phone around, so another name on the same phone is another player.
function player_(tag, name) {
  return tag + ' ' + name;
}

/*
 * The row where this player already posted this run, if there is one. Browsers
 * repeat a request when a connection drops, and the page sends a run again if
 * the answer never arrived.
 */
function findRun_(sheet, rows, tag, seed) {
  const mine = rows.filter((r) => r.tag === tag);
  if (!mine.length) return null;
  const first = mine[0].line;
  const runs = sheet.getRange(first, RUN, mine[mine.length - 1].line - first + 1, 1).getValues();
  return mine.find((r) => String(runs[r.line - first][0]).includes('{"seed":' + seed + ',')) || null;
}

function minuteKey_() {
  return 'minute-' + Math.floor(Date.now() / 60000);
}

function rowsThisMinute_() {
  return Number(CacheService.getScriptCache().get(minuteKey_()));
}

function countRow_() {
  CacheService.getScriptCache().put(minuteKey_(), String(rowsThisMinute_() + 1), 120);
}

// ------------------------------------------------------------------ boards

function boardKey_(game) {
  return 'board-' + game.rules.VERSION;
}

function cachedBoard_(game) {
  return JSON.parse(CacheService.getScriptCache().get(boardKey_(game)));
}

// Works out a game's board, keeps a copy for the next visitors and returns it.
function publish_(game, rows) {
  const top = (ranking) => ranking.slice(0, SHOWN).map((r) => (
    { name: r.name, score: r.score, scenes: r.scenes, streak: r.streak, at: r.at, tag: r.tag }
  ));
  const all = ranking_(rows, -Infinity);
  const board = {
    v: game.rules.VERSION,
    all: top(all),
    week: top(ranking_(rows, Date.now() - WEEK_MS)),
    players: all.length
  };
  CacheService.getScriptCache().put(boardKey_(game), JSON.stringify(board), CACHE_SECONDS);
  return board;
}

// Each player's best run, highest first.
function ranking_(rows, since) {
  const best = Object.create(null);
  rows.forEach((r) => {
    if (r.hidden || r.at < since) return;
    if (!best[r.player] || ahead_(r, best[r.player]) < 0) best[r.player] = r;
  });
  return Object.keys(best).map((player) => best[player]).sort(ahead_);
}

// On equal scores, whoever got there first stays in front.
function ahead_(a, b) {
  return b.score - a.score || a.at - b.at || a.line - b.line;
}

// --------------------------------------------------------------- the Sheet

function sheet_(game) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) {
    throw new Error('This script does not belong to a Sheet. Start again from a Google Sheet, under Extensions > Apps Script.');
  }
  // The owner may have renamed the tab. Its ID stays the same. Or they were ahead
  // of us and made it by hand, in capitals, and then a second one is refused.
  const properties = PropertiesService.getScriptProperties();
  const renamed = (tab) => String(tab.getSheetId()) === properties.getProperty(game.id);
  const alike = (tab) => tab.getName().toLowerCase() === game.tab.toLowerCase();
  const sheet = book.getSheetByName(game.tab) || book.getSheets().find(renamed) || book.getSheets().find(alike) ||
    book.insertSheet(game.tab, game.place);
  if (sheet.getLastRow()) return sheet;
  properties.setProperty(game.id, String(sheet.getSheetId()));
  const height = sheet.getMaxRows();
  sheet.getRange(1, 1, height, 1).setNumberFormat('yyyy-mm-dd hh:mm');
  // A run is a long line of text. Clipped, it does not spill over Hide.
  sheet.getRange(1, RUN, height, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
  sheet.getRange(1, HIDE).setNote('Type anything here to take a score off the board. It takes up to a minute.');
  sheet.setColumnWidth(1, 130);
  sheet.setFrozenRows(1);
  return sheet;
}

/*
 * Every score in a tab, and the first free line. The owner may have sorted
 * it, left gaps, retyped cells or lost the header, so this takes what makes
 * sense and skips the rest. It leaves out Run, which is long and rarely needed.
 */
function readScores_(sheet) {
  const last = sheet.getLastRow();
  const cells = sheet.getRange(1, 1, last, RUN - 1).getValues();
  const hides = sheet.getRange(1, HIDE, last, 1).getValues();
  const rows = [];
  let free = 2;
  cells.forEach((line, i) => {
    const hide = String(hides[i][0]).trim();
    const hidden = hide !== '' && !/^false$/i.test(hide); // a checkbox nobody ticked
    if (hidden || line.join('').trim()) free = i + 2;

    const score = Number(String(line[2]));
    if (!(score > 0 && isFinite(score))) return;
    const tag = String(line[5]).slice(0, 10);
    const name = cleanName_(String(line[1])) || 'ANON';
    rows.push({
      line: i + 1,
      at: new Date(line[0]).getTime() || 0,
      name: name,
      score: score,
      scenes: Number(line[3]) || 0,
      streak: Number(line[4]) || 0,
      tag: tag,
      player: tag ? player_(tag, name) : 'line ' + i, // typed in by hand: a player of their own
      hidden: hidden
    });
  });
  return { rows: rows, free: free };
}

/*
 * Sheets reads a string the way it reads typing: 007 becomes 7, TRUE a tick and
 * 3-2 a date. An apostrophe in front means "this is text" and is not kept. In a
 * column the owner has set to Plain text it may be, but there it is not needed.
 * So look at what landed, and where that is wrong insist on Plain text.
 */
function write_(sheet, row, run) {
  // A filter that has been left on can swallow new rows.
  const filter = sheet.getFilter();
  if (filter) filter.remove();
  const height = sheet.getMaxRows();
  if (row.line > height) sheet.insertRowsAfter(height, 500);

  const values = [new Date(row.at), row.name, row.score, row.scenes, row.streak, row.tag, run];
  const range = sheet.getRange(row.line, 1, 1, values.length); // not Hide, which is the owner's
  const isText = (value) => typeof value === 'string';
  range.setValues([values.map((value) => isText(value) ? "'" + value : value)]);
  range.getValues()[0].forEach((landed, i) => {
    if (isText(values[i]) && landed !== values[i]) {
      range.getCell(1, i + 1).setNumberFormat('@').setValue(values[i]);
    }
  });
}

// ------------------------------------------------------------------- names

// The same rule as cleanName in js/board.js.
function cleanName_(text) {
  return text
    .replace(/[\u2018\u2019\u02BC\u00B4`]/g, "'") // phones type curly quotes
    .replace(/[\u2010-\u2015\u2212]/g, '-')       // and long dashes
    .normalize('NFKD')                            // an accented letter is a letter plus a mark
    .toUpperCase()
    .replace(/\s/g, ' ')
    .replace(/[^A-Z0-9 .!?'_-]/g, '')
    .replace(/ +/g, ' ')
    .trim().slice(0, 10).trim();
}

/*
 * Words with no place on a public board, in ROT13 so that this file does not
 * print them. ANYWHERE is refused inside any name. ALONE is refused only as a
 * whole word, because plenty of real names contain one. Bathroom humour is fine.
 */
var ANYWHERE = 'SHPX AVTTRE AVTTN AVTYRG SNTTBG PHAG PBPXFHPX JRGONPX ENTURNQ GBJRYURNQ WVTNOBB XNSSVE ' +
  'GENAAL CRQBCUVY ZBYRFGRE OHYYFUVG FUVGURNQ FUVGSNPR QVCFUVG';
var ALONE = 'SHX CUHPX FUVG FUVGGL PBPX CHFFL GJNG JUBER FYHG FYHGGL OVGPU OVGPURF NFFUBYR PHZ WVMM ENCR ' +
  'ENCVFG CRQB CNRQB ERGNEQ ERGNEQRQ UVGYRE ANMV XXX SNT AVT FCVP XVXR PBBA PUVAX TBBX QLXR CNXV JBT ' +
  'QNTB WNC LVQ URRO QNEXVR ORNARE FDHNJ UBZB FURZNYR';
var INNOCENT = /SCUNTHORPE|MAINE COON|VAN DYKE|\bDYKES\b|\bFUKS\b|CUM LAUDE/g;
var LOOKALIKES = { 0: 'O', 1: 'I', 3: 'E', 4: 'A', 5: 'S', 7: 'T', '!': 'I' };

function isRude_(name) {
  const decode = (words) => words
    .replace(/[A-Z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 52) % 26 + 65))
    .split(' ');
  // Dragging out a letter does not make it a different word.
  const stretchy = (word) => word.replace(/(.)\1*/g, (run) => run[0] + '{' + run.length + ',}');
  const rude = new RegExp(decode(ANYWHERE).map(stretchy).join('|') + '|^(?:' + decode(ALONE).join('|') + ')S?$');

  const text = name.replace(INNOCENT, ' ');
  // Read the digits as the letters they look like, then again as decoration.
  const readings = [text.replace(/!(?=\w)|[013457]/g, (c) => LOOKALIKES[c]), text];
  return readings.some((reading) => {
    const words = reading.split(/[^A-Z]+/);
    return words.concat(words.join('')).some((word) => rude.test(word)); // spelled out, too
  });
}
