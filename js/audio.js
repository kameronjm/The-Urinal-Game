/*
 * Bleeps, a flush and nothing to download. Everything is synthesised.
 */
(function (UG) {
  'use strict';

  var Ctx = window.AudioContext || window.webkitAudioContext;
  var ctx = null;
  var out = null;
  var hiss = null;
  var muted = false;

  // Browsers only let audio start from a real tap or key press. This runs on
  // every one of them, so whatever went quiet comes back at the next touch.
  function unlock() {
    if (muted || !Ctx) return;
    if (!ctx) {
      try {
        // Behave like game sound: obey the silent switch, leave music alone.
        if (navigator.audioSession) navigator.audioSession.type = 'ambient';
        ctx = new Ctx();
      } catch (e) {
        Ctx = null;
        return;
      }
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(ctx.destination);
      hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var data = hiss.getChannelData(0);
      for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    // iOS parks the context as "interrupted" after a call or an app switch.
    if (ctx.state !== 'running' && ctx.resume) {
      var p = ctx.resume();
      if (p && p.catch) p.catch(function () {});
    }
  }

  // Phones can hand audio back after a call or an app switch claiming to run,
  // but silent. A new one always works, so nothing is kept in the background.
  function sleep() {
    var old = ctx;
    ctx = null;
    clock = -1;
    if (old && old.close) old.close().catch(function () {});
  }

  var clock = -1;   // the audio clock when it last moved
  var movedAt = 0;  // and when that was

  function stuck() {
    var now = performance.now();
    if (ctx.currentTime !== clock) {
      clock = ctx.currentTime;
      movedAt = now;
    }
    return now - movedAt > 250;
  }

  function tone(at, freq, len, type, vol, slideTo) {
    var t = ctx.currentTime + at;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + len + 0.02);
  }

  function noise(at, len, vol, from, to, q) {
    var t = ctx.currentTime + at;
    var src = ctx.createBufferSource();
    var band = ctx.createBiquadFilter();
    var gain = ctx.createGain();
    src.buffer = hiss;
    src.loop = true;
    band.type = 'bandpass';
    band.Q.value = q || 1;
    band.frequency.setValueAtTime(from, t);
    band.frequency.exponentialRampToValueAtTime(to, t + len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.08, len / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(band);
    band.connect(gain);
    gain.connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + len + 0.02);
  }

  var SOUNDS = {
    key: function () { tone(0, 1500, 0.03, 'square', 0.07); },
    move: function () { tone(0, 900, 0.02, 'square', 0.04); },
    right: function () {
      tone(0, 660, 0.08, 'square', 0.12);
      tone(0.08, 990, 0.14, 'square', 0.12);
    },
    flush: function () { noise(0.1, 0.9, 0.16, 1500, 260, 0.7); },
    chat: function () { // Jake, making conversation
      for (var i = 0; i < 6; i++) tone(0.26 + i * 0.09, 160 + Math.random() * 110, 0.07, 'square', 0.09);
    },
    wrong: function () {
      tone(0, 210, 0.16, 'sawtooth', 0.16, 150);
      tone(0.17, 150, 0.3, 'sawtooth', 0.16, 80);
    },
    timeout: function () {
      tone(0, 700, 0.5, 'triangle', 0.2, 90);
      noise(0.35, 0.9, 0.12, 2600, 1400, 3);
    },
    streak: function () {
      [523, 659, 784, 1047].forEach(function (f, i) { tone(i * 0.06, f, 0.1, 'square', 0.1); });
    },
    heal: function () {
      [784, 988, 1175, 1568].forEach(function (f, i) { tone(i * 0.08, f, 0.16, 'triangle', 0.22); });
    },
    level: function () {
      [392, 523, 659].forEach(function (f, i) { tone(i * 0.1, f, 0.14, 'square', 0.1); });
    },
    over: function () {
      [392, 349, 311, 196].forEach(function (f, i) { tone(i * 0.2, f, 0.24, 'square', 0.12); });
    },
    tick: function () { tone(0, 1200, 0.025, 'square', 0.06); },
    door: function () {
      noise(0, 0.12, 0.2, 300, 120, 1.5);
      tone(0.02, 90, 0.14, 'sine', 0.3, 50);
    }
  };

  UG.audio = {
    unlock: unlock,
    sleep: sleep,
    play: function (name) {
      if (muted || !ctx || ctx.state !== 'running') return;
      if (stuck()) sleep(); else SOUNDS[name]();
    },
    get muted() { return muted; },
    set muted(on) {
      var was = muted;
      muted = Boolean(on);
      if (was && !muted) unlock(); // switched on by a tap. At the start there was none yet
    }
  };
})(window.UG = window.UG || {});
