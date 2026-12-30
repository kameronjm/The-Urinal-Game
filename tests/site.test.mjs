import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const Engine = createRequire(import.meta.url)('../js/engine.js');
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

// The narrowest screens have four lines of 22 characters for a message.
const { UG } = (() => { const window = {}; vm.runInNewContext(read('js/lines.js'), { window, Math }); return window; })();

function rows(text, indent = 0) {
  let count = 1;
  let used = indent;
  for (const word of text.split(' ')) {
    assert.ok(word.length <= 22, `"${word}" is too long for the screen`);
    if (used && used + 1 + word.length > 22) { count++; used = word.length; } else used += (used ? 1 : 0) + word.length;
  }
  return count;
}

const drawAll = (fn) => new Set(Array.from({ length: 400 }, fn));

// The rule quoted after every mistake there is to make, and whether "IT WAS DOOR" goes in front or "IT WAS 3".
function lessons() {
  const found = new Set();
  for (let seed = 0; seed < 60; seed++) {
    const deck = Engine.createDeck(seed);
    for (let i = 0; i < 60; i++) {
      const scene = deck.next();
      const { best, room, tie } = Engine.analyze(scene.slots, scene.door);
      const why = Engine.deciding(scene.slots, scene.door);
      for (const choice of [Engine.TIMEOUT, ...scene.slots.keys(), scene.slots.length]) {
        const { ok, reason } = Engine.judge(scene, choice);
        if (ok) continue;
        const rule = UG.lines.ruleFor(reason, why === 'squeeze' && tie ? 'tie' : why, room);
        found.add(`${best === scene.slots.length ? 10 : 7}|${rule}`);
      }
    }
  }
  return [...found].map((lesson) => lesson.split('|'));
}

test('every message fits the smallest screen', () => {
  const L = UG.lines;
  const fits = (text, max, indent) => assert.ok(rows(text, indent) <= max, `more than ${max} lines: "${text}"`);
  for (const why of ['room', 'far', 'tie', 'squeeze', 'leave', 'big', 'talker', 'empty']) {
    for (const text of drawAll(() => L.right(why))) fits(text, 3);
  }
  for (const why of ['timeout', 'taken', 'broken', 'left', 'big', 'talker', 'boxed', 'cornered', 'close', 'tie']) {
    for (const text of drawAll(() => L.wrong(why))) fits(text, 2);
  }
  for (const [indent, rule] of lessons()) fits(rule, 2, Number(indent));
  for (const text of drawAll(L.mutter)) fits(text, 3);
  for (const reason of ['taken', 'left']) for (const text of drawAll(() => L.retry(reason))) fits(text, 4);
  for (const { open, right, wrong } of L.classic) { fits(open, 4); fits(right, 3); fits(wrong, 3); }
  for (const venue of Object.values(L.venues)) {
    fits(venue.card, 3);
    assert.ok(venue.name.length <= 12, venue.name);
    assert.ok(`NEW: ${venue.isNew}`.length <= 22, venue.isNew);
  }
  assert.equal(L.classicEnd.length, 7);
});
