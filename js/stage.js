/*
 * The picture on the LCD: one row of urinals, whoever is using them, and you.
 * Knows how to draw and animate a scene, and which column a finger is over.
 * Knows nothing about rules or scores.
 */
(function (UG) {
  'use strict';

  var E = window.UrinalEngine;
  var NONE = -2; // no column; -1 is taken (E.TIMEOUT)
  var TITLE_TOP = 3;
  var HEADROOM = 62; // from the floor to the top of a tall hat
  var EMPTY_ROOM = { slots: [0, 0, 0, 0, 0, 0], looks: [0, 0, 0, 0, 0, 0], door: 'R' };

  function Stage(canvas, calm) {
    this.canvas = canvas;
    this.lcd = new UG.Lcd(canvas);
    this.calm = calm;        // true when the player asked for reduced motion
    this.scene = EMPTY_ROOM;
    this.venue = 'classic';
    this.hovered = NONE;
    this.blinking = NONE;
    this.title = false;
    this.covered = false;
    this.player = null;
    this.door = 0;
  }

  Stage.NONE = NONE;
  Stage.EMPTY_ROOM = EMPTY_ROOM;

  Stage.prototype.fit = function (cssW, cssH, scale, step) {
    this.lcd.fit(cssW, cssH, scale, step);
    this.relayout();
  };

  Stage.prototype.relayout = function () {
    var s = this.scene;
    var w = this.lcd.w;
    var h = this.lcd.h;
    this.L = UG.art.layout(w, h, s.slots.length, s.door);
    if (this.title) {
      // Nobody walks here, so the floor can run off the bottom. On a short
      // screen so can their legs: heads have to stay clear of the lettering.
      var type = UG.art.titleHeight(w - 8);
      var feet = Math.max(h - 3, TITLE_TOP + type + HEADROOM);
      for (var tall = h; this.L.feetY < feet; tall++) this.L = UG.art.layout(w, tall, s.slots.length, s.door);
      this.L.title = true;
      this.titleY = Math.max(TITLE_TOP, Math.round((feet - HEADROOM - type) / 2));
    }
    if (this.player && !this.player.path) this.player.x = this.columnFor(this.player.at).cx;
  };

  Stage.prototype.columnFor = function (choice) {
    return choice === this.scene.slots.length ? this.L.doorCol : this.L.cols[choice];
  };

  /*
   * Put a new scene up with the player standing at the door. Options: `jake` if
   * the player is Jake, `at` to have him stand somewhere already, `empty` for no
   * player at all, `title` for the title screen.
   */
  Stage.prototype.show = function (scene, venue, opts) {
    this.scene = scene;
    this.venue = venue;
    this.hovered = NONE;
    this.blinking = NONE;
    this.title = Boolean(opts && opts.title);
    this.covered = false;
    this.door = 0;
    this.jake = Boolean(opts && opts.jake);
    this.player = opts && opts.empty ? null :
      { at: scene.slots.length, x: 0, step: 0, mood: 'calm', words: '', since: 0, dir: scene.door === 'R' ? -1 : 1, path: null, gone: false };
    if (this.player && opts && opts.at !== undefined) {
      this.player.at = opts.at;
      this.arrive(opts.at < scene.slots.length, 'relief');
    }
    this.relayout();
  };

  Stage.prototype.arrive = function (stepUp, mood) {
    this.player.step = stepUp ? 1 : 0;
    this.player.mood = mood;
    this.player.since = performance.now();
  };

  // Does a speech bubble fit between his head and the banner?
  Stage.prototype.headroom = function () { return this.L.feetY > 102; };

  // Who is next to a spot: 1 somebody on the right, -1 on the left, 2 on both sides.
  Stage.prototype.company = function (at) {
    var left = E.isPerson(this.scene.slots[at - 1]);
    var right = E.isPerson(this.scene.slots[at + 1]);
    return left && right ? 2 : right ? 1 : left ? -1 : 0;
  };

  Stage.prototype.mood = function (mood) {
    if (this.player) this.player.mood = mood;
  };

  Stage.prototype.hover = function (choice) {
    var changed = choice !== this.hovered;
    this.hovered = choice;
    return changed;
  };

  Stage.prototype.blink = function (choice) {
    this.blinking = choice;
    this.blinkFrom = performance.now();
  };

  /*
   * Walk the player to a column. He steps up to a free urinal, stops short of
   * an occupied one, and leaves through the door if that was the choice. `words`
   * is what Jake says when he gets there.
   */
  Stage.prototype.send = function (choice, mood, words) {
    var p = this.player;
    if (!p) return;
    var leaving = choice === this.scene.slots.length;
    var from = p.x;
    var to = this.columnFor(choice).cx;
    p.path = {
      from: from,
      to: to,
      start: performance.now(),
      time: this.calm ? 1 : Math.min(420, 120 + Math.abs(to - from) * 2.4),
      stepUp: !leaving && this.scene.slots[choice] === E.OPEN,
      leaving: leaving,
      mood: mood
    };
    p.at = choice;
    p.words = words || '';
    if (to !== from) p.dir = to < from ? -1 : 1;
  };

  Stage.prototype.movePlayer = function (now) {
    var p = this.player;
    var path = p.path;
    if (!path) return;
    var f = Math.min(1, (now - path.start) / path.time);
    p.x = Math.round(path.from + (path.to - path.from) * f);
    if (path.leaving) this.door = Math.min(1, (now - path.start) / 160);
    if (f < 1) return;
    this.arrive(path.stepUp, path.mood);
    p.gone = path.leaving;
    p.path = null;
  };

  Stage.prototype.draw = function (now, dt) {
    var lcd = this.lcd;
    var L = this.L;
    var art = UG.art;
    var slots = this.scene.slots;
    var looks = this.scene.looks;
    var p = this.player;
    var t = this.calm ? 0 : now;
    var i;
    if (!L) return;

    lcd.clear();
    if (this.covered) { lcd.present(dt); return; }

    art.drawRoom(lcd, L, this.venue);
    art.drawDoor(lcd, L, this.door);
    for (i = 0; i < slots.length; i++) art.drawUrinal(lcd, L, i, slots[i] === E.BROKEN ? E.BROKEN : E.OPEN);
    if (p) this.movePlayer(now);
    // The Big Guy overlaps his neighbours, so he goes after them. Whoever has Jake
    // next to him makes a scene, and that goes on top.
    var jake = this.jake && p && p.step && p.mood === 'relief' ? p.at : NONE;
    var since = this.calm || !p ? 0 : Math.max(1, now - p.since); // 0 is the still picture
    for (var layer = 0; layer < 4; layer++) {
      for (i = 0; i < slots.length; i++) {
        var side = i === jake - 1 ? 1 : i === jake + 1 ? -1 : 0;
        if (!E.isPerson(slots[i]) || (slots[i] === E.BIG ? 1 : 0) + (side ? 2 : 0) !== layer) continue;
        art.drawGuy(lcd, L, i, slots[i], looks[i], t, side, since);
      }
    }

    if (p && !p.gone) {
      art.drawPlayer(lcd, p.x, p.step ? L.feetY : L.walkY, {
        t: t, walking: Boolean(p.path), dir: p.dir, mood: p.mood, step: p.step,
        jake: this.jake, side: this.company(p.at), since: since, words: this.headroom() ? p.words : ''
      });
    }

    var lit = this.hovered;
    if (this.blinking !== NONE) {
      lit = this.calm || Math.floor((now - this.blinkFrom) / 220) % 2 === 0 ? this.blinking : NONE;
    }
    if (lit >= 0 && lit <= slots.length) {
      var col = this.columnFor(lit);
      lcd.invert(col.x, 0, col.w, L.h);
    }
    if (this.title) {
      art.drawTitle(lcd, Math.floor(L.w / 2), this.titleY, L.w - 8);
      if (L.floorY >= lcd.h) lcd.rect(0, lcd.h - 1, lcd.w, 1, UG.Lcd.INK); // no floor: end on a line
    }
    lcd.present(dt);
  };

  // Which choice is under a point on the page? A bit of slack all around.
  Stage.prototype.choiceAt = function (x, y) {
    var r = this.canvas.getBoundingClientRect();
    if (x < r.left - 24 || x > r.right + 24 || y < r.top - 24 || y > r.bottom + 24) return NONE;
    var px = (x - r.left) / this.lcd.pixel;
    var L = this.L;
    var n = this.scene.slots.length;
    for (var i = 0; i <= n; i++) {
      var col = this.columnFor(i);
      var left = col.x <= 4 ? -99 : col.x;                  // the outer columns
      var right = col.x + col.w >= L.w - 4 ? 9999 : col.x + col.w; // own the margins
      if (px >= left && px < right) return i;
    }
    return NONE;
  };

  // Where each column sits, in CSS pixels, so the keys can line up under them.
  Stage.prototype.columns = function () {
    var out = [];
    for (var i = 0; i <= this.scene.slots.length; i++) {
      var col = this.columnFor(i);
      out.push({ left: col.x * this.lcd.pixel, width: col.w * this.lcd.pixel });
    }
    return out;
  };

  UG.Stage = Stage;
})(window.UG = window.UG || {});
