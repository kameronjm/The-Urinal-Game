/*
 * A graphing-calculator screen on a canvas.
 *
 * Everything is drawn into a small buffer of LCD pixels: four shades plus two
 * accents, the yellow of the 2nd key and the blue of Jake's pullover. present()
 * turns that into colour and smears changes across a few frames, the way a slow
 * LCD does.
 */
(function (UG) {
  'use strict';

  // Shades a sprite or shape can use.
  var BLANK = 0;
  var LIGHT = 1;
  var DARK = 2;
  var INK = 3;
  var YELLOW = 4;
  var BLUE = 5;

  var DENSITY = [0, 0.27, 0.62, 1, 0, 0]; // how dark each shade reads
  var PAPER_RGB = [193, 205, 165];
  var INK_RGB = [27, 34, 24];
  var YELLOW_RGB = [246, 196, 0];
  var BLUE_RGB = [52, 92, 158];
  // Pixels turn on quickly and let go slowly, so whatever moves stays solid and
  // drags a ghost behind it.
  var RISE_MS = 9;
  var FALL_MS = 42;

  // 3x5 capitals and digits for numbers and signs inside the scene.
  var FONT = {
    A: '25755', B: '65656', C: '34443', D: '65556', E: '74647', F: '74644', G: '34553', H: '55755',
    I: '72227', J: '11152', K: '55655', L: '44447', M: '57755', N: '65555', O: '25552', P: '65644',
    Q: '25563', R: '65655', S: '34216', T: '72222', U: '55557', V: '55552', W: '55775', X: '55255',
    Y: '55222', Z: '71247',
    0: '75557', 1: '26227', 2: '71747', 3: '71717', 4: '55711', 5: '74717', 6: '74757', 7: '71122',
    8: '75757', 9: '75717',
    '!': '22202', '?': '71202', '.': '00002', '-': '00700', ':': '02020', '+': '02720', '/': '11244',
    '\'': '22000', ' ': '00000'
  };

  function Lcd(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 0;
    this.h = 0;
    this.pixel = 1; // CSS pixels per LCD pixel
  }

  /*
   * LCD pixels are always a whole number of device pixels, so they stay square
   * and sharp on every screen. scaleFor() picks the biggest that still leaves
   * minW x minH of them in a CSS box. fit() then fills a box with that size,
   * with both sides a multiple of `step` LCD pixels (see layout() in main.js).
   */
  Lcd.scaleFor = function (cssW, cssH, minW, minH) {
    var dpr = window.devicePixelRatio || 1;
    return Math.max(1, Math.floor(Math.min(cssW * dpr / minW, cssH * dpr / minH) + 0.01));
  };

  Lcd.prototype.fit = function (cssW, cssH, scale, step) {
    var dpr = window.devicePixelRatio || 1;
    var w = Math.max(1, Math.floor(cssW * dpr / scale / step + 0.01)) * step;
    var h = Math.max(1, Math.floor(cssH * dpr / scale / step + 0.01)) * step;
    this.pixel = scale / dpr;
    if (w !== this.w || h !== this.h) this.resize(w, h);
    this.canvas.style.width = (w * this.pixel) + 'px';
    this.canvas.style.height = (h * this.pixel) + 'px';
  };

  Lcd.prototype.resize = function (w, h) {
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.buf = new Uint8Array(w * h);
    this.dark = new Float32Array(w * h);   // what the glass currently shows
    this.tint = new Float32Array(w * h);   // how much of an accent
    this.hue = new Uint8Array(w * h);      // and which one was the last
    this.image = this.ctx.createImageData(w, h);
    this.fresh = true;
  };

  Lcd.prototype.clear = function (shade) {
    this.buf.fill(shade || BLANK);
  };

  Lcd.prototype.set = function (x, y, shade) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.buf[y * this.w + x] = shade;
  };

  Lcd.prototype.rect = function (x, y, w, h, shade) {
    var x0 = Math.max(0, x);
    var x1 = Math.min(this.w, x + w);
    var y1 = Math.min(this.h, y + h);
    if (x1 <= x0) return;
    for (var j = Math.max(0, y); j < y1; j++) this.buf.fill(shade, j * this.w + x0, j * this.w + x1);
  };

  /*
   * Draw a sprite given as rows of text. '.' and ' ' are see-through, '0'-'3'
   * are shades, 'Y' and 'B' the accents, and any other letter is looked up in
   * opts.map ({t: 1, h: 3}), so one sprite can wear many outfits. A map value
   * may also be a function (x, y) => shade, for patterns.
   */
  Lcd.prototype.sprite = function (rows, x, y, opts) {
    var map = opts && opts.map;
    var flip = opts && opts.flip;
    for (var j = 0; j < rows.length; j++) {
      var row = rows[j];
      for (var i = 0; i < row.length; i++) {
        var c = row[i];
        if (c === '.' || c === ' ') continue;
        var shade;
        if (c >= '0' && c <= '3') shade = +c;
        else if (c === 'Y') shade = YELLOW;
        else if (c === 'B') shade = BLUE;
        else {
          shade = map ? map[c] : undefined;
          if (typeof shade === 'function') shade = shade(i, j);
          if (shade === undefined || shade === null) continue;
        }
        this.set(x + (flip ? row.length - 1 - i : i), y + j, shade);
      }
    }
  };

  // Inverse video, the calculator's way of saying "this one".
  Lcd.prototype.invert = function (x, y, w, h) {
    for (var j = Math.max(0, y); j < Math.min(this.h, y + h); j++) {
      for (var i = Math.max(0, x); i < Math.min(this.w, x + w); i++) {
        var k = j * this.w + i;
        if (this.buf[k] <= INK) this.buf[k] = INK - this.buf[k];
      }
    }
  };

  // Tiny 3x5 capitals. x is the left edge.
  Lcd.prototype.text = function (str, x, y, shade) {
    str = String(str).toUpperCase();
    for (var c = 0; c < str.length; c++) {
      var glyph = FONT[str[c]];
      if (!glyph) continue;
      for (var j = 0; j < 5; j++) {
        var bits = +glyph[j];
        for (var i = 0; i < 3; i++) {
          if (bits & (4 >> i)) this.set(x + c * 4 + i, y + j, shade === undefined ? INK : shade);
        }
      }
    }
  };

  // Push the buffer to the glass. dt is milliseconds since the last frame.
  Lcd.prototype.present = function (dt) {
    var buf = this.buf;
    var dark = this.dark;
    var tint = this.tint;
    var hue = this.hue;
    var data = this.image.data;
    var jump = this.fresh || dt === undefined;
    var rise = jump ? 1 : 1 - Math.exp(-dt / RISE_MS);
    var fall = jump ? 1 : 1 - Math.exp(-dt / FALL_MS);
    this.fresh = false;
    for (var i = 0, p = 0; i < buf.length; i++, p += 4) {
      var shade = buf[i];
      var d = dark[i];
      var a = tint[i];
      var toDark = DENSITY[shade] - d;
      var toTint = (shade > INK ? 1 : 0) - a;
      d += toDark * (toDark > 0 || toTint > 0 ? rise : fall);
      a += toTint * (toDark > 0 || toTint > 0 ? rise : fall);
      dark[i] = d;
      tint[i] = a;
      if (shade > INK) hue[i] = shade;
      var accent = hue[i] === BLUE ? BLUE_RGB : YELLOW_RGB;
      var r = PAPER_RGB[0] + (INK_RGB[0] - PAPER_RGB[0]) * d;
      var gr = PAPER_RGB[1] + (INK_RGB[1] - PAPER_RGB[1]) * d;
      var b = PAPER_RGB[2] + (INK_RGB[2] - PAPER_RGB[2]) * d;
      data[p] = r + (accent[0] - r) * a;
      data[p + 1] = gr + (accent[1] - gr) * a;
      data[p + 2] = b + (accent[2] - b) * a;
      data[p + 3] = 255;
    }
    this.ctx.putImageData(this.image, 0, 0);
  };

  Lcd.BLANK = BLANK;
  Lcd.LIGHT = LIGHT;
  Lcd.DARK = DARK;
  Lcd.INK = INK;
  Lcd.YELLOW = YELLOW;
  Lcd.BLUE = BLUE;
  UG.Lcd = Lcd;
})(window.UG = window.UG || {});
