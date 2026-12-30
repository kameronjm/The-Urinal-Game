import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const E = createRequire(import.meta.url)('../js/engine.js');
const DOOR = (slots) => slots.length;

// Every row of 1 to 7 urinals with every mix of occupants.
function* allRooms(max = 6, kinds = [0, 1, 2, 3, 4]) {
  for (let n = 1; n <= max; n++) {
    const total = kinds.length ** n;
    for (let code = 0; code < total; code++) {
      const slots = [];
      for (let i = 0, c = code; i < n; i++, c = Math.floor(c / kinds.length)) slots.push(kinds[c % kinds.length]);
      yield slots;
    }
  }
}

function perfectRun(seed, ms = 700) {
  const deck = E.createDeck(seed);
  const run = E.createRun();
  const moves = [];
  while (!run.over) {
    const scene = deck.next();
    const move = [E.analyze(scene.slots, scene.door).best, ms];
    moves.push(move);
    E.step(run, scene, ...move);
  }
  return { run, moves };
}

test('the six classic scenes have the answers of the original', () => {
  const answers = E.CLASSIC.map((s) => E.analyze(s.slots, s.door).best + 1);
  assert.deepEqual(answers, [6, 1, 6, 1, 4, 7]); // 7 is the door
});

test('the best spot always obeys the house rules', () => {
  for (const slots of allRooms()) {
    for (const door of ['L', 'R']) {
      const { best, spots } = E.analyze(slots, door);
      const fine = spots.filter((s) => !s.big && !s.talker && !s.boxed);
      if (!fine.length) { assert.equal(best, DOOR(slots)); continue; }
      const chosen = fine.find((s) => s.at === best);
      assert.ok(chosen, `${slots} ${door} chose a bad spot`);
      for (const s of fine) {
        assert.ok(chosen.room > s.room || (chosen.room === s.room && chosen.far >= s.far), `${slots} ${door}`);
      }
    }
  }
});

test('mirroring the room mirrors the answer', () => {
  for (const slots of allRooms(5)) {
    const right = E.analyze(slots, 'R').best;
    const left = E.analyze([...slots].reverse(), 'L').best;
    assert.equal(left, right === DOOR(slots) ? right : slots.length - 1 - right);
  }
});

test('the reason given for a wrong answer is true', () => {
  for (const slots of allRooms(5)) {
    for (const door of ['L', 'R']) {
      const { best, room, spots } = E.analyze(slots, door);
      for (let choice = -1; choice <= slots.length; choice++) {
        const { ok, reason } = E.judge({ slots, door }, choice);
        assert.equal(ok, choice === best);
        if (ok) continue;
        const spot = spots.find((s) => s.at === choice);
        const truth = {
          timeout: () => choice === E.TIMEOUT,
          left: () => choice === slots.length,
          taken: () => E.isPerson(slots[choice]),
          broken: () => slots[choice] === E.BROKEN,
          big: () => slots[choice - 1] === E.BIG || slots[choice + 1] === E.BIG,
          talker: () => [-2, -1, 1, 2].some((d) => slots[choice + d] === E.TALKER),
          boxed: () => spot.boxed && choice > 0 && choice < slots.length - 1,
          cornered: () => spot.boxed && (choice === 0 || choice === slots.length - 1),
          close: () => spot.room < room,
          tie: () => spot.room === room && spot.far < spots.find((s) => s.at === best).far
        }[reason];
        assert.ok(truth && truth(), `${slots} ${door} choice ${choice}: "${reason}"`);
      }
    }
  }
});

test('the dealer never deals an arguable, full or repeated scene', () => {
  for (let seed = 0; seed < 300; seed++) {
    const deck = E.createDeck(seed * 7919);
    let previous = '';
    for (let i = 0; i < E.MAX_SCENES; i++) {
      const scene = deck.next();
      const key = scene.door + scene.slots;
      assert.ok(E.analyze(scene.slots, scene.door).fair, key);
      assert.ok(scene.slots.includes(E.OPEN), key);
      assert.notEqual(key, previous);
      assert.equal(scene.index, i);
      previous = key;
    }
  }
});

test('each venue opens with the thing it introduces, and nothing shows up early', () => {
  for (let seed = 0; seed < 200; seed++) {
    const deck = E.createDeck(seed);
    const met = new Set([E.OPEN, E.MAN]);
    let doorMoves = false;
    for (let i = 0; i < 45; i++) {
      const s = deck.next();
      if (s.fresh === 'big') { met.add(E.BIG); assert.equal(E.deciding(s.slots, s.door), 'big'); }
      if (s.fresh === 'talker') { met.add(E.TALKER); assert.equal(E.deciding(s.slots, s.door), 'talker'); }
      if (s.fresh === 'broken') { met.add(E.BROKEN); assert.ok(s.slots.includes(E.BROKEN)); }
      if (s.fresh === 'door') { doorMoves = true; assert.equal(s.door, 'L'); }
      if (!doorMoves) assert.equal(s.door, 'R');
      for (const kind of s.slots) assert.ok(met.has(kind), `kind ${kind} too early in scene ${i}`);
    }
  }
});

test('the same seed deals the same scenes', () => {
  const deal = (seed) => { const d = E.createDeck(seed); return Array.from({ length: 40 }, () => d.next()); };
  assert.deepEqual(deal(123456), deal(123456));
  assert.notDeepEqual(deal(1), deal(2));
});

test('a replayed run scores exactly what the player saw', () => {
  for (let seed = 1; seed < 60; seed++) {
    const deck = E.createDeck(seed);
    const run = E.createRun();
    const moves = [];
    for (let i = 0; !run.over; i++) {
      const scene = deck.next();
      const best = E.analyze(scene.slots, scene.door).best;
      const move = (seed + i) % 9 === 0 ? [E.TIMEOUT, scene.limit]
        : (seed + i) % 7 === 0 ? [(best + 1) % (scene.slots.length + 1), 900]
          : [best, 400 + (i * 137) % 1800];
      moves.push(move);
      E.step(run, scene, ...move);
    }
    assert.deepEqual(E.replay(seed, JSON.parse(JSON.stringify(moves))), run);
  }
});

test('a perfect run ends at the last bathroom', () => {
  const { run } = perfectRun(42);
  assert.equal(run.scenes, E.MAX_SCENES);
  assert.ok(run.won);
  assert.equal(run.dignity, E.MAX_DIGNITY);
});

test('faster is worth more, up to a point', () => {
  const points = (ms) => E.step(E.createRun(), E.createDeck(5).next(), E.analyze(E.createDeck(5).next().slots, 'R').best, ms).points;
  assert.ok(points(1000) > points(3000));
  assert.equal(points(E.MIN_MS), points(E.FAST_MS));
  assert.equal(points(E.FAST_MS), 200);
  assert.equal(points(E.createDeck(5).next().limit), 100);
});

test('ten in a row wins back dignity, three mistakes end it', () => {
  const deck = E.createDeck(9);
  const run = E.createRun();
  const play = (right) => {
    const s = deck.next();
    const best = E.analyze(s.slots, s.door).best;
    return E.step(run, s, right ? best : (best + 1) % (s.slots.length + 1), 800);
  };
  play(false);
  assert.equal(run.dignity, 2);
  for (let i = 0; i < 9; i++) assert.equal(play(true).healed, false);
  assert.equal(play(true).healed, true);
  assert.equal(run.dignity, 3);
  play(false); play(false); play(false);
  assert.ok(run.over && !run.won);
});

test('moves the game could not have produced are refused', () => {
  const { moves } = perfectRun(77);
  const bad = (change) => { const m = structuredClone(moves); change(m); return E.replay(77, m); };
  assert.ok(E.replay(77, moves));
  assert.equal(E.replay(77, []), null);
  assert.equal(E.replay(77, 'moves'), null);
  assert.equal(E.replay(-1, moves), null);
  assert.equal(E.replay(1.5, moves), null);
  assert.equal(E.replay('77', moves), null);
  assert.equal(bad((m) => m.push([0, 700])), null, 'past the end');
  assert.equal(bad((m) => { m[0][1] = E.MIN_MS - 1; }), null, 'too fast');
  assert.equal(bad((m) => { m[0][1] = 1e9; }), null, 'over the limit');
  assert.equal(bad((m) => { m[0][1] = 700.5; }), null, 'fraction');
  assert.equal(bad((m) => { m[0][0] = 99; }), null, 'no such urinal');
  assert.equal(bad((m) => { m[0] = [E.TIMEOUT, 700]; }), null, 'early timeout');
  assert.equal(bad((m) => { m[3] = null; }), null);
  assert.equal(bad((m) => { m[3] = [0]; }), null);
});
