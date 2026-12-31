/*
 * The Urinal Game: rules, scenes and scoring.
 *
 * One file, three users: the browser, the tests, and the Google Apps Script
 * leaderboard (tools/build-backend.mjs pastes it into backend/Code.gs). The
 * leaderboard replays every run with this same code, so a posted score is
 * always worked out by the server and never taken on trust. Jake Mode
 * (js/jake.js) is built on top of it and gets the same treatment.
 *
 * Integer maths only. Every device has to deal the same scenes from the same
 * seed, and Math.pow and friends are allowed to differ between engines.
 *
 * Changing anything here that affects scenes or scores? Bump VERSION, rebuild
 * the backend and redeploy it.
 */
var UrinalEngine = (function () {
  'use strict';

  var VERSION = 1;

  // What can be at a urinal.
  var OPEN = 0;
  var MAN = 1;
  var BIG = 2;     // The Big Guy: never stand next to him
  var BROKEN = 3;  // out of order: unusable, but nobody is standing there
  var TALKER = 4;  // The Talker: never stand within two spots of him

  var TIMEOUT = -1;      // the "choice" recorded when the bladder wins
  var NOBODY = 99;       // distance to the nearest guy when there is no guy
  var MIN_MS = 250;      // quicker than this is a leftover tap, not an answer
  var FAST_MS = 600;     // the speed bonus tops out here
  var MAX_SCENES = 200;  // clear this many and you have beaten the game
  var MAX_DIGNITY = 3;
  var HEAL_EVERY = 10;   // a streak this long wins back one dignity
  var NEW_RULE_MS = 3000; // extra time to find your bearings: scene one, and every new rule

  function isPerson(kind) {
    return kind === MAN || kind === BIG || kind === TALKER;
  }

  // ---------------------------------------------------------------- etiquette

  /*
   * The rules, worked back from the six scenes of the TI-83 original:
   *   1. Most room wins: get as far as you can from the nearest guy.
   *   2. On a tie, take the one farthest from the door.
   *   3. Keep one side free. The door counts as free, the wall does not.
   *   4. No good spot? Use the door.
   *   5. Never next to The Big Guy.
   * Rush Hour adds:
   *   6. Never within two spots of The Talker.
   *
   * Returns the best choice (0-based urinal, or slots.length for the door) and
   * the working for every open urinal. `ignore` switches one rule off, which
   * is how the dealer finds scenes where that rule is the one that matters.
   */
  function analyze(slots, door, ignore) {
    var n = slots.length;
    var spots = [];
    var i, u;

    function closed(j) {
      if (j < 0) return door !== 'L';
      if (j >= n) return door !== 'R';
      return isPerson(slots[j]);
    }

    for (u = 0; u < n; u++) {
      if (slots[u] !== OPEN) continue;
      var near = NOBODY;
      var next = NOBODY;
      var talker = false;
      var left = NOBODY;
      var right = NOBODY;
      var odd = NOBODY;
      for (i = 0; i < n; i++) {
        if (!isPerson(slots[i])) continue;
        var d = i > u ? i - u : u - i;
        if (d < near) { next = near; near = d; } else if (d < next) { next = d; }
        if (slots[i] === TALKER && d <= 2) talker = true;
        if (i < u) left = d; else if (right === NOBODY) right = d;
        if (slots[i] !== MAN && d < odd) odd = d;
      }
      var big = slots[u - 1] === BIG || slots[u + 1] === BIG;
      var boxed = closed(u - 1) && closed(u + 1);
      spots.push({
        at: u,
        room: near,
        next: next,
        other: Math.max(left, right), // the nearest guy on your emptier side
        odd: odd,                     // the nearest Big Guy or Talker
        far: door === 'R' ? n - u : u + 1,
        big: big,
        talker: talker,
        boxed: boxed,
        ok: !(big && ignore !== 'big') &&
            !(talker && ignore !== 'talker') &&
            !(boxed && ignore !== 'boxed')
      });
    }

    var best = null;     // by the rules as written
    var tie = false;
    for (i = 0; i < spots.length; i++) {
      var s = spots[i];
      if (!s.ok) continue;
      if (!best || s.room > best.room) { best = s; tie = false; }
      else if (s.room === best.room) { tie = true; if (s.far > best.far) best = s; }
    }

    return {
      best: best ? best.at : n,
      room: best ? best.room : 0,
      tie: tie,
      // Sensible people settle a tie differently: more room on the other side,
      // or more distance from an oddball. Only deal scenes where they all agree.
      fair: spots.every(function (s) {
        return !s.ok || s.room < best.room ||
          (s.next <= best.next && s.other <= best.other && s.odd <= best.odd);
      }),
      spots: spots
    };
  }

  // Which rule decided the scene. Drives the explanation text and the dealer.
  function deciding(slots, door) {
    var a = analyze(slots, door);
    var n = slots.length;
    if (a.best === n) return 'leave';
    if (slots.indexOf(BIG) >= 0 && analyze(slots, door, 'big').best !== a.best) return 'big';
    if (slots.indexOf(TALKER) >= 0 && analyze(slots, door, 'talker').best !== a.best) return 'talker';
    if (a.room === NOBODY) return 'empty';
    if (a.room === 1) return 'squeeze';
    return a.tie ? 'tie' : 'room';
  }

  /*
   * Mark a choice. `reason` is why it was right (see deciding) or what was
   * wrong with it: timeout, taken, broken, left, big, talker, boxed (a man on
   * both sides), cornered (a man and a wall), close, tie.
   */
  function judge(scene, choice) {
    var slots = scene.slots;
    var n = slots.length;
    var a = analyze(slots, scene.door);
    var out = { ok: choice === a.best, best: a.best, reason: '' };
    if (out.ok) { out.reason = deciding(slots, scene.door); return out; }
    if (choice === TIMEOUT) { out.reason = 'timeout'; return out; }
    if (choice === n) { out.reason = 'left'; return out; }
    if (isPerson(slots[choice])) { out.reason = 'taken'; return out; }
    if (slots[choice] === BROKEN) { out.reason = 'broken'; return out; }
    for (var i = 0; i < a.spots.length; i++) {
      var s = a.spots[i];
      if (s.at !== choice) continue;
      out.reason = s.big ? 'big' : s.talker ? 'talker' :
        s.boxed ? (choice === 0 || choice === n - 1 ? 'cornered' : 'boxed') :
        s.room < a.room ? 'close' : 'tie';
    }
    return out;
  }

  // ------------------------------------------------------------------- scenes

  // The six scenes of the original, in order. Same layouts, same answers.
  var CLASSIC = [
    { slots: [1, 0, 0, 0, 0, 0], looks: [12, 0, 0, 0, 0, 0] },
    { slots: [0, 0, 1, 0, 1, 0], looks: [0, 0, 47, 0, 5, 0] },
    { slots: [1, 0, 1, 0, 1, 0], looks: [31, 0, 8, 0, 22, 0] },
    { slots: [0, 0, 1, 1, 0, 0], looks: [0, 0, 19, 54, 0, 0] },
    { slots: [0, 2, 0, 0, 1, 1], looks: [0, 3, 0, 0, 41, 26] },
    { slots: [0, 1, 0, 1, 0, 1], looks: [0, 9, 0, 36, 0, 60] }
  ].map(function (s, i) {
    return { index: i, level: -1, slots: s.slots, looks: s.looks, door: 'R', limit: 0, fresh: '' };
  });

  /*
   * Rush Hour. Each venue lasts six scenes and brings one new thing with it.
   * `mix` is how often each kind of puzzle comes up.
   */
  var LEVELS = [
    { id: 'diner', scenes: 6, sizes: [6], extra: [], flip: false, limit: 9000, fresh: '',
      mix: { room: 55, tie: 20, squeeze: 25 } },
    { id: 'office', scenes: 6, sizes: [5, 6], extra: [BIG], flip: false, limit: 7500, fresh: 'big',
      mix: { room: 25, tie: 15, squeeze: 15, leave: 15, big: 28, empty: 2 } },
    { id: 'bar', scenes: 6, sizes: [5, 6], extra: [BIG], flip: true, limit: 6500, fresh: 'door',
      mix: { room: 25, tie: 20, squeeze: 20, leave: 14, big: 18, empty: 3 } },
    { id: 'gas', scenes: 6, sizes: [5, 6], extra: [BIG, BROKEN], flip: true, limit: 5600, fresh: 'broken',
      mix: { room: 30, tie: 20, squeeze: 15, leave: 15, big: 17, empty: 3 } },
    { id: 'airport', scenes: 6, sizes: [6], extra: [BIG, BROKEN, TALKER], flip: true, limit: 5000, fresh: 'talker',
      mix: { room: 20, tie: 15, squeeze: 12, leave: 15, big: 15, talker: 23 } },
    { id: 'stadium', scenes: 6, sizes: [7], extra: [BIG, BROKEN, TALKER], flip: true, limit: 4300, fresh: 'seven',
      mix: { room: 20, tie: 16, squeeze: 16, leave: 15, big: 16, talker: 17 } },
    // Overtime runs until you lose, or until MAX_SCENES.
    { id: 'overtime', scenes: MAX_SCENES, sizes: [6, 7], extra: [BIG, BROKEN, TALKER], flip: true, limit: 3800, fresh: 'overtime',
      mix: { room: 20, tie: 16, squeeze: 16, leave: 16, big: 16, talker: 16 } }
  ];
  var OVERTIME_STEP_MS = 40;
  var OVERTIME_FLOOR_MS = 800;

  // mulberry32: small, fast and identical everywhere. Returns uint32s.
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (t ^ (t >>> 14)) >>> 0;
    };
  }

  function pickWeighted(next, mix) {
    var total = 0;
    var key;
    for (key in mix) total += mix[key];
    var r = next() % total;
    for (key in mix) { r -= mix[key]; if (r < 0) return key; }
    return 'room';
  }

  function randomSlots(next, level, n, want) {
    var slots = [];
    var i;
    if (want === 'empty') {
      for (i = 0; i < n; i++) slots.push(OPEN);
      return slots;
    }
    var crowd = 25 + next() % 50; // percent of urinals in use
    var specials = 0;
    for (i = 0; i < n; i++) {
      var kind = OPEN;
      if (next() % 100 < crowd) {
        kind = MAN;
        // Two specials at most, or the row turns into a circus.
        if (level.extra.length && specials < 2 && next() % 100 < 38) {
          kind = level.extra[next() % level.extra.length];
          specials++;
        }
      }
      slots.push(kind);
    }
    return slots;
  }

  /*
   * Deals the scenes of a run in order. The sequence depends on the seed and
   * nothing else, so the leaderboard can deal the same run again.
   */
  function createDeck(seed) {
    var next = rng(seed);
    var index = 0;
    var levelNo = 0;
    var inLevel = 0;
    var lastKey = '';
    var recent = []; // the last five rows, seen from the door, whoever was in them
    var lastBest = -1;
    var exitAt = 3 + next() % 3; // the diner always has one scene where the door is right

    return {
      next: function () {
        var level = LEVELS[levelNo];
        var opening = inLevel === 0;
        var want = pickWeighted(next, level.mix);
        var fresh = opening ? level.fresh : '';
        // Ease in on the first two scenes, and let a new rule matter at once: an
        // out-of-order urinal has to be the one you would have picked.
        if (index < 2) want = 'room';
        if (index === exitAt) want = 'leave';
        if (fresh === 'big') want = 'big';
        if (fresh === 'door') want = 'tie';
        if (fresh === 'broken') want = 'room';
        if (fresh === 'talker') want = 'talker';

        var slots, door, key, shape, a;
        for (var tries = 0; tries < 600; tries++) {
          var n = level.sizes[next() % level.sizes.length];
          door = level.flip && (fresh === 'door' || next() % 2) ? 'L' : 'R';
          slots = randomSlots(next, level, n, want);
          key = door + slots.join('');
          if (key === lastKey || slots.indexOf(OPEN) < 0) continue;
          shape = slots.map(function (k) { return isPerson(k) ? MAN : k; });
          if (door === 'L') shape.reverse();
          shape = shape.join('');
          if (tries < 300 && recent.indexOf(shape) >= 0) continue;
          a = analyze(slots, door);
          if (fresh === 'broken' && analyze(slots.map(function (k) { return k === BROKEN ? OPEN : k; }), door).best === a.best) continue;
          if (!a.fair) continue;
          if (tries < 500 && deciding(slots, door) !== want) continue;
          if (tries < 300 && a.best === lastBest) continue;
          break;
        }
        lastKey = key;
        recent = [shape].concat(recent).slice(0, 5);
        lastBest = a.best;

        var limit = level.limit;
        if (level.id === 'overtime') {
          limit = Math.max(OVERTIME_FLOOR_MS, level.limit - OVERTIME_STEP_MS * inLevel);
        }
        if (fresh || index === 0) limit += NEW_RULE_MS;

        var scene = {
          index: index,
          level: levelNo,
          slots: slots,
          looks: slots.map(function () { return next() % 1000; }), // appearance only
          door: door,
          limit: limit,
          fresh: fresh,
          opening: opening
        };
        index++;
        inLevel++;
        if (inLevel >= level.scenes && levelNo < LEVELS.length - 1) { levelNo++; inLevel = 0; }
        return scene;
      }
    };
  }

  // ------------------------------------------------------------------ scoring

  function createRun() {
    return {
      score: 0,
      streak: 0,
      bestStreak: 0,
      dignity: MAX_DIGNITY,
      scenes: 0,   // scenes answered
      correct: 0,
      level: 0,
      over: false,
      won: false
    };
  }

  // x1, then x2 after five in a row, up to x5 after twenty.
  function multiplier(streak) {
    return 1 + Math.min(4, Math.floor(streak / 5));
  }

  // Play one scene: updates `run` and says what happened.
  function step(run, scene, choice, ms) {
    var verdict = judge(scene, choice);
    var out = {
      ok: verdict.ok, best: verdict.best, reason: verdict.reason,
      points: 0, multiplier: multiplier(run.streak), healed: false
    };
    run.scenes++;
    run.level = scene.level;
    if (verdict.ok) {
      var spare = scene.limit - Math.max(ms, FAST_MS);
      var bonus = Math.max(0, Math.floor(100 * spare / (scene.limit - FAST_MS)));
      out.points = (100 + bonus) * out.multiplier;
      run.score += out.points;
      run.correct++;
      run.streak++;
      if (run.streak > run.bestStreak) run.bestStreak = run.streak;
      if (run.streak % HEAL_EVERY === 0 && run.dignity < MAX_DIGNITY) {
        run.dignity++;
        out.healed = true;
      }
    } else {
      run.streak = 0;
      run.dignity--;
    }
    if (run.dignity <= 0) run.over = true;
    else if (run.scenes >= MAX_SCENES) { run.over = true; run.won = true; }
    return out;
  }

  function isInt(v, min, max) {
    return typeof v === 'number' && v >= min && v <= max && Math.floor(v) === v;
  }

  /*
   * Replay a finished run from its seed and its moves ([choice, ms] pairs).
   * Returns the run, or null if the moves could not have come from the game.
   * `game` is for Jake (js/jake.js), who deals and marks in his own way.
   */
  function replay(seed, moves, game) {
    if (!isInt(seed, 0, 4294967295)) return null;
    if (!Array.isArray(moves) || !moves.length || moves.length > MAX_SCENES) return null;
    var rules = game || { createDeck: createDeck, createRun: createRun, step: step };
    var deck = rules.createDeck(seed);
    var run = rules.createRun();
    for (var i = 0; i < moves.length; i++) {
      if (run.over) return null;
      var scene = deck.next();
      var move = moves[i];
      if (!Array.isArray(move) || move.length !== 2) return null;
      if (!isInt(move[0], TIMEOUT, scene.slots.length)) return null;
      if (!isInt(move[1], MIN_MS, scene.limit)) return null;
      if (move[0] === TIMEOUT && move[1] !== scene.limit) return null;
      rules.step(run, scene, move[0], move[1]);
    }
    return run;
  }

  return {
    VERSION: VERSION,
    OPEN: OPEN, MAN: MAN, BIG: BIG, BROKEN: BROKEN, TALKER: TALKER,
    TIMEOUT: TIMEOUT, NOBODY: NOBODY,
    MIN_MS: MIN_MS, FAST_MS: FAST_MS, MAX_SCENES: MAX_SCENES,
    MAX_DIGNITY: MAX_DIGNITY, HEAL_EVERY: HEAL_EVERY,
    CLASSIC: CLASSIC, LEVELS: LEVELS,
    isPerson: isPerson, analyze: analyze, deciding: deciding, judge: judge,
    createDeck: createDeck, createRun: createRun, multiplier: multiplier,
    step: step, replay: replay
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = UrinalEngine;
