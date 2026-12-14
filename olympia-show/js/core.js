/* ==========================================================================
   OLYMPIA SHOW — CORE ENGINE (BroadcastChannel + localStorage + Module Registry)
   Channel: olympia_show_channel | 100% Offline | 1 Web - 3 Module
   ========================================================================== */

(function (global) {
  'use strict';

  var CHANNEL_NAME = 'olympia_show_channel';
  var STORAGE_KEY = 'olympia_show_state_v1';
  var SIGNAL_KEY = 'olympia_show_signal_v1';
  var VALID_SCENES = ['standby', 'round1', 'round2', 'round3'];

  var modules = Object.create(null);
  var role = null; // 'stage' | 'control'
  var channel = null;
  var activeScenePrev = null;
  var stageConnected = false;
  var stageAudioUnlocked = false;
  var lastStagePongAt = 0;
  var toastTimer = null;

  var state = {
    activeScene: 'round2',
    muted: false,
    rounds: {
      round1: {},
      round2: {},
      round3: {}
    },
    updatedAt: 0
  };

  function safeParse(raw) {
    try {
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  }

  function loadPersistedState() {
    try {
      var saved = safeParse(global.localStorage.getItem(STORAGE_KEY));
      if (!saved || typeof saved !== 'object') return;
      if (VALID_SCENES.indexOf(saved.activeScene) !== -1) {
        state.activeScene = saved.activeScene;
      }
      if (typeof saved.muted === 'boolean') {
        state.muted = saved.muted;
      }
      if (saved.rounds && typeof saved.rounds === 'object') {
        ['round1', 'round2', 'round3'].forEach(function (id) {
          if (saved.rounds[id] && typeof saved.rounds[id] === 'object') {
            state.rounds[id] = saved.rounds[id];
          }
        });
      }
      if (typeof saved.updatedAt === 'number') {
        state.updatedAt = saved.updatedAt;
      }
    } catch (_err) {
      // Ignore storage access errors in restricted contexts
    }
  }

  function persistState() {
    state.updatedAt = Date.now();
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore quota/private-mode errors
    }
  }

  function createChannel() {
    if (typeof global.BroadcastChannel === 'function') {
      try {
        channel = new global.BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = function (ev) {
          if (ev && ev.data) {
            handleIncomingMessage(ev.data);
          }
        };
      } catch (_err) {
        channel = null;
      }
    }

    // Resilient fallback & reload sync via localStorage storage event
    global.addEventListener('storage', function (ev) {
      if (ev.key === STORAGE_KEY && ev.newValue) {
        var incoming = safeParse(ev.newValue);
        if (incoming) {
          applyFullState(incoming, false);
        }
      } else if (ev.key === SIGNAL_KEY && ev.newValue) {
        var sig = safeParse(ev.newValue);
        if (sig && sig.sender !== role) {
          handleIncomingMessage(sig);
        }
      }
    });
  }

  function postMessage(msg, allowStorageSignalFallback) {
    var envelope = {
      type: msg.type,
      payload: msg.payload === undefined ? null : msg.payload,
      sender: role,
      ts: Date.now()
    };

    if (channel) {
      try {
        channel.postMessage(envelope);
      } catch (_err) {
        // Fallback below if allowed
      }
    }

    // Optional one-off signal fallback for file:/// (NEVER used for 1s timer ticks)
    if (allowStorageSignalFallback && !stageConnected) {
      try {
        global.localStorage.setItem(SIGNAL_KEY, JSON.stringify(envelope));
      } catch (_err) {
        // Ignore
      }
    }
  }

  function applyFullState(incoming, shouldBroadcast) {
    if (!incoming || typeof incoming !== 'object') return;
    if (VALID_SCENES.indexOf(incoming.activeScene) !== -1) {
      state.activeScene = incoming.activeScene;
    }
    if (typeof incoming.muted === 'boolean') {
      state.muted = incoming.muted;
    }
    if (incoming.rounds && typeof incoming.rounds === 'object') {
      ['round1', 'round2', 'round3'].forEach(function (id) {
        if (incoming.rounds[id] && typeof incoming.rounds[id] === 'object') {
          state.rounds[id] = incoming.rounds[id];
        }
      });
    }
    if (typeof incoming.updatedAt === 'number') {
      state.updatedAt = incoming.updatedAt;
    }

    if (global.OlympiaAudio) {
      global.OlympiaAudio.setMuted(state.muted);
    }

    if (shouldBroadcast) {
      persistState();
      postMessage({ type: 'SYNC_STATE', payload: state }, false);
    }

    renderActiveScene();
    notifyModulesState();
    updateControlTopbarUI();
  }

  function renderActiveScene() {
    var nextScene = state.activeScene;
    if (activeScenePrev !== nextScene) {
      if (activeScenePrev && modules[activeScenePrev] && typeof modules[activeScenePrev].onSceneLeave === 'function') {
        modules[activeScenePrev].onSceneLeave(role);
      }
      activeScenePrev = nextScene;
      if (modules[nextScene] && typeof modules[nextScene].onSceneEnter === 'function') {
        modules[nextScene].onSceneEnter(role);
      }
    }

    if (role === 'stage') {
      var stageScenes = document.querySelectorAll('.stage-scene');
      stageScenes.forEach(function (el) {
        var active = el.getAttribute('data-scene') === nextScene;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-hidden', active ? 'false' : 'true');
      });
    } else if (role === 'control') {
      var ctrlScenes = document.querySelectorAll('.control-scene');
      ctrlScenes.forEach(function (el) {
        var active = el.getAttribute('data-scene') === nextScene;
        el.hidden = !active;
      });
    }
  }

  function notifyModulesState() {
    Object.keys(modules).forEach(function (id) {
      var mod = modules[id];
      var roundState = state.rounds[id] || {};
      if (role === 'stage' && typeof mod.onStageState === 'function') {
        mod.onStageState(roundState, state);
      } else if (role === 'control' && typeof mod.onControlState === 'function') {
        mod.onControlState(roundState, state);
      }
    });
  }

  function updateControlTopbarUI() {
    if (role !== 'control') return;

    var tabs = document.querySelectorAll('[data-scene-btn]');
    tabs.forEach(function (btn) {
      var isAct = btn.getAttribute('data-scene-btn') === state.activeScene;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });

    var muteBtn = document.getElementById('ctrl-mute-btn');
    if (muteBtn) {
      muteBtn.classList.toggle('is-muted', state.muted);
      muteBtn.textContent = state.muted ? '🔇 Âm thanh: TẮT' : '🔊 Âm thanh: BẬT';
    }

    var statusPill = document.getElementById('ctrl-stage-status');
    if (statusPill) {
      var isLive = stageConnected && (Date.now() - lastStagePongAt < 10000);
      statusPill.classList.toggle('status-connected', isLive);
      statusPill.classList.toggle('status-waiting', !isLive);
      var textEl = statusPill.querySelector('.status-text');
      if (textEl) {
        if (!isLive) {
          textEl.textContent = 'Chờ Stage';
        } else if (stageAudioUnlocked) {
          textEl.textContent = 'Stage: Sẵn sàng 🔊';
        } else {
          textEl.textContent = 'Stage: Đã kết nối (chưa bật loa)';
        }
      }
    }
  }

  function handleIncomingMessage(msg) {
    if (!msg || !msg.type) return;
    if (msg.sender && msg.sender === role) return;

    if (role === 'stage') {
      switch (msg.type) {
        case 'SYNC_STATE':
          applyFullState(msg.payload, false);
          return;
        case 'CONTROL_PING':
          postMessage({
            type: 'STAGE_PONG',
            payload: { audioUnlocked: global.OlympiaAudio ? global.OlympiaAudio.isUnlocked() : false }
          }, false);
          return;
        case 'PLAY_SFX':
          if (global.OlympiaAudio && msg.payload && msg.payload.cue) {
            global.OlympiaAudio.play(msg.payload.cue);
          }
          return;
        default:
          break;
      }

      // Forward module messages
      if (msg.payload && msg.payload.roundId && modules[msg.payload.roundId]) {
        var targetStageMod = modules[msg.payload.roundId];
        if (typeof targetStageMod.onStageMessage === 'function') {
          targetStageMod.onStageMessage(msg);
        }
      } else {
        Object.keys(modules).forEach(function (id) {
          if (typeof modules[id].onStageMessage === 'function') {
            modules[id].onStageMessage(msg);
          }
        });
      }
    } else if (role === 'control') {
      switch (msg.type) {
        case 'STAGE_HELLO':
        case 'STAGE_PONG':
          stageConnected = true;
          lastStagePongAt = Date.now();
          if (msg.payload && typeof msg.payload.audioUnlocked === 'boolean') {
            stageAudioUnlocked = msg.payload.audioUnlocked;
          }
          updateControlTopbarUI();
          if (msg.type === 'STAGE_HELLO') {
            postMessage({ type: 'SYNC_STATE', payload: state }, false);
            // Let active module push any live transient state (e.g. timer display)
            Object.keys(modules).forEach(function (id) {
              if (typeof modules[id].onStageConnected === 'function') {
                modules[id].onStageConnected();
              }
            });
          }
          return;
        case 'STAGE_AUDIO_UNLOCKED':
          stageConnected = true;
          stageAudioUnlocked = true;
          lastStagePongAt = Date.now();
          updateControlTopbarUI();
          showToast('Sân khấu đã mở khóa âm thanh!');
          return;
        default:
          break;
      }

      Object.keys(modules).forEach(function (id) {
        if (typeof modules[id].onControlMessage === 'function') {
          modules[id].onControlMessage(msg);
        }
      });
    }
  }

  function showToast(text) {
    if (role !== 'control') return;
    var el = document.getElementById('ctrl-toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-visible');
    }, 2400);
  }

  function setScene(sceneId) {
    if (VALID_SCENES.indexOf(sceneId) === -1) return;
    if (state.activeScene === sceneId) return;
    state.activeScene = sceneId;
    persistState();
    postMessage({ type: 'SYNC_STATE', payload: state }, false);
    sendSfx('sceneSwitch');
    renderActiveScene();
    updateControlTopbarUI();
  }

  function setMuted(muted) {
    state.muted = Boolean(muted);
    if (global.OlympiaAudio) {
      global.OlympiaAudio.setMuted(state.muted);
    }
    persistState();
    postMessage({ type: 'SYNC_STATE', payload: state }, false);
    updateControlTopbarUI();
  }

  function updateRoundState(roundId, nextRoundState) {
    state.rounds[roundId] = nextRoundState;
    persistState();
    postMessage({ type: 'SYNC_STATE', payload: state }, false);
    notifyModulesState();
  }

  function sendSfx(cue) {
    if (role === 'control') {
      postMessage({ type: 'PLAY_SFX', payload: { cue: cue } }, true);
    } else if (global.OlympiaAudio) {
      global.OlympiaAudio.play(cue);
    }
  }

  function sendModuleEvent(roundId, type, payload, allowStorageFallback) {
    var enriched = Object.assign({}, payload || {}, { roundId: roundId });
    postMessage({ type: type, payload: enriched }, Boolean(allowStorageFallback));
  }

  function applyQuerySceneOverride() {
    try {
      var params = new URLSearchParams(global.location.search);
      var qScene = params.get('scene');
      if (qScene && VALID_SCENES.indexOf(qScene) !== -1) {
        state.activeScene = qScene;
      }
    } catch (_err) {
      // Ignore
    }
  }

  function setupStageOverlay() {
    var overlay = document.getElementById('stage-unlock-overlay');
    if (!overlay) return;

    function unlockNow() {
      overlay.classList.add('is-hidden');
      if (global.OlympiaAudio) {
        global.OlympiaAudio.unlock();
        global.OlympiaAudio.setMuted(state.muted);
        global.OlympiaAudio.play('unlock');
      }
      postMessage({ type: 'STAGE_AUDIO_UNLOCKED', payload: { audioUnlocked: true } }, false);
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          var p = document.documentElement.requestFullscreen();
          if (p && typeof p.catch === 'function') {
            p.catch(function () {});
          }
        }
      } catch (_err) {
        // Ignore fullscreen rejection (e.g. headless browser)
      }
    }

    overlay.addEventListener('click', unlockNow, { once: true });
    overlay.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        unlockNow();
      }
    }, { once: true });
  }

  function setupControlBindings() {
    // Enforce auto-blur on EVERY button click on control.html so Spacebar never re-clicks focused buttons
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (btn && typeof btn.blur === 'function') {
        setTimeout(function () {
          btn.blur();
        }, 0);
      }
    }, true);

    // Topbar scene switching
    document.querySelectorAll('[data-scene-btn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-scene-btn');
        setScene(target);
        btn.blur();
      });
    });

    // Jump buttons inside Standby/Placeholder cards
    document.querySelectorAll('[data-jump-scene]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-jump-scene');
        setScene(target);
        btn.blur();
      });
    });

    var openStageBtn = document.getElementById('ctrl-open-stage-btn');
    if (openStageBtn) {
      openStageBtn.addEventListener('click', function () {
        global.open('stage.html', 'olympia_stage_window', 'width=1280,height=720');
        showToast('Đã mở cửa sổ Stage — kéo sang màn máy chiếu và nhấn F11.');
        openStageBtn.blur();
      });
    }

    var muteBtn = document.getElementById('ctrl-mute-btn');
    if (muteBtn) {
      muteBtn.addEventListener('click', function () {
        setMuted(!state.muted);
        showToast(state.muted ? 'Đã TẮT toàn bộ âm thanh Stage' : 'Đã BẬT âm thanh Stage');
        muteBtn.blur();
      });
    }

    var testSfxBtn = document.getElementById('ctrl-test-sfx-btn');
    if (testSfxBtn) {
      testSfxBtn.addEventListener('click', function () {
        sendSfx('unlock');
        showToast('Đã gửi tín hiệu test âm thanh sang Stage');
        testSfxBtn.blur();
      });
    }

    // Global keyboard delegation to active round module
    document.addEventListener('keydown', function (ev) {
      var tag = ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (ev.target && ev.target.isContentEditable)) {
        return;
      }
      var activeMod = modules[state.activeScene];
      if (activeMod && typeof activeMod.onKeyDown === 'function') {
        activeMod.onKeyDown(ev);
      }
    });

    // Periodic heartbeat to reflect live Stage connection status
    setInterval(function () {
      postMessage({ type: 'CONTROL_PING', payload: null }, false);
      updateControlTopbarUI();
    }, 3000);
  }

  var OlympiaCore = {
    CHANNEL_NAME: CHANNEL_NAME,

    registerModule: function (sceneId, moduleDef) {
      modules[sceneId] = moduleDef;
    },

    getRole: function () {
      return role;
    },

    getState: function () {
      return state;
    },

    getRoundState: function (roundId) {
      return state.rounds[roundId] || {};
    },

    setScene: setScene,
    setMuted: setMuted,
    updateRoundState: updateRoundState,
    sendSfx: sendSfx,
    sendModuleEvent: sendModuleEvent,
    showToast: showToast,

    initStage: function () {
      role = 'stage';
      loadPersistedState();
      applyQuerySceneOverride();
      createChannel();
      if (global.OlympiaAudio) {
        global.OlympiaAudio.setMuted(state.muted);
      }
      setupStageOverlay();

      Object.keys(modules).forEach(function (id) {
        var container = document.getElementById('scene-' + id);
        if (container && typeof modules[id].initStage === 'function') {
          modules[id].initStage(container, OlympiaCore);
        }
      });

      renderActiveScene();
      notifyModulesState();

      // Request latest sync from control.html if already open
      postMessage({
        type: 'STAGE_HELLO',
        payload: { audioUnlocked: global.OlympiaAudio ? global.OlympiaAudio.isUnlocked() : false }
      }, false);
    },

    initControl: function () {
      role = 'control';
      loadPersistedState();
      applyQuerySceneOverride();
      createChannel();
      setupControlBindings();

      Object.keys(modules).forEach(function (id) {
        var container = document.getElementById('ctrl-' + id);
        if (container && typeof modules[id].initControl === 'function') {
          modules[id].initControl(container, OlympiaCore);
        }
      });

      renderActiveScene();
      notifyModulesState();
      updateControlTopbarUI();

      // Announce current state & probe if stage is already open
      postMessage({ type: 'SYNC_STATE', payload: state }, false);
      postMessage({ type: 'CONTROL_PING', payload: null }, false);
    }
  };

  global.OlympiaCore = OlympiaCore;
})(window);
