/*
 * Screens, input and the game loop.
 */
(function (UG) {
  'use strict';

  var E = window.UrinalEngine;
  var J = window.JakeEngine;
  var Stage = UG.Stage;
  var lines = UG.lines;
  var audio = UG.audio;
  var board = UG.board;

  // The smallest glass everything still fits on, in LCD pixels.
  var MIN_W = 164;
  var MIN_H = 168;
  var COMFY_H = 200;
  var HUD_H = 13;
  var METER_H = 11;
  // Text gets four lines, five where the glass is tall enough to spare them.
  var SAY_H = 63;
  var SAY_TALL_H = 77;
  var ROOMY_H = 215;
  var WIDE_W = 216; // room for a menu in two columns

  var RIGHT_MS = 1300;      // how long CORRECT! stays up; a tap skips it
  var STORY_MS = 900;       // the same for Jake, who has a story to tell,
  var LETTER_MS = 48;       // and then this for every letter of it
  var SETTLE_MS = 450;      // ignore taps this long after a mistake
  var GHOST_MS = 300;       // and this long after a menu appears
  var EARLY_MS = 400;       // and after a question: nobody has read it yet
  var HASTE_MS = 700;       // and longer where a hasty tap costs the run or your name
  var STUBBORN_MS = 800;    // who keeps tapping for this long after that means it
  var RESTING_MS = 600;     // a finger that has not moved for this long is only holding the phone
  var ROLL_PX = 20;         // and rolls about this far on its own
  var STALL_MS = 1000;      // no frame for this long means the phone had other business
  var DAY_MS = 24 * 60 * 60 * 1000;
  var WEEK_MS = 7 * DAY_MS;

  function $(id) { return document.getElementById(id); }

  var ui = {
    bezel: $('bezel'), lcd: $('lcd'), unit: $('unit'), score: $('score'), streak: $('streak'), dignity: $('dignity'),
    stage: $('stage'), banner: $('banner'), bladder: $('bladder'), level: $('level'),
    notice: $('notice'), say: $('say'), panel: $('panel'), aloud: $('aloud'), keys: $('keys'), digits: $('digits')
  };

  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hasKeyboard = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var stage = new Stage($('scene'), calm);
  var screen = {};

  // ---------------------------------------------------------------- helpers

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function fmt(n) { return Number(n).toLocaleString('en-US'); }

  function load(key) {
    try { return window.localStorage.getItem('ug.' + key); } catch (e) { return null; }
  }

  function save(key, value) {
    try { window.localStorage.setItem('ug.' + key, value); } catch (e) { /* private mode */ }
  }

  function buzz(pattern) {
    if (navigator.vibrate && !audio.muted) navigator.vibrate(pattern);
  }

  // say('text', ['class', 'text'], node, ...) fills the text area.
  function say() {
    ui.say.textContent = '';
    for (var i = 0; i < arguments.length; i++) {
      var part = arguments[i];
      if (!part) continue;
      if (part.nodeType) ui.say.append(part);
      else if (Array.isArray(part)) {
        var p = make('p');
        p.append(make('span', part[0], part[1]));
        ui.say.append(p);
      } else ui.say.append(make('p', '', part));
    }
  }

  function banner(text, good) {
    ui.banner.className = 'banner';
    if (!text) return;
    ui.banner.textContent = text;
    void ui.banner.offsetWidth; // restart the animation
    ui.banner.className = 'banner on' + (good ? ' good' : '');
  }

  // Words in place of the bladder meter. No words, and the meter is back.
  function notice(text, blink) {
    ui.bladder.classList.toggle('asking', Boolean(text));
    ui.notice.className = blink ? 'go' : '';
    ui.notice.textContent = text || '';
  }

  function shake() {
    ui.stage.classList.remove('shake');
    void ui.stage.offsetWidth;
    ui.stage.classList.add('shake');
  }

  // ----------------------------------------------------------------- layout

  /*
   * Android's in-app browsers blow up all text by the phone's font setting, and
   * some other browsers can be told to. The glass has no room for that, so find
   * out by how much and let the CSS divide it back out.
   */
  var ruler = make('i', 'ruler', '0');
  ruler.setAttribute('aria-hidden', 'true');

  function measureText() {
    [['--type-zoom', '1'], ['--line-zoom', '100px']].forEach(function (z) {
      ruler.style.lineHeight = z[1]; // of 100px type, so either way it should come out 100px high
      document.documentElement.style.setProperty(z[0], ruler.getBoundingClientRect().height / 100 || 1);
    });
  }

  function gcd(a, b) { return b ? gcd(b, a % b) : a; }

  /*
   * Size the glass to a whole number of LCD pixels, tell the CSS how big one
   * is, then line the digit keys up under the columns. A picture that starts or
   * ends between two pixels of the phone comes out smudged, so the glass and
   * everything stacked on it is also a whole number of CSS pixels, and starts
   * on one.
   */
  function layout() {
    measureText();
    var style = getComputedStyle(ui.bezel);
    var w = ui.bezel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    var h = ui.bezel.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (w <= 0 || h <= 0) return;
    var dpr = window.devicePixelRatio || 1;
    var scale = UG.Lcd.scaleFor(w, h, MIN_W, MIN_H);
    // On a big screen the letters are large enough long before the room is.
    if (scale > 3 * dpr) scale = Math.max(Math.ceil(3 * dpr), UG.Lcd.scaleFor(w, h, MIN_W, COMFY_H));
    var px = scale / dpr;
    var odd = dpr % 1 !== 0; // then only the device's own pixels are whole
    var step = odd ? 1 : dpr / gcd(scale, dpr); // this many LCD pixels fill whole CSS pixels
    var cols = Math.floor(w / px / step + 0.01) * step;
    var rows = Math.floor(h / px / step + 0.01) * step;
    var root = document.documentElement.style;
    root.setProperty('--px', px + 'px');
    root.setProperty('--hair', (1 / dpr) + 'px');
    [['--hud-h', HUD_H], ['--meter-h', METER_H], ['--say-h', rows >= ROOMY_H ? SAY_TALL_H : SAY_H]].forEach(function (v) {
      root.setProperty(v[0], Math.ceil(v[1] / step) * step * px + 'px');
    });
    ui.lcd.classList.toggle('wide', cols >= WIDE_W);
    ui.lcd.style.width = cols * px + 'px';
    ui.lcd.style.height = rows * px + 'px';
    ui.lcd.style.left = ui.lcd.style.top = '0px';
    var at = ui.lcd.getBoundingClientRect();
    var grid = odd ? dpr : 1;
    ui.lcd.style.left = Math.round(at.left * grid) / grid - at.left + 'px';
    ui.lcd.style.top = Math.round(at.top * grid) / grid - at.top + 'px';
    // A page that is too tall for this glass has to do without its extras.
    var text = ui.panel.firstChild;
    if (text) {
      text.classList.remove('tight');
      text.classList.toggle('tight', text.scrollHeight > text.clientHeight + 1);
    }
    // On a page of text the scene is hidden, but the keys still go by its columns.
    stage.fit(cols * px, ui.stage.getBoundingClientRect().height || 100 * px, scale, step);
    placeKeys();
    stage.draw(performance.now());
  }

  var digitKeys = [];

  function buildKeys() {
    for (var i = 1; i <= 8; i++) {
      var key = make('button', i === 8 ? 'door' : '');
      var cap = make('span', '', i === 8 ? '' : i);
      key.type = 'button';
      key.dataset.key = i === 8 ? 'DOOR' : i;
      if (i === 8) {
        cap.innerHTML = '<svg viewBox="0 0 12 18" aria-hidden="true"><path d="M0 0h12v18H0zM2 2v14h8V2z" fill-rule="evenodd"/><path d="M7 8h2v3H7z"/></svg>';
      }
      key.append(cap);
      ui.digits.append(key);
      digitKeys.push(key);
    }
  }

  // One key per column, door included, in the same order as on the glass.
  function placeKeys() {
    var offset = ui.lcd.getBoundingClientRect().left - ui.digits.getBoundingClientRect().left;
    var cols = stage.columns();
    var n = cols.length - 1;
    digitKeys.forEach(function (key, i) {
      var col = i === 7 ? cols[n] : i < n ? cols[i] : null;
      key.hidden = !col;
      if (!col) return;
      key.style.left = (offset + col.left) + 'px';
      key.style.width = col.width + 'px';
    });
  }

  // Which digit keys do something right now, and what a screen reader calls them.
  function labelKeys(digits, door, names) {
    digitKeys.forEach(function (key, i) {
      var on = i === 7 ? Boolean(door) : i < digits;
      key.setAttribute('aria-disabled', String(!on));
      key.setAttribute('aria-label', i === 7 ? (door || 'Door') : names ? names[i] : String(i + 1));
    });
  }

  function labelScene(scene) {
    var names = scene.slots.map(function (kind, i) {
      return 'Urinal ' + (i + 1) + ', ' + ['free', 'taken', 'The Big Guy', 'out of order', 'The Talker'][kind];
    });
    labelKeys(scene.slots.length, 'Leave through the door, on the ' + (scene.door === 'R' ? 'right' : 'left'), names);
  }

  // The scene in words, for screen readers.
  function describe(scene) {
    var list = function (kind) {
      return scene.slots.map(function (k, i) { return k === kind ? i + 1 : 0; }).filter(Boolean).join(', ');
    };
    return [['Taken: ', E.MAN], ['The Big Guy: ', E.BIG], ['The Talker: ', E.TALKER], ['Out of order: ', E.BROKEN]]
      .filter(function (p) { return list(p[1]); })
      .map(function (p) { return p[0] + list(p[1]) + '. '; }).join('') +
      scene.slots.length + ' urinals, door on the ' + (scene.door === 'R' ? 'right.' : 'left.');
  }

  // ---------------------------------------------------------------- screens

  /*
   * A screen is an object with any of these:
   *   key(k)      a calculator key: '1'..'7', DOOR, LEFT, RIGHT, ENTER, CLEAR
   *   type()      a letter on a real keyboard; true if it is not to be a key as well
   *   pick(c, at) a column of the scene was chosen (n means the door) by a finger
   *               that got there at that time
   *   tap()       any other tap on the glass
   *   frame(now, dt)  every animation frame
   *   hide()      the page went to the background
   */
  function go(view, next) {
    screen = next;
    stash();
    ui.aloud.textContent = '';
    banner('');
    ui.stage.classList.remove('shake');
    stage.show(Stage.EMPTY_ROOM, 'classic', { empty: true }); // six keys, door on the right
    ui.lcd.dataset.view = view;
    layout();
  }

  /*
   * A numbered list, driven by tap, digit keys or arrows and 2nd. It ignores
   * the first moment after it appears: that tap was meant for the last screen.
   * So was the next one, if it follows right away, but not for ever.
   *
   * A long list ends with two short ones, which share a line on a narrow glass.
   */
  function numbered(items, back, wait) {
    var box = make('div', 'menu');
    var at = 0;
    var ready = 0;
    var limit = 0;
    box.style.setProperty('--rows', Math.ceil(items.length / 2));
    function hold(ms) {
      ready = Math.max(ready, performance.now() + ms);
      limit = ready + STUBBORN_MS;
    }
    function settled() {
      var now = performance.now();
      if (now > ready) return true;
      ready = Math.min(limit, Math.max(ready, now + GHOST_MS));
      return false;
    }
    function act(i) {
      if (settled()) items[i][1]();
    }
    var buttons = items.map(function (item, i) {
      var b = make('button');
      b.type = 'button';
      b.dataset.n = i + 1;
      b.append(make('b', '', item[0]));
      if (item[2]) b.append(make('small', '', item[2]));
      b.addEventListener('click', function () { audio.play('key'); act(i); });
      b.addEventListener('focus', function () { if (at !== i) mark(i); });
      box.append(b);
      return b;
    });
    function mark(i) { // -1 marks nothing
      at = i;
      buttons.forEach(function (b, j) { b.classList.toggle('at', j === at); });
      if (i >= 0 && box.contains(document.activeElement)) buttons[i].focus(); // the cursor and the focus are one
    }
    if (items.length > 3) {
      var pair = make('div', 'pair');
      pair.append(buttons[items.length - 2], buttons[items.length - 1]);
      box.append(pair);
    }
    mark(0);
    hold(wait || GHOST_MS);
    return {
      box: box,
      mark: mark,
      marked: function () { return at >= 0; },
      hold: hold,
      settled: settled,
      count: items.length,
      rename: function (i, text) { buttons[i].querySelector('b').textContent = text; },
      key: function (k) {
        if (items[k - 1]) act(k - 1);
        else if (k === 'LEFT') mark(at > 0 ? at - 1 : items.length - 1);
        else if (k === 'RIGHT') mark(at + 1 < items.length ? at + 1 : 0);
        else if (k === 'ENTER' && at >= 0) act(at);
        else if ((k === 'CLEAR' || k === 'DOOR') && back && settled()) back();
      }
    };
  }

  function soundLabel() { return 'SOUND: ' + (audio.muted ? 'OFF' : 'ON'); }

  function menu(at) {
    var best = Math.max(myBest(RUSH), myBest(JAKE));
    var list = numbered([
      ['CLASSIC SIX', classic, 'UNTIMED'],
      ['RUSH HOUR', startRush, 'RANKED'],
      ['JAKE MODE', meetJake, 'RANKED &\u00A0RUDE'], // where there is only room for one, that is the first
      ['HIGH SCORES', scores, best ? fmt(best) : ''],
      ['RULES', rules],
      [soundLabel(), function () {
        audio.muted = !audio.muted;
        save('muted', audio.muted ? '1' : '');
        list.rename(5, soundLabel());
        list.mark(5);
        audio.play('right');
      }]
    ]);
    list.mark(typeof at === 'number' ? at : load('classic') ? 1 : 0);
    ui.panel.textContent = '';
    ui.panel.append(list.box);

    // The bathroom stays busy behind the title, and now and then Jake drops in.
    var deck = E.createDeck(Math.floor(Math.random() * 1e9));
    var changeAt = 0;
    var shown = 0;
    go('menu', {
      key: list.key,
      frame: function (now) {
        if (now < changeAt) return;
        changeAt = now + 3500;
        var s = deck.next();
        while (s.slots.length !== 6 || s.door !== 'R') s = deck.next();
        var spot = J.analyze(s.slots, s.door).best;
        var jake = ++shown % 3 === 0 && spot < s.slots.length;
        stage.show(s, 'classic', { title: true, empty: !jake, jake: jake, at: spot });
      }
    });
    labelKeys(list.count);
  }

  // ------------------------------------------------------------ classic six

  function classic() {
    var i = 0;
    var right = 0;
    var state = '';
    var askedAt = 0;
    var readyAt = 0;
    var scene;

    function ask() {
      scene = E.CLASSIC[i];
      stage.show(scene, 'classic');
      labelScene(scene);
      banner('');
      ui.score.textContent = right;
      ui.streak.textContent = 'SCENE ' + (i + 1) + '/' + E.CLASSIC.length;
      say(['spoken', describe(scene)], lines.classic[i].open);
      state = 'ask';
      askedAt = performance.now();
    }

    function choose(c) {
      if (performance.now() - askedAt < EARLY_MS) return;
      var verdict = E.judge(scene, c);
      if (verdict.reason === 'taken' || verdict.reason === 'left') {
        // The original never counted these. It just told you off.
        audio.play('wrong');
        buzz(60);
        shake();
        say(lines.retry(verdict.reason));
        return;
      }
      if (verdict.ok) right++;
      ui.score.textContent = right;
      stage.hover(Stage.NONE);
      stage.send(c, verdict.ok ? 'relief' : 'shame');
      if (!verdict.ok) stage.blink(verdict.best);
      audio.play(verdict.ok ? 'right' : 'wrong');
      if (verdict.ok) audio.play(c === scene.slots.length ? 'door' : 'flush');
      buzz(verdict.ok ? 15 : [60, 40, 60]);
      banner(verdict.ok ? 'CORRECT!' : 'WRONG!', verdict.ok);
      say(['spoken', verdict.ok ? 'Correct.' : 'Wrong.'], lines.classic[i][verdict.ok ? 'right' : 'wrong'], ['go', 'TAP TO GO ON']);
      state = 'wait';
      readyAt = performance.now() + SETTLE_MS;
    }

    function next() {
      if (performance.now() < readyAt) return;
      i++;
      if (i < E.CLASSIC.length) ask();
      else finish();
    }

    function finish() {
      save('classic', String(Math.max(right, Number(load('classic')) || 0)));
      page([
        make('p', '', 'CLASSIC SIX'),
        make('p', 'big center', right + '/6'),
        make('p', '', lines.classicEnd[right]),
        make('p', '', 'That is where the old game ended. Rush Hour does not.')
      ], [
        ['RUSH HOUR', startRush],
        ['CLASSIC AGAIN', classic],
        ['MENU', menu]
      ]);
      audio.play(right === 6 ? 'heal' : 'level');
    }

    go('classic', {
      key: function (k) {
        if (k === 'CLEAR') menu();
        else if (state === 'wait') next();
        else playKey(k, scene, choose);
      },
      pick: function (c, at) { if (state === 'wait') next(); else if (at > askedAt) choose(c); },
      tap: function () { if (state === 'wait') next(); }
    });
    ui.unit.textContent = 'SCORE';
    ui.dignity.textContent = '';
    ui.streak.className = 'streak';
    ask();
  }

  // Digit keys choose at once; arrows move the cursor and 2nd chooses.
  function playKey(k, scene, choose) {
    var n = scene.slots.length;
    var at = stage.hovered;
    if (k === 'DOOR') choose(n);
    else if (k >= 1 && k <= n) choose(k - 1);
    else if (k === 'ENTER' && at !== Stage.NONE) choose(at);
    else if (k === 'LEFT' || k === 'RIGHT') {
      // Walk the columns in screen order, with the door at whichever end it is.
      var order = scene.slots.map(function (_, i) { return i; });
      if (scene.door === 'R') order.push(n); else order.unshift(n);
      var pos = order.indexOf(at);
      if (k === 'RIGHT') pos = (pos + 1) % order.length;
      else pos = pos <= 0 ? order.length - 1 : pos - 1;
      stage.hover(order[pos]);
      audio.play('move');
    }
  }

  // ------------------------------------------------- rush hour and jake mode

  // The same game with and without manners. `rules` deals and marks, `words` has
  // the texts, `rest` is how long a right answer with that text stays up, `id` is
  // what the leaderboard calls it, and `line` where the menu opens afterwards.
  var RUSH = { rules: E, words: lines, rest: function () { return RIGHT_MS; } };
  var JAKE = {
    rules: J, words: lines.jake, id: 'jake', line: 2,
    rest: function (story) { return STORY_MS + LETTER_MS * story.length; }
  };

  function rush() { play(RUSH); }
  function jake() { play(JAKE); }

  // What the card before each venue shows off.
  var CARD_SCENES = {
    '': { slots: [1, 0, 0, 1, 0, 0], looks: [12, 0, 0, 47, 0, 0], door: 'R' },
    big: { slots: [0, 0, 2, 0, 0, 0], looks: [0, 0, 3, 0, 0, 0], door: 'R' },
    door: { slots: [0, 0, 0, 0, 0, 0], looks: [0, 0, 0, 0, 0, 0], door: 'L' },
    broken: { slots: [0, 0, 3, 0, 0, 0], looks: [0, 0, 0, 0, 0, 0], door: 'R' },
    talker: { slots: [0, 0, 4, 0, 0, 0], looks: [0, 0, 5, 0, 0, 0], door: 'R' },
    seven: { slots: [1, 1, 0, 1, 1, 0, 1], looks: [5, 18, 0, 33, 71, 0, 90], door: 'R' },
    overtime: { slots: [1, 0, 2, 0, 4, 0, 3], looks: [8, 0, 3, 0, 5, 0, 0], door: 'L' }
  };
  // Jake needs somebody to stand next to.
  var JAKE_SCENES = {
    '': { slots: [0, 1, 0, 1, 0, 0], looks: [0, 12, 0, 47, 0, 0], door: 'R' },
    door: { slots: [0, 0, 1, 0, 0, 0], looks: [0, 0, 26, 0, 0, 0], door: 'L' },
    broken: { slots: [0, 1, 3, 1, 0, 0], looks: [0, 31, 0, 9, 0, 0], door: 'R' },
    talker: { slots: [0, 0, 4, 0, 1, 0], looks: [0, 0, 5, 0, 22, 0], door: 'R' }
  };

  function startRush() {
    if (load('rules')) { rush(); return; }
    // First time out: the house rules on one page.
    save('rules', '1');
    page([make('p', '', 'HOUSE RULES'), ruleList([
      'Most room wins.',
      'Tie? Away from the door.',
      'Keep one side free. The door counts, the wall does not.',
      'No good spot? Leave.'
    ])], [['GOT IT', rush]]);
  }

  function ruleList(rules, dash) {
    var list = make(dash ? 'ul' : 'ol', 'rule-list');
    rules.forEach(function (text, i) {
      var li = make('li');
      li.append(make('span', '', dash || (i + 1) + ':'), make('span', '', text));
      list.append(li);
    });
    return list;
  }

  /*
   * Android's back gesture starts where a thumb slides in from the edge. During
   * a run the first one pauses the game instead of throwing it away.
   */
  var backGuard = null;

  function guardBack(on) {
    if (backGuard) backGuard.destroy();
    backGuard = null;
    if (!on || !window.CloseWatcher) return;
    backGuard = new window.CloseWatcher();
    backGuard.onclose = function () {
      backGuard = null;
      if (screen.hide) screen.hide();
    };
  }

  // `saved` is a run that was cut off: its seed, the moves so far, and the time
  // spent on the question that was open.
  function play(game, saved) {
    var rules = game.rules;
    var words = game.words;
    var isJake = game === JAKE;
    var seed = saved ? saved.seed : window.crypto && window.crypto.getRandomValues ?
      window.crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 4294967296);
    var deck = rules.createDeck(seed);
    var run = rules.createRun();
    var moves = [];
    var scene = null;
    var venue = null;
    var inVenue = 0;
    var state = '';
    var since = 0;    // when the current state began, on the performance clock
    var rest = 0;     // how long the right answer on the screen stays there
    var nextTick = 0;
    var paused = null;
    var stoppedAt = 0;       // while paused: when the clock stopped, if it did
    var resumedAt = 0;
    var interrupted = false; // the phone stopped the clock during this scene

    function enter(next) {
      state = next;
      since = performance.now();
    }

    function hud() {
      ui.score.textContent = fmt(run.score);
      var m = E.multiplier(run.streak);
      ui.streak.textContent = m > 1 ? 'x' + m : '';
      ui.streak.className = 'streak' + (m > 1 ? ' hot' : '');
      drawDignity(run.dignity, words.lives);
    }

    function draw() {
      scene = deck.next();
      if (scene.opening) {
        venue = words.venues[E.LEVELS[scene.level].id];
        inVenue = 0;
      }
    }

    function deal(spent) {
      draw();
      banner('');
      if (scene.opening && !spent) card(); else ask();
      if (!spent) return;
      since -= spent;
      fill(Math.min(1, spent / scene.limit));
    }

    function card() {
      var sample = (isJake && JAKE_SCENES[scene.fresh]) || CARD_SCENES[scene.fresh] || CARD_SCENES[''];
      stage.show(sample, E.LEVELS[scene.level].id,
        isJake ? { jake: true, at: rules.analyze(sample.slots, sample.door).best } : { empty: true });
      placeKeys();
      labelKeys(0);
      banner(venue.name);
      say(['spoken', venue.name + '.'], venue.isNew ? ['inverse', 'NEW: ' + venue.isNew] : null, venue.card,
        ['spoken', 'Press 2nd when ready.']);
      notice('TAP WHEN READY', true);
      audio.play('level');
      enter('card');
    }

    function ask() {
      inVenue++;
      stage.show(scene, E.LEVELS[scene.level].id, { jake: isJake });
      placeKeys();
      labelScene(scene);
      banner('');
      // The first scene of a venue repeats what is new. After that, small talk.
      say(['spoken', describe(scene)], ['dim', scene.fresh ? 'NEW: ' + venue.isNew : venue.name + ' ' + inVenue],
        scene.fresh ? venue.card : words.mutter(!scene.slots.some(E.isPerson)));
      notice('');
      fill(0);
      nextTick = 0.7;
      interrupted = false;
      enter('ask');
    }

    function fill(f) {
      ui.level.style.transform = 'scaleX(' + f.toFixed(4) + ')';
      ui.bladder.classList.toggle('urgent', f > 0.7);
    }

    function choose(c) {
      var now = performance.now();
      var ms = Math.round(now - since);
      if (state !== 'ask' || ms < EARLY_MS) return;
      if (c !== E.TIMEOUT && now - resumedAt < GHOST_MS) return; // a double tap on RESUME
      if (ms > scene.limit) c = E.TIMEOUT;
      if (c === E.TIMEOUT || interrupted) ms = scene.limit;
      moves.push([c, ms]);
      var before = E.multiplier(run.streak);
      var why = rules.deciding(scene.slots, scene.door);
      var spots = rules.analyze(scene.slots, scene.door);
      var result = rules.step(run, scene, c, ms);
      var left = c === scene.slots.length;
      // Jake and The Talker get on like a house on fire, points or not.
      var happy = result.ok || (isJake && result.reason === 'talker');
      var said = isJake && happy && !left ? opener(scene.slots, c, result.ok) : '';
      hud();
      stage.hover(Stage.NONE);
      if (c !== E.TIMEOUT) stage.send(c, happy ? 'relief' : 'shame', said);
      else stage.mood('shame');

      if (result.ok) {
        banner(words.yes(left), true);
        var points = make('p');
        points.append(make('span', 'inverse', '+' + result.points / result.multiplier + (result.multiplier > 1 ? '  x' + result.multiplier : '')));
        if (said && !stage.headroom()) points.append(make('span', 'dim', ' "' + said + '"')); // no room for it up there
        var story = result.healed ? words.healed : words.right(why, spots);
        say(points, story);
        rest = game.rest(story);
        audio.play('right');
        audio.play(left ? 'door' : isJake ? 'chat' : 'flush');
        if (result.healed) audio.play('heal');
        else if (E.multiplier(run.streak) > before) audio.play('streak');
        if (result.healed) ui.dignity.querySelectorAll('svg')[run.dignity - 1].classList.add('won');
        buzz(15);
        enter('right');
      } else {
        stage.blink(result.best);
        banner(c === E.TIMEOUT ? 'TOO LATE' : words.no(result.reason), false);
        var lesson = make('p');
        lesson.append(make('small', '', 'IT WAS '),
          make('span', 'inverse', result.best === scene.slots.length ? 'DOOR' : result.best + 1),
          ' ' + words.ruleFor(result.reason, why, spots));
        say(words.wrong(result.reason), lesson, ['spoken', 'Press 2nd to go on.']);
        notice(run.over ? 'TAP TO FACE IT' : 'TAP TO GO ON', true);
        audio.play(c === E.TIMEOUT ? 'timeout' : 'wrong');
        buzz([60, 40, 60]);
        shake();
        enter('wrong');
      }
    }

    function next() {
      var waited = performance.now() - since;
      if (state === 'card') { if (waited > 250) ask(); }
      else if (state === 'right') { if (waited > 250) proceed(); }
      else if (state === 'wrong') { if (waited > SETTLE_MS) proceed(); }
    }

    function proceed() {
      if (run.over) results(game, run, seed, moves, venue);
      else deal();
    }

    function quit() {
      if (run.score) results(game, run, seed, moves, venue);
      else menu(game.line);
    }

    /*
     * CLEAR pauses the game but not your bladder, or everybody would stop to
     * think. Once it is full, so is the pause. When it is the phone that gets in
     * the way the clock does stop, and all that scene can lose is its speed bonus.
     */
    function pause(byPhone) {
      if (run.over) return;
      if (!paused) {
        var text = Array.prototype.slice.call(ui.say.childNodes);
        var asked = ui.notice.textContent;
        var resume = function () {
          resumedAt = performance.now();
          if (stoppedAt) since += resumedAt - stoppedAt;
          stoppedAt = 0;
          stash();
          paused = null;
          guardBack(true);
          stage.covered = false;
          if (state === 'card') labelKeys(0); else labelScene(scene);
          say.apply(null, text);
          notice(asked, true);
        };
        paused = numbered([
          ['RESUME', resume],
          ['QUIT', quit]
        ], resume, byPhone && HASTE_MS); // that 2 was meant for a urinal
        paused.end = resume;
        guardBack(false);
        stage.covered = true; // the clock may be stopped: no peeking
        labelKeys(2);
        say(paused.box);
        notice('STILL FILLING UP');
      }
      if (stoppedAt || (state === 'ask' && !byPhone)) return;
      stoppedAt = performance.now();
      interrupted = true;
      notice('PAUSED');
    }

    // The page went out of sight, or did not get to draw for `lost` ms.
    function hide(lost) {
      if (!lost || (state === 'ask' && !paused)) {
        since += lost || 0;
        pause(true);
      }
      if (!moves.length) return;
      stash({ v: rules.VERSION, seed: seed, moves: moves, spent: state === 'ask' ? (stoppedAt || performance.now()) - since : 0 });
    }

    go('rush', {
      key: function (k) {
        if (paused) paused.key(k);
        else if (k === 'CLEAR' && !run.over) pause();
        else if (state === 'ask') playKey(k, scene, choose);
        else next();
      },
      pick: function (c, at) {
        if (paused) return;
        if (state !== 'ask') next();
        else if (at > since) choose(c); // not a finger that was there before the question
      },
      tap: function () { if (!paused) next(); },
      hide: hide,
      frame: function (now) {
        if (stoppedAt) return;
        var t = now - since;
        if (state === 'right' && t > rest) proceed();
        if (state !== 'ask') return;
        var f = Math.max(0, t / scene.limit);
        if (f >= 1) {
          if (paused) paused.end();
          fill(1);
          choose(E.TIMEOUT);
          return;
        }
        fill(f);
        if (f > nextTick) { audio.play('tick'); nextTick = f + 0.06; stage.mood('urgent'); }
      }
    });
    if (saved) {
      moves = saved.moves;
      moves.forEach(function (move) {
        draw();
        inVenue++;
        rules.step(run, scene, move[0], move[1]);
      });
      if (run.over || saved.done) { quit(); return; }
    }
    guardBack(true);
    ui.unit.textContent = words.unit;
    hud();
    deal(saved && Number(saved.spent));
    if (saved) pause(true);
  }

  /*
   * Phones throw pages away while you are in another app. So whenever the page
   * goes out of sight, whatever run is at stake is written down: `v` says which
   * game it is, and `done` that only the name is missing. No arguments, and
   * nothing is at stake any more.
   */
  function stash(run) {
    if (run) run.at = Date.now();
    save('run', run ? JSON.stringify(run) : '');
  }

  // Back to where that was. False if there is nothing to go back to.
  function pickUp() {
    var saved = null;
    try { saved = JSON.parse(load('run')); } catch (e) { /* nothing there */ }
    var game = saved && [RUSH, JAKE].find(function (g) { return g.rules.VERSION === saved.v; });
    if (!game || !game.rules.replay(saved.seed, saved.moves)) return false;
    if (Date.now() - saved.at > DAY_MS) saved.done = true; // too long ago to play on, but the points still count
    play(game, saved);
    return true;
  }

  function drawDignity(left, label) {
    ui.dignity.textContent = '';
    ui.dignity.setAttribute('aria-label', left + ' ' + label.toLowerCase() + ' left');
    ui.dignity.append(make('small', '', label));
    for (var i = 0; i < E.MAX_DIGNITY; i++) {
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 7 6');
      svg.setAttribute('shape-rendering', 'crispEdges');
      svg.innerHTML = i < left ?
        '<path d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z"/>' :
        '<path d="M1 0h2v1H1zM4 0h2v1H4zM0 1h1v2H0zM6 1h1v2H6zM3 1h1v1H3zM1 3h1v1H1zM5 3h1v1H5zM2 4h1v1H2zM4 4h1v1H4zM3 5h1v1H3z"/>';
      ui.dignity.append(svg);
    }
  }

  // ------------------------------------------------------------ text screens

  // A full page of text with a numbered menu at the bottom.
  function page(nodes, items, back, wait) {
    var box = make('div', 'page');
    nodes.forEach(function (n) { box.append(n); });
    box.append(make('div', 'spacer'));
    var list = numbered(items, back || menu, wait);
    box.append(list.box);
    ui.panel.textContent = '';
    ui.panel.append(box);
    go('page', { key: list.key });
    ui.aloud.textContent = nodes.map(function (n) {
      return !n.innerText || n.tagName === 'FORM' || n.querySelector('form') ? '' : n.innerText.replace(/\s+/g, ' ');
    }).join('. ');
    labelKeys(list.count, 'Back');
    return list;
  }

  // The best score on this device, or the best of the others if you say which run.
  function myBest(game, seed) {
    var run = board.local(game.id).find(function (r) { return r.seed !== seed; });
    return run ? run.score : 0;
  }

  // What has been sent to the leaderboard, by name: the best score, and when.
  function postedKey(id) { return id ? 'posted-' + id : 'posted'; }

  function posted(id) {
    try { return JSON.parse(load(postedKey(id))) || {}; } catch (e) { return {}; }
  }

  function notePosted(record, score) {
    var all = posted(record.game);
    all[record.name] = { score: score, at: Date.now() };
    save(postedKey(record.game), JSON.stringify(all));
  }

  /*
   * The world board shows everybody's best run, ever and this week. So a run is
   * worth posting if it beats all that went out under that name in seven days.
   */
  function bestPosted(record) {
    var p = posted(record.game)[record.name];
    return p && Date.now() - p.at < WEEK_MS ? p.score : 0;
  }

  function results(game, run, seed, moves, venue) {
    guardBack(false);
    var words = game.words;
    var isJake = game === JAKE;
    var title = words.title(run.score);
    var best = myBest(game, seed);
    var guys = fmt(run.guys) + (run.guys === 1 ? ' guy' : ' guys');
    var record = {
      game: game.id, name: board.name(), seed: seed, moves: moves, score: run.score,
      scenes: run.scenes, bestStreak: run.bestStreak, level: run.level
    };
    // The box is there after a poor run too: phones get passed around.
    var form = run.score ? nameForm(record, isJake && 'YOUR NAME?') : null;
    // Jake would like to know who that was, or else he has something to say.
    var who = isJake && withJake(run.over && !run.won, [form ? form.node : make('p', '', words.quip())]);

    function isBest() { return form && !form.sent && (!board.online || run.score > bestPosted(record)); }

    function keep() {
      if (!form) return;
      if (!form.sent) form.take();
      board.addLocal(record);
    }

    // Walking off without pressing POST still posts a best, once there is a name.
    function leaveTo(next) {
      return function () {
        keep();
        if (board.online && isBest() && record.name) post(record);
        next();
      };
    }

    var toMenu = leaveTo(function () { menu(game.line); });
    var list = page([
      make('p', isJake ? 'center extra' : '', run.won ? words.won : run.over && words.over ||
        words.lives + ': ' + (run.dignity || 'NONE') + ' LEFT'),
      make('p', 'big center', fmt(run.score)),
      make('p', 'center', title),
      make('p', 'small center dim', isJake ?
        guys.toUpperCase() + ' BOTHERED  ' + (run.score > best ? 'NEW BEST' : best ? 'BEST ' + fmt(best) : '') :
        run.scenes + (run.scenes === 1 ? ' SCENE' : ' SCENES') + '  STREAK ' + run.bestStreak + '  ' + venue.name),
      who ? make('div', 'spacer') : '',
      who ? who.node : form ? form.node : ''
    ], [
      ['PLAY AGAIN', leaveTo(function () { play(game); })],
      ['HIGH SCORES', leaveTo(function () { scores(game); })],
      ['SHARE', function () {
        share((isJake ? 'Jake stood right next to ' + guys + ' in The Urinal Game. Nobody had asked. ' + fmt(run.score) + ' points.' :
          'I scored ' + fmt(run.score) + ' in The Urinal Game.') + ' Rank: ' + title + '.', list, 2, isJake && JAKE_PAGE);
      }],
      ['MENU', toMenu]
    ], toMenu, HASTE_MS);

    if (who) screen.frame = who.draw;
    if (form) {
      // The box does not take a tap that was meant for the last screen either.
      form.node.style.pointerEvents = 'none';
      setTimeout(function () { form.node.style.pointerEvents = ''; }, HASTE_MS);
      // 2nd deals with the name first, then with the menu.
      form.turned = function () { list.mark(isBest() ? -1 : 0); list.hold(GHOST_MS); };
      form.turned();
      screen.key = function (k) {
        if (k !== 'ENTER' || form.sent || list.marked()) list.key(k);
        else if (list.settled()) form.send();
      };
      // At a computer people just start typing. The letter lands in the box.
      screen.type = function () {
        if (form.sent) return false;
        if (list.settled()) { form.field.focus(); form.field.select(); }
        return true;
      };
    }
    screen.hide = function () {
      keep();
      if (board.online && isBest()) stash({ v: game.rules.VERSION, seed: seed, moves: moves, spent: 0, done: true });
    };
    screen.hide(); // batteries die without saying so
    audio.play('over');
  }

  var refused = false; // the last name that was sent

  function post(record) {
    if (record.score > bestPosted(record)) notePosted(record, record.score);
    return board.submit(record).then(function (r) {
      if (r.state === 'queued') return r;
      if (r.state === 'rejected') notePosted(record, 0);
      refused = r.error === 'name';
      if (refused && board.name() === record.name) board.setName('');
      return r;
    });
  }

  function nameForm(record, prompt) {
    var node = make('form', 'name-form');
    var input = make('input');
    var button = make('button', '', board.online ? 'POST' : 'SAVE');
    var note = make('p', 'center');
    var form = { node: node, field: input, sent: false, take: take, send: send, turned: null }; // sent, or back again
    input.value = board.name();
    input.placeholder = refused ? 'NEW NAME' : prompt || 'NAME';
    input.maxLength = 10;
    input.setAttribute('aria-label', 'Your name for the high scores');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'characters');
    input.setAttribute('enterkeyhint', 'done');
    input.spellcheck = false;
    note.setAttribute('role', 'status');
    node.append(input, button);
    node.addEventListener('submit', function (e) { e.preventDefault(); send(); });

    // Whatever is in the box is your name from here on.
    function take() {
      record.name = board.cleanName(input.value);
      if (record.name) board.setName(record.name);
    }

    function send() {
      take();
      if (!record.name) {
        if (input.value) input.placeholder = 'A-Z OR 0-9'; // nothing in there that the screen can show
        input.value = '';
        input.focus();
        return;
      }
      input.blur();
      board.addLocal(record);
      form.sent = true;
      stash();
      audio.play('key');
      note.classList.remove('small');
      node.replaceWith(note);
      form.turned();
      if (!board.online) { note.textContent = 'SAVED ON THIS DEVICE'; return; }
      note.textContent = 'POSTING...';
      post(record).then(function (r) {
        if (r.state === 'ok') {
          note.textContent = 'YOU ARE #' + fmt(r.rank) + ' OF\u00A0' + fmt(r.players);
          if (note.offsetParent) audio.play('heal'); // still to be seen, so not into the next game
        } else if (r.state === 'queued') {
          note.textContent = r.behind ? 'BOARD OUT OF DATE. WILL POST LATER.' : 'NO SIGNAL. WILL POST LATER.';
        } else if (r.error === 'name') {
          note.textContent = 'PICK ANOTHER NAME';
          if (prompt) note.classList.add('small'); // next to Jake there is less room, and the box is coming back
          input.value = '';
          input.placeholder = 'NEW NAME';
          form.sent = false;
          note.after(node);
          form.turned();
          if (note.offsetParent) screen.hide(); // it is waiting for a name again
        } else {
          note.textContent = 'NOT POSTED. RELOAD THE PAGE.';
        }
      });
    }
    return form;
  }

  // Where there is nothing to share with, the text is copied and item `i` of the
  // menu says so. `page` is the part of the game that the link opens.
  function share(text, list, i, page) {
    var url = document.querySelector('link[rel=canonical]').href + (page || '');

    // Eight letters at most, or MENU moves over on a narrow glass.
    function done(ok) { list.rename(i, ok ? 'COPIED' : 'NO LUCK'); }

    // In-app browsers often have the new way to copy and then refuse it.
    function copyTheOldWay() {
      var box = make('textarea', 'ruler', text + ' ' + url);
      box.readOnly = true;
      document.body.append(box);
      box.select();
      box.setSelectionRange(0, box.value.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { /* then not */ }
      box.remove();
      done(ok);
    }

    function copy() {
      if (!navigator.clipboard) { copyTheOldWay(); return; }
      navigator.clipboard.writeText(text + ' ' + url).then(function () { done(true); }, copyTheOldWay);
    }

    if (!navigator.share) { copy(); return; }
    navigator.share({ title: 'The Urinal Game', text: text, url: url }).catch(function (e) {
      if (e.name !== 'AbortError') copy(); // that one is the player changing their mind
    });
  }

  /*
   * Two rows of tabs: which game, and which of its lists. The arrows go through
   * all the lists of one game and on to those of the other, except for somebody
   * who has tabbed to the upper row: there they go from game to game.
   */
  function scores(game) {
    var games = [[RUSH, 'RUSH HOUR'], [JAKE, 'JAKE MODE']];
    var lists = board.online ? [['all', 'WORLD'], ['week', 'WEEK'], ['local', 'MINE']] : [['local', 'THIS DEVICE']];
    var at = 0;
    var answer = ''; // what has become of asking for the boards: nothing yet, 'ok' or 'failed'
    var put = 0; // how far down the list was put; anywhere else is where the player scrolled to
    var box = make('div', 'page');
    var list = make('ol', 'scores');

    function tabs(items, label, select) {
      var bar = make('div', 'tabs');
      bar.setAttribute('role', 'tablist');
      bar.setAttribute('aria-label', label);
      var buttons = items.map(function (item, i) {
        var b = make('button', '', item[1]);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.addEventListener('click', function () { audio.play('key'); select(i); });
        bar.append(b);
        return b;
      });
      box.append(bar);
      return function (chosen) {
        buttons.forEach(function (b, i) { b.setAttribute('aria-selected', String(i === chosen)); });
        if (bar.contains(document.activeElement)) buttons[chosen].focus();
      };
    }

    function gameAt() { return Math.floor(at / lists.length); }

    function listAt() { return at % lists.length; }

    var showGame = tabs(games, 'Game', function (i) { pick(i * lists.length + listAt()); });
    var showList = tabs(lists, 'Scores', function (i) { pick(gameAt() * lists.length + i); });

    function rows() {
      var id = games[gameAt()][0].id;
      var which = lists[listAt()][0];
      if (which === 'local') return board.local(id).map(function (r, i) {
        return { rank: i + 1, name: r.name || 'ANON', score: r.score };
      });
      var data = board.cached(id);
      return data ? data[which] : null;
    }

    function pick(i) {
      var all = games.length * lists.length;
      at = (i + all) % all;
      showGame(gameAt());
      showList(listAt());
      list.scrollTop = put = 0;
      draw();
    }

    function draw() {
      var all = rows();
      var top = list.scrollTop;
      list.textContent = '';
      if (!all || !all.length) {
        list.append(make('li', 'note', all ? 'NOBODY YET. GO ON THEN.' : !answer ? 'LOADING...' :
          board.badUrl ? 'CHECK CONFIG.JS' : answer === 'ok' ? 'BOARD OUT OF DATE.' : 'NO SIGNAL IN HERE.'));
        return;
      }
      all.forEach(function (r) {
        var li = make('li', r.me ? 'me' : '');
        li.append(make('span', 'rank', r.rank), make('span', 'who', r.name), make('span', '', fmt(r.score)));
        list.append(li);
      });
      var row = list.firstChild.getBoundingClientRect().height;
      if (Math.abs(top - put) > row / 2) { list.scrollTop = top; return; }
      // Are you too far down to be seen? Then start in the middle, but not of a row.
      var me = list.querySelector('.me');
      var above = me ? me.offsetTop - list.firstChild.offsetTop : 0;
      list.scrollTop = above + row > list.clientHeight ? Math.round((above - list.clientHeight / 2) / row) * row : 0;
      put = list.scrollTop;
    }

    var foot = numbered([['PLAY', function () { if (gameAt()) startJake(); else startRush(); }], ['MENU', menu]], menu);
    box.append(list, foot.box);
    ui.panel.textContent = '';
    ui.panel.append(box);
    var self = {
      key: function (k) {
        var step = box.firstChild.contains(document.activeElement) ? lists.length : 1;
        if (k === 'LEFT') pick(at - step);
        else if (k === 'RIGHT') pick(at + step);
        else foot.key(k);
      }
    };
    go('page', self);
    labelKeys(foot.count, 'Back');
    pick(game === JAKE ? lists.length : 0);
    if (board.online) {
      board.fetch().then(function () { answer = 'ok'; }, function () { answer = 'failed'; }).then(function () {
        if (screen === self) draw();
      });
    }
  }

  // ------------------------------------------------------------------- jake

  // Jake himself with something next to him.
  function withJake(sad, nodes) {
    var row = make('div', 'jake');
    var canvas = make('canvas');
    var text = make('div');
    var lcd = new UG.Lcd(canvas);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', sad ? 'Jake, let down' : 'Jake: great hair, full beard, blue pullover, huge grin');
    lcd.resize(UG.jake.portrait[0].length, UG.jake.portrait.length);
    nodes.forEach(function (n) { text.append(n); });
    row.append(canvas, text);
    return {
      node: row,
      draw: function (now, dt) {
        lcd.clear();
        UG.art.drawPortrait(lcd, sad, calm ? 0 : now);
        lcd.present(dt);
      }
    };
  }

  // Everything there is to know about him, on one page. A shared run links to it.
  var JAKE_PAGE = '#jake';

  function meetJake() {
    var best = myBest(JAKE);
    var head = make('p', 'head');
    var who = withJake(false, [make('p', '', lines.jake.quip())]);
    head.append(make('span', '', 'JAKE MODE'), make('small', '', best ? 'BEST ' + fmt(best) : ''));
    page([head, who.node, make('p', '', 'Make everybody squirm:'), ruleList(lines.jake.short, '-')],
      [['PLAY', jake], ['MENU', back]], back);
    screen.frame = who.draw;

    function back() { menu(JAKE.line); }
  }

  // Whoever has not met him yet does so first.
  function startJake() {
    if (myBest(JAKE)) jake(); else meetJake();
  }

  // What he says to whoever he ends up next to.
  function opener(slots, at, right) {
    var near = [slots[at - 1], slots[at + 1]];
    return lines.jake.says(!right ? 'pal' : near.indexOf(E.TALKER) >= 0 ? 'talker' : near.indexOf(E.BIG) >= 0 ? 'big' : 'any');
  }

  // ------------------------------------------------------------------ rules

  var RULE_CARDS = [
    { rule: 'room', slots: [1, 0, 0, 0, 0, 0], text: 'Get as far as you can from the nearest guy.' },
    { rule: 'tie', slots: [0, 0, 1, 1, 0, 0], text: '1 and 6 have the same gap. 1 is away from the door.' },
    { rule: 'boxed', slots: [1, 0, 1, 0, 1, 0], text: 'The door counts as free. The wall does not.' },
    { rule: 'leave', slots: [0, 1, 0, 1, 0, 1], text: 'All three are boxed in. Use the door.' },
    { rule: 'big', slots: [0, 2, 0, 0, 1, 1], text: 'A regular neighbor beats The Big Guy.' },
    { rule: 'talker', slots: [4, 0, 0, 0, 0, 1], text: 'He talks. 4 is the closest you should ever get.' },
    { rule: '', title: 'OUT OF ORDER', slots: [0, 3, 1, 0, 0, 1], text: 'You cannot use it, but nobody is on it. It is a gap.' },
    { jake: true, title: 'JAKE MODE', slots: [0, 1, 0, 0, 1, 0], text: 'Forget all of that. Jake plays it backwards.' },
    { jake: true, rule: 'beside', slots: [1, 0, 0, 0, 0, 0] },
    { jake: true, rule: 'between', slots: [0, 1, 0, 1, 0, 0] },
    { jake: true, rule: 'tie', slots: [0, 0, 1, 0, 0, 0] },
    { jake: true, rule: 'leave', slots: [0, 0, 0, 0, 0, 0] },
    { jake: true, rule: 'big', slots: [2, 0, 0, 1, 0, 1] },
    { jake: true, rule: 'talker', slots: [0, 0, 4, 0, 1, 0] }
  ];
  var JAKE_CARD = RULE_CARDS.findIndex(function (c) { return c.jake; });

  function rules() {
    var at = 0;
    var openedAt = performance.now();
    save('rules', '1');

    function draw() {
      var c = RULE_CARDS[at];
      var best = (c.jake ? J : E).analyze(c.slots, 'R').best;
      stage.show({ slots: c.slots, looks: [12, 47, 5, 31, 8, 22], door: 'R' }, 'classic',
        c.jake ? { jake: true, at: c.rule ? best : undefined } : { empty: true });
      placeKeys();
      if (!c.jake || c.rule === 'leave') stage.blink(best); // otherwise he is standing there
      say(['spoken', describe({ slots: c.slots, door: 'R' })],
        ['inverse', !c.rule ? c.title : c.jake ? 'JAKE ' + (at - JAKE_CARD) + ': ' + lines.jake.rules[c.rule] :
          'RULE ' + (at + 1) + ': ' + lines.rules[c.rule]],
        c.text || lines.jake.cards[c.rule],
        ['dim', (at + 1) + '/' + RULE_CARDS.length + (at + 1 < RULE_CARDS.length ? '  TAP FOR NEXT' : '  TAP TO CLOSE')]);
    }

    function turn(by) {
      if (performance.now() - openedAt < GHOST_MS) return;
      at += by;
      if (at < 0 || at >= RULE_CARDS.length) { menu(4); return; }
      audio.play('move');
      draw();
    }

    go('rules', {
      key: function (k) {
        if (k === 'CLEAR' || k === 'DOOR') menu(4);
        else turn(k === 'LEFT' ? -1 : 1);
      },
      pick: function () { turn(1); },
      tap: function () { turn(1); }
    });
    labelKeys(0, 'Back');
    draw();
  }

  // ------------------------------------------------------------------ input

  function press(k) {
    if (screen.key) screen.key(k);
  }

  /*
   * In play the plastic keys act on the way down, like real ones. In menus they
   * wait for the click, because phones only share, open the keyboard and so on
   * for a finished tap.
   */
  function bindKeys() {
    function use(key) {
      audio.play('key');
      press(key.dataset.key);
    }
    ui.keys.addEventListener('pointerdown', function (e) {
      var key = e.target.closest('[data-key]');
      if (!key || e.button) return;
      key.classList.add('down');
      audio.unlock();
      key.used = Boolean(screen.pick); // then the click that follows has nothing left to do
      if (key.used) use(key);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (type) {
      ui.keys.addEventListener(type, function () {
        ui.keys.querySelectorAll('.down').forEach(function (k) { k.classList.remove('down'); });
      }, true);
    });
    // Clicking leaves the focus where it is, or the next Enter would click there again.
    ui.keys.addEventListener('mousedown', function (e) { e.preventDefault(); });
    ui.panel.addEventListener('mousedown', function (e) {
      if (e.target.closest('button') && document.activeElement.tagName !== 'INPUT') e.preventDefault();
    });
    ui.keys.addEventListener('click', function (e) {
      var key = e.target.closest('[data-key]');
      if (!key) return;
      if (!key.used || !e.detail) use(key); // no detail: not a finger or a mouse, but a keyboard or a screen reader
      key.used = false;
    });

    var MAP = { ArrowLeft: 'LEFT', ArrowUp: 'LEFT', ArrowRight: 'RIGHT', ArrowDown: 'RIGHT',
      Enter: 'ENTER', ' ': 'ENTER', Escape: 'CLEAR', Backspace: 'CLEAR', d: 'DOOR', D: 'DOOR', 0: 'DOOR' };
    window.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var typing = e.target.tagName === 'INPUT';
      if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
      if (/^([a-z]|Backspace)$/i.test(e.key) && screen.type && screen.type()) return;
      // A French keyboard only gives digits with Shift. The keys are the same ones.
      var digit = /^[0-7]$/.test(e.key) ? e.key : /^Digit[0-7]$/.test(e.code) ? e.code.slice(5) : '';
      var k = MAP[e.key] || MAP[digit] || digit;
      if (!k) return;
      if (k === 'ENTER' && e.target.closest && e.target.closest('button')) { // the browser clicks it
        if (e.repeat) e.preventDefault();
        return;
      }
      e.preventDefault();
      if ((k === 'LEFT' || k === 'RIGHT') && ui.keys.contains(e.target)) e.target.blur(); // Enter goes with the cursor now
      if (e.repeat && k !== 'LEFT' && k !== 'RIGHT') return;
      audio.unlock();
      press(k);
    });
  }

  /*
   * On the glass a finger lands, slides to adjust, and chooses on release.
   * Sliding off the scene cancels.
   *
   * More than one can be down: the hand holding the phone rests on the glass
   * too. The first finger is the one that counts for as long as it is busy.
   * After that it is taken to be holding on, and the next one gets its turn.
   */
  function bindStage() {
    var fingers = []; // that may still choose something, in the order they landed

    function find(e) {
      return fingers.find(function (f) { return f.id === e.pointerId; });
    }

    function inCharge(finger) {
      var now = performance.now();
      return fingers.slice(0, fingers.indexOf(finger)).every(function (f) { return now - f.at > RESTING_MS; });
    }

    function drop(finger) {
      fingers = fingers.filter(function (f) { return f !== finger; });
    }

    function track(e, finger) {
      if (!screen.pick || (finger && !inCharge(finger))) return;
      var changed = stage.hover(stage.choiceAt(e.clientX, e.clientY));
      if (!finger) return;
      if (Math.abs(e.clientX - finger.x) > ROLL_PX) {
        finger.x = e.clientX;
        finger.at = performance.now();
      }
      if (changed) audio.play('move');
    }

    ui.stage.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      drop(find(e));
      var finger = { id: e.pointerId, x: e.clientX, at: performance.now() }; // where and when it last moved
      fingers.push(finger);
      ui.stage.setPointerCapture(e.pointerId);
      track(e, finger);
    });
    ui.stage.addEventListener('pointermove', function (e) {
      var finger = find(e);
      if (finger || e.pointerType === 'mouse') track(e, finger);
    });
    ui.stage.addEventListener('pointerup', function (e) {
      var finger = find(e);
      if (!finger) return;
      var counts = inCharge(finger);
      drop(finger);
      if (!counts) return;
      fingers = []; // whatever else is on the glass has missed its turn
      var choice = stage.choiceAt(e.clientX, e.clientY);
      if (e.pointerType !== 'mouse') stage.hover(Stage.NONE);
      if (screen.pick && choice !== Stage.NONE) screen.pick(choice, finger.at);
    });
    ui.stage.addEventListener('pointercancel', function (e) {
      drop(find(e));
      if (!fingers.length) stage.hover(Stage.NONE);
    });
    ui.stage.addEventListener('pointerleave', function () { if (!fingers.length) stage.hover(Stage.NONE); });
    ui.lcd.addEventListener('click', function (e) {
      if (screen.tap && !e.target.closest('button, .stage, .panel')) screen.tap();
    });
  }

  // ------------------------------------------------------------------- boot

  /*
   * Everything a phone does on its own that a calculator would not: zoom on a
   * double tap, bounce the page about, and squash it to make room for the
   * keyboard.
   */
  function bindPhone(relayout) {
    // In play a touch is a key press or a finger on the glass, never a gesture.
    // A touch without a pointer is a screen reader's, and that one needs its click.
    var pointers = 0;
    window.addEventListener('pointerdown', function () { pointers++; }, true);
    ['pointerup', 'pointercancel'].forEach(function (type) {
      window.addEventListener(type, function () { pointers = Math.max(0, pointers - 1); }, true);
    });
    [ui.stage, ui.keys].forEach(function (el) {
      el.addEventListener('touchstart', function (e) {
        if (screen.pick && pointers && e.cancelable) e.preventDefault();
      }, { passive: false });
    });
    document.addEventListener('touchmove', function (e) {
      if (!e.cancelable || e.touches.length > 1) return; // pinching is fine
      if (window.visualViewport && window.visualViewport.scale > 1.01) return; // and so is looking around after
      var list = e.target.closest('.scores');
      if (e.target.tagName === 'INPUT' || (list && list.scrollHeight > list.clientHeight)) return;
      e.preventDefault();
    }, { passive: false });

    // Hold everything still while a name is typed.
    var calc = $('calc');
    var typing = 0; // the width of the window when the keyboard came up

    function release() {
      typing = 0;
      calc.classList.remove('typing');
      calc.removeAttribute('style');
      document.body.scrollTop = 0; // phones slide the page up to show the field
      window.scrollTo(0, 0);
      relayout();
    }

    document.addEventListener('focusin', function (e) {
      if (hasKeyboard || e.target.tagName !== 'INPUT') return;
      typing = window.innerWidth;
      if (ui.digits.offsetHeight) calc.classList.add('typing'); // keys that are not there stay away
      calc.style.setProperty('--digit-h', ui.digits.offsetHeight + 'px');
      calc.style.setProperty('--fn-h', ui.keys.querySelector('.fn button').offsetHeight + 'px');
      calc.style.height = calc.offsetHeight + 'px';
    });
    document.addEventListener('focusout', function () { if (typing) release(); });
    window.addEventListener('resize', function () {
      if (!typing) relayout();
      else if (window.innerWidth !== typing) release(); // turned on its side
    });
  }

  function boot() {
    audio.muted = Boolean(load('muted'));
    document.body.append(ruler);
    buildKeys();
    bindKeys();
    bindStage();
    // iOS only counts some of these as permission to make noise.
    ['pointerup', 'touchend', 'click', 'keydown'].forEach(function (type) {
      window.addEventListener(type, audio.unlock, { passive: true });
    });

    function leave() {
      if (screen.hide) screen.hide();
      audio.sleep();
    }

    var pending = 0;
    function relayout() {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(layout);
    }
    bindPhone(relayout);
    if (window.ResizeObserver) new window.ResizeObserver(relayout).observe(ui.bezel); // not every change comes with an event
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) leave();
    });
    window.addEventListener('pagehide', leave);

    var last = performance.now();
    function wakeUp(now) {
      var lost = now - last;
      if (lost <= STALL_MS) return;
      last = now;
      if (screen.hide) screen.hide(lost);
    }
    // After a stall a tap can get in before the next picture does.
    ['pointerdown', 'pointerup', 'keydown', 'click'].forEach(function (type) {
      window.addEventListener(type, function () { wakeUp(performance.now()); }, true);
    });
    requestAnimationFrame(function loop(now) {
      requestAnimationFrame(loop);
      var dt = now - last;
      if (dt < 10) return; // 120 Hz screens do not need 120 redraws
      wakeUp(now);
      last = now;
      if (screen.frame) screen.frame(now, dt);
      if (ui.stage.clientHeight) stage.draw(now, dt);
    });

    if (!pickUp()) {
      if (location.hash === JAKE_PAGE) meetJake(); else menu();
    }
    window.addEventListener('hashchange', function () { // that link in a tab where the game is open already
      if (location.hash === JAKE_PAGE && ui.lcd.dataset.view === 'menu') meetJake();
    });
    board.flush();
    window.addEventListener('online', function () { board.flush(); });
    if (/^https?:$/.test(location.protocol)) {
      try { navigator.serviceWorker.register('sw.js').catch(function () {}); } catch (e) { /* not on offer here */ }
    }
  }

  boot();
})(window.UG);
