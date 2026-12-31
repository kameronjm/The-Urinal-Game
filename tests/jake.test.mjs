import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const E = require('../js/engine.js');
const J = require('../js/jake.js');
const { OPEN, MAN, BIG, BROKEN, TALKER } = E;

// Every row of 1 to 6 urinals with every mix of occupants.
function* allRooms(max = 6) {
  for (let n = 1; n <= max; n++) {
    for (let code = 0; code < 5 ** n; code++) {
      yield Array.from({ length: n }, (_, i) => Math.floor(code / 5 ** i) % 5);
    }
  }
}

const guysAt = (slots, u) => [slots[u - 1], slots[u + 1]].filter((k) => k === MAN || k === BIG).length;
const bigAt = (slots, u) => slots[u - 1] === BIG || slots[u + 1] === BIG;
const steps = (slots, door, u) => (door === 'R' ? slots.length - u : u + 1);

test('Jake gets the simple rooms wrong in the right way', () => {
  const room = (slots, door = 'R') => [J.analyze(slots, door).best + 1, J.deciding(slots, door)];
  assert.deepEqual(room([1, 0, 0, 0, 0, 0]), [2, 'beside']);
  assert.deepEqual(room([1, 0, 1, 0, 0, 0]), [2, 'between']);
  assert.deepEqual(room([0, 0, 1, 0, 0, 0]), [4, 'tie']);
  assert.deepEqual(room([0, 0, 1, 0, 0, 0], 'L'), [2, 'tie']);
  assert.deepEqual(room([0, 0, 0, 0, 0, 0]), [7, 'leave']);
  assert.deepEqual(room([0, 2, 0, 1, 0, 1]), [3, 'big']);
  assert.deepEqual(room([2, 0, 0, 1, 0, 1]), [2, 'big']); // one Big Guy beats two others
  assert.deepEqual(room([0, 4, 0, 0, 1, 0]), [6, 'tie']);
  assert.deepEqual(room([0, 0, 4, 0, 0, 0]), [7, 'talker']); // he would only enjoy it
});

test('he always picks the spot that bothers the most people', () => {
  for (const slots of allRooms()) {
    for (const door of ['L', 'R']) {
      const { best, guys } = J.analyze(slots, door);
      const open = slots.flatMap((k, u) => (k === OPEN && guysAt(slots, u) ? [u] : []));
      if (!open.length) { assert.equal(best, slots.length, `${slots} ${door}`); continue; }
      assert.ok(open.includes(best), `${slots} ${door}`);
      assert.equal(guys, guysAt(slots, best));
      const worth = (u) => bigAt(slots, u) * 100 + guysAt(slots, u) * 10 - steps(slots, door, u);
      for (const u of open) assert.ok(worth(best) >= worth(u), `${slots} ${door}: ${best} or ${u}`);
    }
  }
});

test('mirroring the room mirrors the answer', () => {
  for (const slots of allRooms(5)) {
    const right = J.analyze(slots, 'R').best;
    const left = J.analyze([...slots].reverse(), 'L').best;
    assert.equal(left, right === slots.length ? right : slots.length - 1 - right);
  }
});

test('whoever forgets that The Talker does not count gets told so', () => {
  for (const slots of allRooms()) {
    for (const door of ['L', 'R']) {
      const choice = J.analyze(slots.map((k) => (k === TALKER ? MAN : k)), door).best;
      const { ok, reason } = J.judge({ slots, door }, choice);
      if (!ok) assert.equal(reason, 'talker', `${slots} ${door} choice ${choice}`);
    }
  }
});

test('every card on the RULES screen shows the rule in its title', () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  const cards = [...main.matchAll(/\{ jake: true, rule: '(\w+)', slots: (\[.*?\]) \}/g)];
  assert.equal(cards.length, 6);
  for (const [, rule, slots] of cards) assert.equal(J.deciding(JSON.parse(slots), 'R'), rule);
});

test('the lesson after a mistake is the rule that was broken', () => {
  const window = {};
  for (const path of ['jake-lines', 'lines']) {
    vm.runInNewContext(readFileSync(new URL(`../js/${path}.js`, import.meta.url), 'utf8'), { window, Math });
  }
  const { rules, ruleFor } = window.UG.lines.jake;
  const lesson = (slots, choice) => {
    const spots = J.analyze(slots, 'R');
    const { reason } = J.judge({ slots, door: 'R' }, choice - 1);
    return Object.keys(rules).find((id) => rules[id] === ruleFor(reason, J.deciding(slots, 'R'), spots));
  };
  assert.equal(lesson([0, 0, 0, 0, 0, 0], 2), 'leave');
  assert.equal(lesson([0, 0, 4, 0, 0, 0], 6), 'talker');
  assert.equal(lesson([0, 0, 4, 0, 0, 0], 2), 'talker');
  assert.equal(lesson([1, 0, 0, 0, 0, 0], 5), 'beside');
  assert.equal(lesson([1, 0, 0, 0, 0, 0], 7), 'beside');
  assert.equal(lesson([1, 0, 1, 0, 0, 0], 4), 'between');
  assert.equal(lesson([0, 0, 1, 0, 0, 0], 2), 'tie');
  assert.equal(lesson([2, 0, 0, 1, 0, 1], 5), 'big');
});

test('the reason given for a wrong answer is true', () => {
  for (const slots of allRooms(5)) {
    for (const door of ['L', 'R']) {
      const { best } = J.analyze(slots, door);
      for (let choice = -1; choice <= slots.length; choice++) {
        const { ok, reason, guys } = J.judge({ slots, door }, choice);
        assert.equal(ok, choice === best);
        assert.equal(guys, slots[choice] === OPEN ? guysAt(slots, choice) : 0);
        if (ok) continue;
        const truth = {
          timeout: () => choice === E.TIMEOUT,
          left: () => choice === slots.length,
          taken: () => E.isPerson(slots[choice]),
          broken: () => slots[choice] === BROKEN,
          talker: () => [slots[choice - 1], slots[choice + 1]].includes(TALKER) &&
            (!guys || guysAt(slots, best) > guys || J.analyze(slots.map((k) => (k === TALKER ? MAN : k)), door).best === choice),
          empty: () => !guys && best === slots.length,
          alone: () => ![slots[choice - 1], slots[choice + 1]].some(E.isPerson) && best < slots.length,
          big: () => bigAt(slots, best) && !bigAt(slots, choice),
          half: () => guys === 1 && guysAt(slots, best) === 2 && ![slots[choice - 1], slots[choice + 1]].includes(TALKER),
          tie: () => guys === guysAt(slots, best) && steps(slots, door, choice) > steps(slots, door, best)
        }[reason];
        assert.ok(truth && truth(), `${slots} ${door} choice ${choice}: "${reason}"`);
      }
    }
  }
});

test('the dealer never deals an arguable or repeated scene, one without a choice, or one where manners help', () => {
  for (let seed = 0; seed < 300; seed++) {
    const deck = J.createDeck(seed * 7919);
    let previous = '';
    for (let i = 0; i < E.MAX_SCENES; i++) {
      const scene = deck.next();
      const key = scene.door + scene.slots;
      const { fair, best } = J.analyze(scene.slots, scene.door);
      assert.ok(fair, key);
      assert.notEqual(best, E.analyze(scene.slots, scene.door).best, `${key} has a polite answer`);
      assert.ok(scene.slots.filter((k) => k === OPEN).length > 1, `${key} leaves no choice`);
      assert.notEqual(key, previous);
      assert.equal(scene.index, i);
      if (best === scene.slots.length) assert.ok(!scene.slots.some((k) => k === MAN || k === BIG), `${key}: he would not leave`);
      previous = key;
    }
  }
});

test('one guy first, then two, and each venue opens with the thing it introduces', () => {
  for (let seed = 0; seed < 200; seed++) {
    const deck = J.createDeck(seed);
    const met = new Set([OPEN, MAN]);
    let doorMoves = false;
    let emptyRooms = 0;
    for (let i = 0; i < 45; i++) {
      const s = deck.next();
      const why = J.deciding(s.slots, s.door);
      if (i === 0) assert.equal(why, 'beside');
      if (i === 1) assert.equal(why, 'between');
      if (i < 6 && why === 'leave') emptyRooms++;
      if (s.fresh === 'big') { met.add(BIG); assert.equal(why, 'big'); }
      if (s.fresh === 'talker') { met.add(TALKER); assert.equal(why, 'talker'); }
      if (s.fresh === 'broken') {
        met.add(BROKEN);
        const fixed = s.slots.map((kind) => (kind === BROKEN ? OPEN : kind));
        assert.notEqual(J.analyze(fixed, s.door).best, J.analyze(s.slots, s.door).best, `${s.slots}: the sign makes no difference`);
      }
      if (s.fresh === 'door') { doorMoves = true; assert.equal(s.door, 'L'); assert.equal(why, 'tie'); }
      if (!doorMoves) assert.equal(s.door, 'R');
      for (const kind of s.slots) assert.ok(met.has(kind), `kind ${kind} too early in scene ${i}`);
    }
    assert.equal(emptyRooms, 1, 'the diner is empty once');
  }
});

test('the clock and the points are those of Rush Hour', () => {
  const ours = J.createDeck(5);
  const theirs = E.createDeck(5);
  const jake = J.createRun();
  const you = E.createRun();
  let guys = 0;
  for (let i = 0; !you.over; i++) {
    const a = ours.next();
    const b = theirs.next();
    assert.deepEqual([a.level, a.limit, a.fresh, a.opening], [b.level, b.limit, b.fresh, b.opening]);
    const right = i % 17 !== 16;
    const ms = 500 + (i * 131) % 700;
    const pick = (best, n) => (right ? best : (best + 1) % (n + 1));
    const best = J.analyze(a.slots, a.door).best;
    const out = J.step(jake, a, pick(best, a.slots.length), ms);
    const ref = E.step(you, b, pick(E.analyze(b.slots, b.door).best, b.slots.length), ms);
    assert.deepEqual([out.ok, out.points, out.multiplier, out.healed], [right, ref.points, ref.multiplier, ref.healed]);
    assert.equal(out.best, best);
    guys += J.judge(a, pick(best, a.slots.length)).guys;
  }
  assert.deepEqual(jake, { ...you, guys });
  assert.ok(guys > 20);
});

test('a run that was cut off can be picked up where it was', () => {
  for (let seed = 1; seed < 60; seed++) {
    const deck = J.createDeck(seed);
    const run = J.createRun();
    const moves = [];
    for (let i = 0; !run.over; i++) {
      const scene = deck.next();
      const best = J.analyze(scene.slots, scene.door).best;
      const move = (seed + i) % 9 === 0 ? [E.TIMEOUT, scene.limit]
        : (seed + i) % 7 === 0 ? [(best + 1) % (scene.slots.length + 1), 900]
          : [best, 400 + (i * 137) % 1800];
      moves.push(move);
      J.step(run, scene, ...move);
    }
    assert.deepEqual(J.replay(seed, JSON.parse(JSON.stringify(moves))), run);
    assert.equal(J.replay(seed, [...moves, [0, 700]]), null, 'past the end');
  }
  for (const [seed, moves] of [[1, []], [1, 'moves'], [1, null], [-1, [[0, 700]]], ['1', [[0, 700]]],
    [1, [null]], [1, [[0]]], [1, [[99, 700]]], [1, [[0, 1e9]]], [1, [[0, 1.5]]]]) {
    assert.equal(J.replay(seed, moves), null);
  }
  assert.ok(J.VERSION > E.VERSION, 'a script or a page from before Jake must not take it for Rush Hour');
});
