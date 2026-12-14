/* ==========================================================================
   RENAISSANCE OLYMPIA LAN — PROCEDURAL WEB AUDIO ENGINE (100% OFFLINE)
   Includes Olympia crisp buzzer, special keyword buzzer, countdown, 3D flips,
   correct/wrong cues, and grand podium celebration fanfare.
   ========================================================================== */

(function (global) {
  'use strict';

  var ctx = null;
  var masterGain = null;
  var compressor = null;
  var muted = false;
  var unlocked = false;

  function ensureContext() {
    try {
      if (!ctx) {
        var AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        ctx = new AudioCtx();
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-15, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);

        masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(muted ? 0.0001 : 0.78, ctx.currentTime);

        compressor.connect(masterGain);
        masterGain.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') {
        var p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
      return ctx;
    } catch (_err) {
      return null;
    }
  }

  function playTone(freq, offset, duration, type, peakGain, endFreq) {
    var c = ensureContext();
    if (!c || muted || c.state === 'suspended') return;
    try {
      var now = c.currentTime + (offset || 0);
      var osc = c.createOscillator();
      var g = c.createGain();

      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq > 0) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
      }

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peakGain || 0.16, now + Math.min(0.012, duration * 0.2));
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(g);
      g.connect(compressor);

      osc.start(now);
      osc.stop(now + duration + 0.03);
    } catch (_err) {}
  }

  function playBrass(freq, offset, duration, peakGain, cutoff) {
    var c = ensureContext();
    if (!c || muted || c.state === 'suspended') return;
    try {
      var now = c.currentTime + (offset || 0);
      var osc = c.createOscillator();
      var filter = c.createBiquadFilter();
      var g = c.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff || 2200, now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(380, (cutoff || 2200) * 0.35), now + duration);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peakGain || 0.16, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(filter);
      filter.connect(g);
      g.connect(compressor);

      osc.start(now);
      osc.stop(now + duration + 0.04);
    } catch (_err) {}
  }

  var CUES = {
    unlock: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        playTone(f, i * 0.055, 0.4, 'triangle', 0.16);
      });
    },

    sceneSwitch: function () {
      playTone(293.66, 0, 0.36, 'sine', 0.12);
      playTone(440.0, 0.04, 0.42, 'triangle', 0.12);
      playTone(587.33, 0.09, 0.46, 'sine', 0.1);
    },

    openQuestion: function () {
      playTone(440.0, 0, 0.15, 'triangle', 0.18);
      playTone(659.25, 0.055, 0.25, 'triangle', 0.2);
      playTone(880.0, 0.11, 0.34, 'sine', 0.13);
    },

    selectOption: function () {
      playTone(329.63, 0, 0.18, 'triangle', 0.16);
      playTone(493.88, 0.05, 0.26, 'sine', 0.15);
    },

    buzz: function () {
      // Iconic sharp, bright Olympia-style buzzer bell!
      playTone(880.0, 0, 0.12, 'triangle', 0.28);
      playTone(1318.51, 0.03, 0.45, 'triangle', 0.3);
      playTone(1760.0, 0.03, 0.38, 'sine', 0.18);
      playBrass(880.0, 0, 0.25, 0.14, 3200);
    },

    keywordBuzz: function () {
      // Dramatic royal golden alarm for vertical keyword "TÁI SINH" guess!
      [659.25, 880.0, 1174.66, 1567.98].forEach(function (f, i) {
        playBrass(f, i * 0.055, 0.42, 0.16, 3000);
        playTone(f, i * 0.055, 0.52, 'triangle', 0.22);
      });
    },

    tick: function () {
      playTone(980, 0, 0.045, 'triangle', 0.14, 520);
      playTone(2150, 0, 0.02, 'sine', 0.06, 1200);
    },

    tickUrgent: function () {
      playTone(1360, 0, 0.075, 'triangle', 0.23, 920);
      playTone(1820, 0.09, 0.075, 'sine', 0.18, 1200);
    },

    timeout: function () {
      playBrass(392.0, 0, 0.45, 0.18, 1700);
      playBrass(293.66, 0.16, 0.55, 0.2, 1350);
      playBrass(220.0, 0.34, 0.85, 0.22, 950);
      playTone(110.0, 0.34, 0.85, 'sine', 0.2);
    },

    correct: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        playTone(f, i * 0.05, 0.56, 'triangle', 0.18);
        playTone(f * 0.5, i * 0.05, 0.48, 'sine', 0.09);
      });
      playBrass(1046.5, 0.16, 0.55, 0.1, 2600);
    },

    wrong: function () {
      playBrass(246.94, 0, 0.3, 0.17, 980);
      playBrass(207.65, 0.14, 0.48, 0.19, 740);
      playTone(103.83, 0.14, 0.5, 'sine', 0.17);
    },

    highlightColumn: function () {
      [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66].forEach(function (f, i) {
        playTone(f, i * 0.075, 0.45, 'triangle', 0.14);
        playTone(f * 2, i * 0.075, 0.24, 'sine', 0.045);
      });
    },

    summary: function () {
      [392.0, 493.88, 587.33, 783.99].forEach(function (f, i) {
        playBrass(f, i * 0.09, 0.55, 0.13, 2200);
        playTone(f, i * 0.09, 0.6, 'triangle', 0.15);
      });
    },

    keywordVictory: function () {
      var lead = [
        { f: 523.25, t: 0.0, d: 0.22 },
        { f: 659.25, t: 0.14, d: 0.22 },
        { f: 783.99, t: 0.28, d: 0.28 },
        { f: 1046.5, t: 0.44, d: 1.4 }
      ];
      lead.forEach(function (n) {
        playBrass(n.f, n.t, n.d, 0.16, 2600);
        playTone(n.f, n.t, n.d, 'triangle', 0.17);
      });
      playTone(130.81, 0.44, 1.45, 'sine', 0.22);
      playTone(261.63, 0.44, 1.45, 'triangle', 0.15);
      [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98].forEach(function (f, i) {
        playTone(f, 0.48 + i * 0.065, 1.05, 'sine', 0.1);
      });
    },

    hide: function () {
      playTone(440, 0, 0.12, 'sine', 0.09, 280);
    }
  };

  global.RenaissanceAudio = {
    unlock: function () {
      var c = ensureContext();
      if (c) unlocked = true;
      return unlocked;
    },
    isUnlocked: function () {
      return Boolean(unlocked && ctx && ctx.state === 'running');
    },
    setMuted: function (nextMuted) {
      muted = Boolean(nextMuted);
      if (ctx && masterGain) {
        try {
          var now = ctx.currentTime;
          masterGain.gain.cancelScheduledValues(now);
          masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.78, now, 0.02);
        } catch (_err) {}
      }
    },
    isMuted: function () { return muted; },
    play: function (cue) {
      if (!muted && typeof CUES[cue] === 'function') CUES[cue]();
    },
    playLetterFlip: function (stepIndex, isKey) {
      if (muted) return;
      var notes = [523.25, 587.33, 659.25, 739.99, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51];
      var base = notes[(stepIndex || 0) % notes.length];
      if (isKey) {
        playTone(base, 0, 0.36, 'triangle', 0.22);
        playTone(base * 1.5, 0.02, 0.34, 'sine', 0.14);
        playTone(base * 2, 0.04, 0.28, 'sine', 0.09);
      } else {
        playTone(base, 0, 0.16, 'triangle', 0.13);
        playTone(base * 2, 0, 0.09, 'sine', 0.04);
      }
    }
  };
})(window);
