/*
 * The whole game on this computer, leaderboard included:
 *
 *   node tools/dev-server.mjs [port] [trouble]
 *
 * Google is played by a stand-in: the real backend/Code.gs, run against a
 * spreadsheet that lives in memory, behind addresses that redirect and refuse
 * the way Google's do. Stop the server and the scores are gone.
 *
 * trouble shows how the game copes on Google's bad days:
 *   slow   the script has to wake up first
 *   error  the script crashed: a web page the browser may not read
 *   gone   there is no such script: the same, with a 404
 *   drop   the score is saved, but the line goes dead before the answer
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { networkInterfaces } from 'node:os';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDate } from 'node:util/types';
import vm from 'node:vm';
import { CODE, build, read } from './build-backend.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const Engine = createRequire(import.meta.url)('../js/engine.js');

// ----------------------------------------------------------- a pretend Google

const COLUMNS = 26;
const blankCell = () => ({ value: '', format: '' });

/*
 * What Sheets makes of a string that a script writes or an owner types. Ordinary
 * cells swallow an apostrophe in front. Reports differ on whether a Plain text
 * cell ('@') keeps it, so `sticky` can play either.
 */
function typed(text, format, sticky) {
  if (text.startsWith('=')) return '#ERROR!'; // a formula, even in Plain text
  if (format === '@') return sticky ? text : text.replace(/^'/, '');
  if (text.startsWith("'")) return text.slice(1);
  if (/^(true|false)$/i.test(text)) return text.length === 4;
  if (text.trim() && isFinite(text)) return Number(text);
  if (/^\d{1,4}([-/.]\d{1,4}){1,2}$/.test(text)) return new Date(2026, 2, 2);
  if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,4}$/i.test(text)) return new Date(2026, 4, 5);
  return text;
}

class Range {
  constructor(sheet, cells) { Object.assign(this, { sheet, cells }); } // cells: lines of cells

  getCell(line, column) { return new Range(this.sheet, [[this.cells[line - 1][column - 1]]]); }

  getValues() {
    this.sheet.google.reads++;
    return this.cells.map((line) => line.map(({ value }) => (isDate(value) ? new Date(value) : value)));
  }

  setValues(values) {
    if (values.length !== this.cells.length || values.some((line) => line.length !== this.cells[0].length)) {
      throw new Error('The number of rows or columns in the data does not match the range.');
    }
    return this.change((cell, i, j) => {
      const value = values[i][j];
      if (typeof value === 'string') cell.value = typed(value, cell.format, this.sheet.google.sticky);
      else if (!isDate(value)) cell.value = value;
      else cell.value = this.sheet.filter ? '' : new Date(value); // Sheets has lost dates to a filter
    });
  }

  setValue(value) { return this.setValues(this.cells.map((line) => line.map(() => value))); }
  setNumberFormat(format) { return this.change((cell) => { cell.format = format; }); }
  setNote(note) { return this.change((cell) => { cell.note = note; }); }
  setFontWeight(weight) { return this.change((cell) => { cell.weight = weight; }); }
  setWrapStrategy(strategy) { return this.change((cell) => { cell.wrap = strategy; }); }

  change(edit) {
    this.sheet.google.writing();
    this.cells.forEach((line, i) => line.forEach((cell, j) => edit(cell, i, j)));
    return this;
  }
}

class Sheet {
  constructor(google, name) {
    Object.assign(this, { google, name, filter: null, frozen: 0 });
    this.lines = Array.from({ length: 1000 }, () => Array.from({ length: COLUMNS }, blankCell));
  }

  // What the script calls.
  getRange(line, column, height = 1, width = 1) {
    const inside = [line, column, height, width].every((n) => Number.isInteger(n) && n > 0) &&
      line + height - 1 <= this.lines.length && column + width - 1 <= COLUMNS;
    if (!inside) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    const lines = this.lines.slice(line - 1, line - 1 + height);
    return new Range(this, lines.map((cells) => cells.slice(column - 1, column - 1 + width)));
  }
  getMaxRows() { return this.lines.length; }
  getLastRow() { return this.lines.findLastIndex((line) => line.some((cell) => cell.value !== '')) + 1; }
  getFilter() { return this.filter && { remove: () => { this.filter = null; } }; }
  setFrozenRows(count) { this.frozen = count; }
  setColumnWidth() {}
  insertRowsAfter(after, count) {
    this.google.writing();
    const copy = () => this.lines[after - 1].map(({ format }) => ({ ...blankCell(), format }));
    this.lines.splice(after, 0, ...Array.from({ length: count }, copy));
  }

  // What the owner does by hand, and what the tests look at.
  type(line, column, text) {
    const cell = this.lines[line - 1][column - 1];
    cell.value = typed(text, cell.format, this.google.sticky);
  }
  values() { return this.lines.slice(0, this.getLastRow()).map((line) => line.slice(0, 8).map((cell) => cell.value)); }
}

class Book {
  constructor(google, id) {
    Object.assign(this, { google, id, sheets: [new Sheet(google, 'Sheet1')] });
  }

  getId() { return this.id; }
  getSheetByName(name) {
    if (this.google.broken) throw new Error('Service Spreadsheets failed while accessing document');
    return this.sheets.find((sheet) => sheet.name === name) || null;
  }
  insertSheet(name, index) {
    this.google.writing();
    if (this.getSheetByName(name)) throw new Error(`A sheet with the name "${name}" already exists.`);
    const sheet = new Sheet(this.google, name);
    this.sheets.splice(index, 0, sheet);
    return sheet;
  }
}

/*
 * Google's services, as far as Code.gs uses them, and the script running on top.
 * Anything it reaches for that is not here (a browser global, a service that
 * would need another permission) fails, as it should.
 *
 * attached: made from a Sheet (true) or as a script on its own (false).
 */
export function fakeGoogle({ code = read(CODE), attached = true } = {}) {
  const google = {
    books: [],
    cache: new Map(),
    properties: new Map(),
    ahead: 0,          // milliseconds the clock has been moved forward
    reads: 0,          // how often the Sheet has been read
    locked: false,     // a request holds the script lock
    jammed: false,     // set this and nobody gets the lock
    unsaved: false,    // written, not flushed
    broken: false,     // set this and the Sheet is unreachable
    sticky: true,      // Plain text cells keep a leading apostrophe
    now: () => Date.now() + google.ahead,
    sheet: (name = 'Scores') => google.books[0].sheets.find((sheet) => sheet.name === name),
    writing: () => {
      if (!google.locked) throw new Error('Wrote to the Sheet without holding the lock');
      google.unsaved = true;
    }
  };
  if (attached) google.books.push(new Book(google, 'attached'));

  // @OnlyCurrentDoc trades the right to open any spreadsheet for the right to open this one.
  const needsEverySheet = (method) => {
    if (code.includes('@OnlyCurrentDoc')) throw new Error(`Specified permissions are not sufficient to call SpreadsheetApp.${method}.`);
  };
  const cache = {
    get: (key) => {
      const entry = google.cache.get(key);
      return entry && entry.until > google.now() ? entry.value : null;
    },
    put: (key, value, seconds) => {
      if (typeof value !== 'string' || value.length > 100 * 1024) throw new Error('Argument too large or not text: value');
      google.cache.set(key, { value, until: google.now() + seconds * 1000 });
    }
  };
  const lock = {
    tryLock: () => !google.jammed && !google.locked && (google.locked = true),
    releaseLock: () => {
      google.locked = false;
      if (google.unsaved) throw new Error('Let go of the lock before SpreadsheetApp.flush()');
    }
  };
  const services = {
    SpreadsheetApp: {
      WrapStrategy: { CLIP: 'CLIP' },
      getActiveSpreadsheet: () => (attached ? google.books[0] : null),
      create: () => {
        needsEverySheet('create');
        google.books.push(new Book(google, `book-${google.books.length + 1}`));
        return google.books.at(-1);
      },
      openById: (id) => {
        needsEverySheet('openById');
        return google.books.find((book) => book.id === id);
      },
      flush: () => { google.unsaved = false; }
    },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => lock, getDocumentLock: () => null },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => google.properties.get(key) ?? null,
        setProperty: (key, value) => { google.properties.set(key, value); }
      })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({ text, type: 'text/plain', setMimeType(type) { this.type = type; return this; } })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      // Signed bytes, like Java's.
      computeDigest: (algorithm, text, charset) => [...new Int8Array(createHash(algorithm).update(text, charset).digest())]
    }
  };

  const script = new vm.Script(code, { filename: 'Code.gs' });
  const tellTheTime = new vm.Script(`{
    const RealDate = Date, now = clock;
    delete globalThis.clock;
    Date = class extends RealDate {
      constructor(...when) { super(...(when.length ? when : [now()])); }
      static now() { return now(); }
    };
  }`);

  // Every request starts from nothing, the way it does on Google's servers.
  google.call = (name, ...args) => {
    const world = vm.createContext({ ...services, clock: google.now });
    tellTheTime.runInContext(world);
    script.runInContext(world);
    return world[name](...args);
  };
  google.get = () => JSON.parse(google.call('doGet', { parameter: {} }).text);
  google.post = (body) => {
    const contents = typeof body === 'string' ? body : JSON.stringify(body);
    return JSON.parse(google.call('doPost', { parameter: {}, postData: { contents, type: 'text/plain' } }).text);
  };
  return google;
}

// ------------------------------------------------------------------- servers

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'
};
const EXEC = '/macros/s/dev/exec';
const ANYONE = { 'access-control-allow-origin': '*', 'cache-control': 'no-cache, no-store, max-age=0, must-revalidate' };
const HTML = { 'content-type': TYPES['.html'] };

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function listen(port, handler) {
  const server = createServer((request, response) => {
    handler(request, response).catch((err) => {
      console.error(err);
      response.writeHead(500).end();
    });
  });
  return new Promise((resolve, reject) => server.once('error', reject).listen(port, () => resolve(server)));
}

/*
 * Three origins, as in real life: the site, script.google.com, and the
 * script.googleusercontent.com that Google sends every answer through.
 * Port 0 picks free ones.
 */
export async function startServer({ port = 0, trouble = '', slowMs = 9000, google = fakeGoogle() } = {}) {
  const lab = { google, trouble };
  const portOf = (server) => server.address().port;
  // The name the visitor used, so that a phone on the same network works too.
  const hostOf = (request) => new URL(`http://${request.headers.host}`).hostname;

  const site = await listen(port, async (request, response) => {
    const path = new URL(request.url, 'http://site').pathname;
    const file = join(ROOT, path.endsWith('/') ? `${path}index.html` : path);
    const hidden = file.slice(ROOT.length).split(sep).some((part) => part.startsWith('.'));
    let body = file.startsWith(ROOT) && !hidden && await readFile(file).catch(() => null);
    if (!body) { response.writeHead(404, HTML).end('404'); return; }
    if (path === '/config.js') {
      body += `\nwindow.UG_CONFIG.leaderboardUrl = 'http://${hostOf(request)}:${portOf(exec)}${EXEC}';\n`;
    }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(body);
  });

  const answers = new Map();
  const echo = await listen(port && port + 2, async (request, response) => {
    const answer = answers.get(new URL(request.url, 'http://echo').searchParams.get('user_content_key'));
    if (!answer) { response.writeHead(404, HTML).end('404'); return; }
    response.writeHead(200, { ...ANYONE, 'content-type': `${answer.type}; charset=utf-8` }).end(answer.text);
  });

  const exec = await listen(port && port + 1, async (request, response) => {
    // No access-control headers: anything a browser has to ask about first fails here.
    if (request.method === 'OPTIONS') { response.writeHead(200, { allow: 'HEAD, GET, POST' }).end(); return; }
    let contents = '';
    for await (const chunk of request.setEncoding('utf8')) contents += chunk;
    if (request.url.split('?')[0] !== EXEC || lab.trouble === 'gone') { response.writeHead(404, HTML).end('<h1>Not found</h1>'); return; }
    if (lab.trouble === 'error') { response.writeHead(200, HTML).end('<h1>TypeError (line 1)</h1>'); return; }
    if (lab.trouble === 'slow') await wait(slowMs);

    const answer = request.method === 'POST'
      ? google.call('doPost', { parameter: {}, postData: { contents, type: 'text/plain' } })
      : google.call('doGet', { parameter: {} });
    if (lab.trouble === 'drop') { request.socket.destroy(); return; }
    const key = randomUUID();
    answers.set(key, answer);
    const location = `http://${hostOf(request)}:${portOf(echo)}/macros/echo?user_content_key=${key}`;
    response.writeHead(302, { ...ANYONE, location }).end();
  });

  return Object.assign(lab, {
    url: `http://localhost:${portOf(site)}/`,
    leaderboardUrl: `http://localhost:${portOf(exec)}${EXEC}`,
    close: () => { for (const server of [site, exec, echo]) { server.close(); server.closeAllConnections(); } }
  });
}

// ------------------------------------------------------------------- players

/*
 * A run the way the page sends it, played by the real engine so that it stays
 * valid when the rules are tuned. Answers right in `ms`, except for every
 * `slip`th scene, where the bladder wins.
 */
export function playRun(seed, { scenes = 10, slip = 0, ms = Engine.FAST_MS } = {}) {
  const deck = Engine.createDeck(seed);
  const run = Engine.createRun();
  const moves = [];
  while (!run.over && moves.length < scenes) {
    const scene = deck.next();
    const move = slip && (moves.length + 1) % slip === 0
      ? [Engine.TIMEOUT, scene.limit]
      : [Engine.analyze(scene.slots, scene.door).best, Math.min(ms, scene.limit)];
    Engine.step(run, scene, ...move);
    moves.push(move);
  }
  return { seed, moves, score: run.score, scenes: run.scenes, bestStreak: run.bestStreak, level: run.level };
}

// ------------------------------------------------------------------ command

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [port = '8000', trouble = ''] = process.argv.slice(2);
  if (!/^\d+$/.test(port) || !['', 'slow', 'error', 'gone', 'drop'].includes(trouble)) {
    console.error('node tools/dev-server.mjs [port] [slow | error | gone | drop]');
    process.exit(1);
  }
  if (build() !== read(CODE)) console.warn('backend/Code.gs is older than its sources. Run "npm run build".\n');
  try {
    const { url } = await startServer({ port: Number(port), trouble });
    const lan = Object.values(networkInterfaces()).flat().find((net) => net.family === 'IPv4' && !net.internal);
    console.log(`The Urinal Game   ${url}`);
    if (lan) console.log(`On your phone     ${url.replace('localhost', lan.address)}   (same Wi-Fi)`);
    console.log(`Leaderboard       a pretend Google${trouble && `, trouble: ${trouble}`}`);
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${err.port} is taken. Try another: node tools/dev-server.mjs 9000` : err);
    process.exit(1);
  }
}
