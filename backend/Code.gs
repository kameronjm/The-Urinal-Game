/** @OnlyCurrentDoc */
/*
 * The leaderboard for The Urinal Game. Made by "npm run build" from js/engine.js,
 * js/jake.js and backend/server.js, so change those and not this file.
 *
 * SETUP, once, on a computer, with a personal Google account:
 *   1. Make a new Google Sheet. In its menu: Extensions > Apps Script.
 *   2. Select everything in the editor, paste this whole file over it and save.
 *   3. Deploy > New deployment. Click the gear and choose Web app.
 *      Execute as: Me. Who has access: Anyone (not "Anyone with Google account").
 *   4. Click Deploy, then authorize it with your own account. If Google says it
 *      has not verified the app, that is because you are the author: Advanced >
 *      Go to (your project) > Allow.
 *   5. Copy the web app URL, the one ending in /exec, into config.js.
 * To check it, open that URL in a private window. It should show text starting
 * with {"ok":true and there should be two new tabs in your Sheet: Scores, which is
 * for Rush Hour, and Jake Mode.
 *
 * TAKING A SCORE DOWN: type anything in its Hide column, or delete the row. The
 * board follows within a minute. Sort and edit the rows as you like, but leave the
 * columns where they are. To look something up use a filter view, because an
 * ordinary filter is removed when the next score comes in.
 *
 * UPDATING: paste the new file over the old one and save. Then Deploy > Manage
 * deployments > pencil > Version: New version > Deploy. Saving alone changes
 * nothing, and New deployment gives you a different URL.
 *
 * TROUBLE: if the URL shows "error":"server", the reason is under Project
 * Settings > Script properties > LAST_ERROR.
 */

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

/*
 * Jake Mode: the house rules, backwards.
 *
 * Jake is only here for the company, so the right urinal is the one that makes
 * the most people wish they had waited. Bathrooms, clock and points are those of
 * Rush Hour (js/engine.js). Only the manners are missing.
 *
 * The leaderboard replays his runs with this same code, as it does with those of
 * Rush Hour. Changing anything here that affects scenes or scores? Bump VERSION,
 * rebuild the backend and redeploy it.
 */
var JakeEngine = (function (E) {
  'use strict';

  // The last two digits are his own. The rest is Rush Hour's, because a change to
  // its clock or its points is a change to his. That makes it higher than any of
  // Rush Hour's own, so a script that has never heard of Jake says it is behind,
  // and the page keeps his runs until it has caught up.
  var VERSION = E.VERSION * 100 + 1;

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

  // A run from its seed and its moves, or null if this game cannot have made them.
  function replay(seed, moves) {
    return E.replay(seed, moves, { createDeck: createDeck, createRun: createRun, step: step });
  }

  return {
    VERSION: VERSION,
    analyze: analyze, deciding: deciding, judge: judge,
    createDeck: createDeck, createRun: createRun, step: step, replay: replay
  };
})(typeof module !== 'undefined' && module.exports ? require('./engine.js') : UrinalEngine);

if (typeof module !== 'undefined' && module.exports) module.exports = JakeEngine;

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
