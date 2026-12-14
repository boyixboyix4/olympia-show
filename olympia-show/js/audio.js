/* ==========================================================================
   OLYMPIA SHOW — PROCEDURAL WEB AUDIO ENGINE (100% Offline, Zero External Files)
   Synthesizes Renaissance Olympia broadcast sound effects via Web Audio API.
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
        compressor.threshold.setValueAtTime(-16, ctx.currentTime);
        compressor.knee.setValueAtTime(18, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);

        masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(muted ? 0.0001 : 0.72, ctx.currentTime);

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

  function playTone(freq, startOffset, duration, type, peakGain, endFreq) {
    var c = ensureContext();
    if (!c || muted || c.state === 'suspended') return;
    try {
      var now = c.currentTime + (startOffset || 0);
      var osc = c.createOscillator();
      var g = c.createGain();

      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq > 0) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
      }

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peakGain || 0.18, now + Math.min(0.014, duration * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(g);
      g.connect(compressor);

      osc.start(now);
      osc.stop(now + duration + 0.03);
    } catch (_err) {
      // Safe fail in restricted/headless contexts
    }
  }

  function playFilteredNote(freq, startOffset, duration, type, peakGain, cutoff) {
    var c = ensureContext();
    if (!c || muted || c.state === 'suspended') return;
    try {
      var now = c.currentTime + (startOffset || 0);
      var osc = c.createOscillator();
      var filter = c.createBiquadFilter();
      var g = c.createGain();

      osc.type = type || 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff || 1800, now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(320, (cutoff || 1800) * 0.35), now + duration);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peakGain || 0.14, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(filter);
      filter.connect(g);
      g.connect(compressor);

      osc.start(now);
      osc.stop(now + duration + 0.04);
    } catch (_err) {
      // Ignore
    }
  }

  var CUES = {
    unlock: function () {
      // Regal harp welcome chord (C5 - E5 - G5 - C6)
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        playTone(f, i * 0.065, 0.42, 'triangle', 0.16);
        playTone(f * 2, i * 0.065, 0.25, 'sine', 0.05);
      });
    },

    sceneSwitch: function () {
      // Subtle television transition swell
      playTone(293.66, 0, 0.38, 'sine', 0.12);
      playTone(440.0, 0.04, 0.42, 'triangle', 0.11);
      playTone(587.33, 0.09, 0.46, 'sine', 0.1);
    },

    selectRow: function () {
      // Crisp Olympia row selection chime
      playTone(440.0, 0, 0.14, 'triangle', 0.18);
      playTone(659.25, 0.055, 0.26, 'triangle', 0.2);
      playTone(880.0, 0.11, 0.34, 'sine', 0.12);
    },

    tick: function () {
      // Clean wooden/broadcast countdown tick
      playTone(980, 0, 0.045, 'triangle', 0.14, 520);
      playTone(2100, 0, 0.02, 'sine', 0.06, 1200);
    },

    tickUrgent: function () {
      // Urgent final 3 seconds double-pulse tick
      playTone(1320, 0, 0.075, 'triangle', 0.22, 880);
      playTone(1760, 0.09, 0.07, 'sine', 0.16, 1180);
    },

    timeout: function () {
      // Unmistakable TV gameshow time-up chime/gong
      playFilteredNote(392.0, 0, 0.45, 'sawtooth', 0.18, 1600);
      playFilteredNote(293.66, 0.16, 0.55, 'sawtooth', 0.2, 1300);
      playFilteredNote(220.0, 0.34, 0.85, 'sawtooth', 0.22, 950);
      playTone(110.0, 0.34, 0.85, 'sine', 0.2);
    },

    rowSolved: function () {
      // Triumphant warm chord after row reveal completes
      var notes = [587.33, 739.99, 880.0, 1174.66]; // D major
      notes.forEach(function (f, i) {
        playTone(f, i * 0.045, 0.65, 'triangle', 0.15);
        playTone(f * 0.5, i * 0.045, 0.55, 'sine', 0.08);
      });
    },

    highlightColumn: function () {
      // Shimmering 7-note ascending harp glissando along the vertical column
      var scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
      scale.forEach(function (f, i) {
        playTone(f, i * 0.075, 0.45, 'triangle', 0.14);
        playTone(f * 2, i * 0.075, 0.25, 'sine', 0.045);
      });
    },

    keywordVictory: function () {
      // Grand Renaissance Olympia fanfare for "TÁI SINH"
      // Rising ceremonial cadence + shimmering final C-major9 triumph
      var fanfare = [
        { f: 523.25, t: 0.0, d: 0.22 },
        { f: 659.25, t: 0.14, d: 0.22 },
        { f: 783.99, t: 0.28, d: 0.28 },
        { f: 1046.5, t: 0.44, d: 1.25 }
      ];
      fanfare.forEach(function (n) {
        playFilteredNote(n.f, n.t, n.d, 'sawtooth', 0.14, 2400);
        playTone(n.f, n.t, n.d, 'triangle', 0.16);
      });
      // Bass foundation & sparkling golden chord tail
      playTone(130.81, 0.44, 1.35, 'sine', 0.22);
      playTone(261.63, 0.44, 1.35, 'triangle', 0.15);
      [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98].forEach(function (f, i) {
        playTone(f, 0.48 + i * 0.065, 0.95, 'sine', 0.09);
      });
    },

    hide: function () {
      playTone(440, 0, 0.12, 'sine', 0.09, 280);
    }
  };

  var OlympiaAudio = {
    unlock: function () {
      var c = ensureContext();
      if (c) {
        unlocked = true;
      }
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
          masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.72, now, 0.02);
        } catch (_err) {
          // Ignore
        }
      }
    },

    isMuted: function () {
      return muted;
    },

    play: function (cue) {
      if (muted) return;
      if (typeof CUES[cue] === 'function') {
        CUES[cue]();
      }
    },

    playLetterFlip: function (stepIndex, isKeyTile) {
      if (muted) return;
      var pentatonic = [523.25, 587.33, 659.25, 739.99, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51];
      var baseFreq = pentatonic[(stepIndex || 0) % pentatonic.length];
      if (isKeyTile) {
        // Golden resonant highlight ping when the vertical keyword cell flips
        playTone(baseFreq, 0, 0.36, 'triangle', 0.22);
        playTone(baseFreq * 1.5, 0.02, 0.34, 'sine', 0.14);
        playTone(baseFreq * 2, 0.04, 0.28, 'sine', 0.09);
      } else {
        playTone(baseFreq, 0, 0.16, 'triangle', 0.13);
        playTone(baseFreq * 2, 0, 0.09, 'sine', 0.04);
      }
    }
  };

  global.OlympiaAudio = OlympiaAudio;
})(window);
