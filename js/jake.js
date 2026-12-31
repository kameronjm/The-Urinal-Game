/*
 * Jake Mode: the house rules, backwards.
 *
 * Jake is only here for the company, so the right urinal is the one that makes
 * the most people wish they had waited. Bathrooms, clock and points are those of
 * Rush Hour (js/engine.js). Only the manners are missing.
 *
 * Nothing in here goes to the leaderboard, so the script behind it does not have
 * to know about Jake.
 */
var JakeEngine = (function (E) {
  'use strict';

  // Goes with a run that was cut off. Not a number, so that a page from before
  // Jake does not take the run for one of its own.
  var VERSION = 'jake-1';

  var OPEN = E.OPEN;
  var MAN = E.MAN;
  var BIG = E.BIG;
  var BROKEN = E.BROKEN;
  var TALKER = E.TALKER;

  // ---------------------------------------------------------------- etiquette

  /*
   * What Jake believes:
   *   1. Get right next to somebody.
   *   2. Between two is better than next to one.
   *   3. On a tie, take the one nearest the door, where everybody walks past.
   *   4. Nobody to bother? Leave.
   *   5. Next to The Big Guy beats everything.
   *   6. The Talker likes company, so he does not count.
   *
   * Returns the same as analyze() in js/engine.js: the best choice (the door is
   * slots.length) and the working for every open urinal. `ignore` switches rule 5
   * or 6 off.
   */
  function analyze(slots, door, ignore) {
    var n = slots.length;
    var spots = [];
    var i, u;

    function minds(kind) {
      return kind === MAN || kind === BIG || (kind === TALKER && ignore === 'talker');
    }

    for (u = 0; u < n; u++) {
      if (slots[u] !== OPEN) continue;
      var near = E.NOBODY;
      var next = E.NOBODY;
      for (i = 0; i < n; i++) {
        if (!minds(slots[i])) continue;
        var d = i > u ? i - u : u - i;
        if (d < near) { next = near; near = d; } else if (d < next) { next = d; }
      }
      spots.push({
        at: u,
        guys: (minds(slots[u - 1]) ? 1 : 0) + (minds(slots[u + 1]) ? 1 : 0), // who will mind him
        bigs: (slots[u - 1] === BIG ? 1 : 0) + (slots[u + 1] === BIG ? 1 : 0),
        next: next,                                                         // the second nearest guy
        steps: door === 'R' ? n - u : u + 1,
        chat: slots[u - 1] === TALKER || slots[u + 1] === TALKER
      });
    }

    function big(s) { return s.bigs > 0 && ignore !== 'big'; }

    // Positive if Jake likes `a` better than `b`, zero if it is up to the door.
    function rank(a, b) { return (big(a) - big(b)) * 9 + a.guys - b.guys; }

    var best = null;
    var tie = false;
    var free = spots.filter(function (s) { return s.guys > 0; });
    free.forEach(function (s) {
      var r = best ? rank(s, best) : 1;
      if (r > 0) { best = s; tie = false; } else if (r === 0) { tie = true; if (s.steps < best.steps) best = s; }
    });

    return {
      best: best ? best.at : n,
      guys: best ? best.guys : 0,
      tie: tie,
      /*
       * People who go by feel would settle some rooms differently: two Big Guys
       * beat one, the next guy along is close as well, or there is somebody in
       * there but no way to get at him. Only deal rooms where they all agree.
       */
      fair: best ? free.every(function (s) {
        return s === best || rank(s, best) < 0 || (s.bigs <= best.bigs && s.next >= best.next);
      }) : !slots.some(minds),
      spots: spots
    };
  }

  // Which rule decided the scene: beside, between, tie, leave, big or talker.
  function deciding(slots, door) {
    var a = analyze(slots, door);
    if (slots.indexOf(BIG) >= 0 && analyze(slots, door, 'big').best !== a.best) return 'big';
    if (slots.indexOf(TALKER) >= 0 && analyze(slots, door, 'talker').best !== a.best) return 'talker';
    if (a.best === slots.length) return 'leave';
    return a.tie ? 'tie' : a.guys > 1 ? 'between' : 'beside';
  }

  /*
   * Mark a choice. `reason` is why it was right (see deciding) or what was wrong
   * with it: timeout, taken, broken, left, talker (next to him, and he does not
   * count), empty (nobody to bother at all), alone (nobody to bother there), big
   * (not next to him), half (one guy where there could have been two), tie (the
   * wrong end). `guys` is how many are standing next to Jake.
   */
  function judge(scene, choice) {
    var slots = scene.slots;
    var n = slots.length;
    var a = analyze(slots, scene.door);
    var spot = a.spots.find(function (s) { return s.at === choice; });
    var best = a.spots.find(function (s) { return s.at === a.best; });
    var out = { ok: choice === a.best, best: a.best, reason: '', guys: spot ? spot.guys : 0 };
    if (out.ok) out.reason = deciding(slots, scene.door);
    else if (choice === E.TIMEOUT) out.reason = 'timeout';
    else if (choice === n) out.reason = 'left';
    else if (!spot) out.reason = slots[choice] === BROKEN ? 'broken' : 'taken';
    else if (spot.chat && (!spot.guys || analyze(slots, scene.door, 'talker').best === choice)) out.reason = 'talker';
    else if (!spot.guys) out.reason = a.best === n ? 'empty' : 'alone';
    else if (best.bigs && !spot.bigs) out.reason = 'big';
    else out.reason = spot.guys === best.guys ? 'tie' : spot.chat ? 'talker' : 'half';
    return out;
  }

  // ------------------------------------------------------------------- scenes

  // How often each kind of puzzle comes up in the venues of Rush Hour.
  var MIX = {
    diner: { beside: 25, tie: 35, between: 40 },
    office: { beside: 15, tie: 20, between: 27, big: 32, leave: 6 },
    bar: { beside: 12, tie: 35, between: 25, big: 22, leave: 6 },
    gas: { beside: 14, tie: 27, between: 27, big: 24, leave: 8 },
    airport: { beside: 10, tie: 20, between: 20, big: 18, talker: 26, leave: 6 },
    stadium: { beside: 10, tie: 22, between: 22, big: 20, talker: 20, leave: 6 },
    overtime: { beside: 10, tie: 22, between: 22, big: 20, talker: 20, leave: 6 }
  };
  var OVERTIME_STEP_MS = 40;
  var OVERTIME_FLOOR_MS = 800;
  var NEW_RULE_MS = 3000; // extra time to find your bearings: scene one, and every new rule

  // mulberry32, as in js/engine.js.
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
    return 'tie';
  }

  function randomSlots(next, level, want) {
    var n = level.sizes[next() % level.sizes.length];
    var crowd = 25 + next() % 50; // percent of urinals in use
    var specials = 0;
    var slots = [];
    for (var i = 0; i < n; i++) {
      var kind = OPEN;
      if (want === 'leave') { // nobody at all, and not much plumbing either
        if (level.extra.indexOf(BROKEN) >= 0 && specials < 2 && next() % 100 < 25) { kind = BROKEN; specials++; }
      } else if (next() % 100 < crowd) {
        kind = MAN;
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
   * Deals the scenes of a run in order, the same ones for the same seed. What a
   * polite person would do is never right.
   */
  function createDeck(seed) {
    var next = rng(seed);
    var index = 0;
    var levelNo = 0;
    var inLevel = 0;
    var lastKey = '';
    var recent = []; // the last five rows, seen from the door, whoever was in them
    var lastBest = -1;
    var exitAt = 3 + next() % 3; // the diner is empty once

    return {
      next: function () {
        var level = E.LEVELS[levelNo];
        var opening = inLevel === 0;
        var want = pickWeighted(next, MIX[level.id]);
        var fresh = opening ? level.fresh : '';
        // One guy first, then two, and let a new rule matter at once: an
        // out-of-order urinal has to be the one Jake had his eye on.
        if (index === 0) want = 'beside';
        if (index === 1) want = 'between';
        if (index === exitAt) want = 'leave';
        if (fresh === 'big') want = 'big';
        if (fresh === 'door') want = 'tie';
        if (fresh === 'broken') want = 'between';
        if (fresh === 'talker') want = 'talker';

        var slots, door, key, shape, a;
        for (var tries = 0; tries < 4000; tries++) { // the first out-of-order urinal takes hundreds
          door = level.flip && (fresh === 'door' || next() % 2) ? 'L' : 'R';
          slots = randomSlots(next, level, want);
          key = door + slots.join('');
          if (key === lastKey || slots.indexOf(OPEN) < 0) continue;
          shape = slots.map(function (k) { return E.isPerson(k) ? MAN : k; });
          if (door === 'L') shape.reverse();
          shape = shape.join('');
          if (tries < 300 && recent.indexOf(shape) >= 0) continue;
          a = analyze(slots, door);
          if (!a.fair || E.analyze(slots, door).best === a.best) continue;
          if (fresh === 'broken' && analyze(slots.map(function (k) { return k === BROKEN ? OPEN : k; }), door).best === a.best) continue;
          if (tries < 3600 && deciding(slots, door) !== want) continue;
          if (tries < 3600 && slots.indexOf(OPEN) === slots.lastIndexOf(OPEN)) continue; // no choice
          if (tries < 300 && a.best === lastBest) continue;
          break;
        }
        lastKey = key;
        recent = [shape].concat(recent).slice(0, 5);
        lastBest = a.best;

        var limit = level.limit;
        if (level.id === 'overtime') limit = Math.max(OVERTIME_FLOOR_MS, limit - OVERTIME_STEP_MS * inLevel);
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
        if (inLevel >= level.scenes && levelNo < E.LEVELS.length - 1) { levelNo++; inLevel = 0; }
        return scene;
      }
    };
  }

  // ------------------------------------------------------------------ scoring

  function createRun() {
    var run = E.createRun();
    run.guys = 0; // everybody Jake has stood next to
    return run;
  }

  // Rush Hour does the sums: two free urinals, of which the first is right.
  function step(run, scene, choice, ms) {
    var verdict = judge(scene, choice);
    var out = E.step(run, { slots: [OPEN, OPEN], door: 'R', limit: scene.limit, level: scene.level }, verdict.ok ? 0 : 1, ms);
    out.best = verdict.best;
    out.reason = verdict.reason;
    run.guys += verdict.guys;
    return out;
  }

  function isInt(v, min, max) {
    return typeof v === 'number' && v >= min && v <= max && Math.floor(v) === v;
  }

  // A run from its seed and its moves, or null if this game cannot have made them.
  function replay(seed, moves) {
    if (!isInt(seed, 0, 4294967295) || !Array.isArray(moves) || !moves.length) return null;
    var deck = createDeck(seed);
    var run = createRun();
    for (var i = 0; i < moves.length; i++) {
      if (run.over) return null;
      var scene = deck.next();
      var move = moves[i];
      if (!Array.isArray(move) || !isInt(move[0], E.TIMEOUT, scene.slots.length) || !isInt(move[1], 0, scene.limit)) return null;
      step(run, scene, move[0], move[1]);
    }
    return run;
  }

  return {
    VERSION: VERSION,
    analyze: analyze, deciding: deciding, judge: judge,
    createDeck: createDeck, createRun: createRun, step: step, replay: replay
  };
})(typeof module !== 'undefined' && module.exports ? require('./engine.js') : UrinalEngine);

if (typeof module !== 'undefined' && module.exports) module.exports = JakeEngine;
