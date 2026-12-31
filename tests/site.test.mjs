import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const Engine = require('../js/engine.js');
const JakeEngine = require('../js/jake.js');
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const has = (path) => existsSync(new URL(path, root));

const html = read('index.html');
const css = read('css/style.css');
const manifest = JSON.parse(read('manifest.webmanifest'));
const linked = [...html.matchAll(/<(?:script|link)[^>]*?(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('https:'));
const fromCss = [...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1].replace('../', ''));
const saved = vm.runInNewContext(read('sw.js').match(/const FILES = (\[[\s\S]*?\]);/)[1]);

test('every file the page asks for exists, by a relative path', () => {
  const icons = manifest.icons.map((i) => i.src);
  const og = html.match(/og:image" content="https:\/\/[^/]+\/[^/]+\/([^"]+)"/)[1];
  for (const path of [...linked, ...fromCss, ...icons, og]) {
    assert.ok(!path.startsWith('/'), `${path} would break under /The-Urinal-Game/`);
    assert.ok(has(path), `${path} is missing`);
  }
});

test('icons are the size the manifest says', () => {
  for (const { src, sizes } of manifest.icons) {
    const png = readFileSync(new URL(src, root));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
  }
});

test('the offline copy has everything needed to play', () => {
  const needed = [...linked.filter((p) => /\.(js|css|webmanifest)$/.test(p)), ...fromCss];
  for (const path of needed) assert.ok(saved.includes(path), `${path} is not in sw.js`);
  for (const path of saved) if (path !== './') assert.ok(has(path), `sw.js lists ${path}, which is missing`);
  for (const file of readdirSync(new URL('js/', root))) assert.ok(linked.includes(`js/${file}`), `js/${file} is never loaded`);
});

test('nothing is fetched from somebody else', () => {
  const ours = /^https:\/\/kameronjm\.github\.io\/|^http:\/\/www\.w3\.org\//;
  for (const file of ['index.html', 'css/style.css', 'sw.js', ...readdirSync(new URL('js/', root)).map((f) => `js/${f}`)]) {
    for (const [url] of read(file).matchAll(/https?:\/\/[^\s'"`)]+/g)) assert.match(url, ours, `${file}: ${url}`);
  }
});

// The narrowest screens have four lines of 22 characters for a message. The texts load in the order of the page.
const { UG } = (() => {
  const context = vm.createContext({ window: {} });
  for (const path of linked.filter((p) => /lines\.js$/.test(p))) vm.runInContext(read(path), context);
  return context.window;
})();
const FONT = vm.runInNewContext(`(${read('js/lcd.js').match(/var FONT = (\{[\s\S]*?\n {2}\});/)[1]})`);

function rows(text, indent = 0, width = 22) {
  let count = 1;
  let used = indent;
  for (const word of text.split(' ')) {
    assert.ok(word.length <= width, `"${word}" is too long for the screen`);
    if (used && used + 1 + word.length > width) { count++; used = word.length; } else used += (used ? 1 : 0) + word.length;
  }
  return count;
}

function fits(text, max, indent, width) {
  assert.ok(text, 'a text is missing');
  assert.ok(rows(text, indent, width) <= max, `more than ${max} lines: "${text}"`);
}

const drawAll = (fn) => new Set(Array.from({ length: 400 }, fn));

/*
 * Deals scenes and makes every mistake there is to make. Returns each reason for
 * a right answer with what analyze() made of the scene, each reason for a wrong
 * one, and each rule that gets quoted, behind "IT WAS DOOR" or "IT WAS 3".
 */
function lessons(rules, words) {
  const right = new Map();
  const wrong = new Set();
  const quoted = new Map();
  for (let seed = 0; seed < 60; seed++) {
    const deck = rules.createDeck(seed);
    for (let i = 0; i < 60; i++) {
      const scene = deck.next();
      const spots = rules.analyze(scene.slots, scene.door);
      const why = rules.deciding(scene.slots, scene.door);
      right.set(`${why} ${spots.room}`, [why, spots]);
      for (const choice of [Engine.TIMEOUT, ...scene.slots.keys(), scene.slots.length]) {
        const { ok, reason } = rules.judge(scene, choice);
        if (ok) continue;
        wrong.add(reason);
        const rule = words.ruleFor(reason, why, spots);
        assert.ok(rule, `no rule to quote for ${reason} where it was ${why}`);
        const indent = spots.best === scene.slots.length ? 10 : 7;
        quoted.set(`${indent} ${rule}`, [rule, indent]);
      }
    }
  }
  return { right: [...right.values()], wrong: [...wrong], quoted: [...quoted.values()] };
}

// What a run needs, whoever plays it.
function runFits(rules, words) {
  const { right, wrong, quoted } = lessons(rules, words);
  for (const [why, spots] of right) for (const text of drawAll(() => words.right(why, spots))) fits(text, 3);
  for (const why of wrong) for (const text of drawAll(() => words.wrong(why))) fits(text, 2);
  for (const [rule, indent] of quoted) fits(rule, 2, indent);
  for (const nobody of [true, false]) for (const text of drawAll(() => words.mutter(nobody))) fits(text, 3);
  fits(words.healed, 3);
  for (const { id } of Engine.LEVELS) {
    const venue = words.venues[id];
    fits(venue.card, 3);
    assert.ok(venue.name.length <= 11, venue.name);
    assert.ok(`NEW: ${venue.isNew}`.length <= 22, venue.isNew);
  }
  for (const text of [words.yes(true), words.yes(false), ...wrong.map(words.no)]) {
    assert.ok(text.length <= 11, `"${text}" is wider than the banner`);
  }
  return right.map(([why]) => why);
}

test('every message fits the smallest screen', () => {
  const L = UG.lines;
  runFits(Engine, L);
  for (const reason of ['taken', 'left']) for (const text of drawAll(() => L.retry(reason))) fits(text, 4);
  for (const { open, right, wrong } of L.classic) { fits(open, 4); fits(right, 3); fits(wrong, 3); }
  assert.equal(L.classicEnd.length, 7);
});

test('and so does everything about Jake', () => {
  const L = UG.lines.jake;
  for (const why of runFits(JakeEngine, L)) { // each has a card on the RULES screen, "JAKE 1:" and the rule on top
    fits(L.rules[why], 2, 7);
    fits(L.cards[why], 3);
  }
  for (const text of [L.over, L.won]) fits(text, 1);
  for (const text of L.short) fits(text, 1, 0, 20); // the dash in front takes two

  // Next to his portrait there is room for 13.
  for (const text of drawAll(L.quip)) fits(text, 4, 0, 13);
  const titles = new Set(Array.from({ length: 1001 }, (_, i) => L.title(i * 100)));
  for (const text of titles) fits(text, 3, 0, 13);
  assert.deepEqual([...titles].reverse(), [...UG.jakeLines.titles], 'a title that nobody can get');

  // Out loud he has the small capitals of js/lcd.js, and 11 of them fill a speech bubble.
  for (const who of Object.keys(UG.jakeLines.says)) {
    for (const text of drawAll(() => L.says(who))) {
      assert.ok(text.length <= 11, `"${text}" is too long for a speech bubble`);
      for (const c of text.toUpperCase()) assert.ok(c in FONT, `"${text}": there is no ${c}`);
    }
  }
});
