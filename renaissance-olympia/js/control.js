/* ==========================================================================
   THỜI KÌ PHỤC HƯNG & LEONARDO DA VINCI — MC CONTROL ENGINE (control.js)
   BroadcastChannel('renaissance_olympia_channel') + localStorage + Master 15s
   Input-safe shortcuts | Auto-blur buttons | Draft-string score input
   ========================================================================== */

(function (global) {
  'use strict';

  var CHANNEL_NAME = 'renaissance_olympia_channel';
  var STORAGE_KEY = 'renaissance_olympia_state_v1';
  var SIGNAL_KEY = 'renaissance_olympia_signal_v1';
  var DURATION_MS = 15000;
  var OPTION_LABELS = ['A', 'B', 'C', 'D'];

  var data = global.GAME_DATA;
  var channel = null;
  var stageConnected = false;
  var stageAudioUnlocked = false;
  var lastStagePongAt = 0;
  var toastTimer = null;

  var r2Rows = [];
  var scoreDraftFocused = false;
  var isComposingTeam = false;

  // Authoritative 15-second master timer (runs strictly on control.html)
  var masterInterval = null;
  var lastTickWholeSec = 15;

  function createDefaultState() {
    return {
      activeScene: 'standby',
      muted: false,
      teamName: 'Đội Phục Hưng',
      score: 0,
      round1: {
        currentIndex: 0,
        questionVisible: true,
        selectedOption: null,
        answerRevealed: false,
        showSummary: false,
        results: {}
      },
      round2: {
        activeRowId: null,
        showQuestion: false,
        revealedRows: {},
        wrongRows: {},
        keywordRevealed: false
      },
      timer: {
        scope: 'round1',
        running: false,
        expired: false,
        visible: false,
        remainingMs: DURATION_MS,
        endAt: 0
      },
      actionSeq: 0,
      lastAction: null
    };
  }

  var state = createDefaultState();

  function safeParse(raw) {
    try {
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    var el = document.getElementById('ctrl-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-visible');
    }, 2400);
  }

  function hydrateFromStorage() {
    var saved = null;
    try {
      saved = safeParse(global.localStorage.getItem(STORAGE_KEY));
    } catch (_err) {
      saved = null;
    }
    if (!saved || typeof saved !== 'object') return;

    if (saved.activeScene === 'standby' || saved.activeScene === 'round1' || saved.activeScene === 'round2') {
      state.activeScene = saved.activeScene;
    }
    state.muted = Boolean(saved.muted);
    if (typeof saved.teamName === 'string') state.teamName = saved.teamName;
    if (typeof saved.score === 'number' && !isNaN(saved.score)) state.score = saved.score;

    if (saved.round1 && typeof saved.round1 === 'object') {
      state.round1.currentIndex = Math.max(0, Math.min(data.round1.length - 1, Number(saved.round1.currentIndex || 0)));
      state.round1.questionVisible = saved.round1.questionVisible !== false;
      state.round1.selectedOption = typeof saved.round1.selectedOption === 'number' ? saved.round1.selectedOption : null;
      state.round1.answerRevealed = Boolean(saved.round1.answerRevealed);
      state.round1.showSummary = Boolean(saved.round1.showSummary);
      state.round1.results = saved.round1.results && typeof saved.round1.results === 'object' ? Object.assign({}, saved.round1.results) : {};
    }

    if (saved.round2 && typeof saved.round2 === 'object') {
      state.round2.activeRowId = typeof saved.round2.activeRowId === 'number' ? saved.round2.activeRowId : null;
      state.round2.showQuestion = Boolean(saved.round2.showQuestion);
      state.round2.revealedRows = saved.round2.revealedRows && typeof saved.round2.revealedRows === 'object' ? Object.assign({}, saved.round2.revealedRows) : {};
      state.round2.wrongRows = saved.round2.wrongRows && typeof saved.round2.wrongRows === 'object' ? Object.assign({}, saved.round2.wrongRows) : {};
      state.round2.keywordRevealed = Boolean(saved.round2.keywordRevealed);
    }

    state.actionSeq = Number(saved.actionSeq || 0);
    // Reset any stale running timer cleanly on console reload
    state.timer = {
      scope: state.activeScene === 'round2' ? 'round2' : 'round1',
      running: false,
      expired: false,
      visible: state.activeScene === 'round1' ? state.round1.questionVisible : state.round2.showQuestion,
      remainingMs: DURATION_MS,
      endAt: 0
    };
  }

  function postMessage(type, payload, allowStorageSignalFallback) {
    var env = { type: type, payload: payload === undefined ? null : payload, sender: 'control', ts: Date.now() };
    if (channel) {
      try {
        channel.postMessage(env);
      } catch (_err) {
        // Ignore
      }
    }
    if (allowStorageSignalFallback) {
      try {
        global.localStorage.setItem(SIGNAL_KEY, JSON.stringify(env));
      } catch (_err) {
        // Ignore
      }
    }
  }

  function commitState(actionType, actionDetail) {
    if (actionType) {
      state.actionSeq = (state.actionSeq || 0) + 1;
      state.lastAction = { type: actionType, detail: actionDetail === undefined ? null : actionDetail, seq: state.actionSeq };
    }
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore
    }
    postMessage('SYNC_STATE', state, false);
    renderAll();
  }

  /* ========================================================================
     MASTER 15-SECOND COUNTDOWN ENGINE (Authoritative on control.html)
     Never writes localStorage on every tick — only on Start/Pause/Reset!
     ======================================================================== */

  function stopMasterInterval() {
    if (masterInterval) {
      clearInterval(masterInterval);
      masterInterval = null;
    }
  }

  function broadcastTimerTick(sfxCue) {
    postMessage('TIMER_TICK', {
      scope: state.timer.scope,
      remainingMs: state.timer.remainingMs,
      running: state.timer.running,
      expired: state.timer.expired,
      visible: state.timer.visible,
      sfxCue: sfxCue || null
    }, false);
    renderTimerUI();
  }

  function startTimer(scope) {
    var targetScope = scope || (state.activeScene === 'round2' ? 'round2' : 'round1');
    if (state.timer.scope !== targetScope || state.timer.remainingMs <= 0) {
      state.timer.scope = targetScope;
      state.timer.remainingMs = DURATION_MS;
      state.timer.expired = false;
    }
    if (state.timer.running) return;

    state.timer.running = true;
    state.timer.expired = false;
    state.timer.visible = true;
    state.timer.endAt = Date.now() + state.timer.remainingMs;
    lastTickWholeSec = Math.ceil(state.timer.remainingMs / 1000);

    // Persist once on Start (enables file:// mirror countdown too!)
    commitState(null, null);
    broadcastTimerTick(lastTickWholeSec <= 3 ? 'tickUrgent' : 'tick');

    stopMasterInterval();
    masterInterval = setInterval(function () {
      var left = Math.max(0, state.timer.endAt - Date.now());
      state.timer.remainingMs = left;
      var whole = Math.ceil(left / 1000);

      if (left <= 0) {
        stopMasterInterval();
        state.timer.running = false;
        state.timer.expired = true;
        state.timer.remainingMs = 0;
        state.timer.endAt = 0;
        lastTickWholeSec = 0;
        // Persist expired milestone once
        try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_e) {}
        broadcastTimerTick('timeout');
        showToast('Hết 15 giây!');
        return;
      }

      if (whole !== lastTickWholeSec) {
        lastTickWholeSec = whole;
        broadcastTimerTick(whole <= 3 ? 'tickUrgent' : 'tick');
      } else {
        broadcastTimerTick(null);
      }
    }, 150);
  }

  function pauseTimer(silentPersist) {
    if (!state.timer.running) return;
    stopMasterInterval();
    state.timer.remainingMs = Math.max(0, state.timer.endAt - Date.now());
    state.timer.running = false;
    state.timer.endAt = 0;
    if (!silentPersist) {
      commitState(null, null);
      broadcastTimerTick(null);
    }
  }

  function toggleTimer(scope) {
    if (state.timer.running) {
      pauseTimer(false);
    } else {
      startTimer(scope);
    }
  }

  function resetTimer(scope, visibleOnStage, shouldCommit) {
    stopMasterInterval();
    state.timer.scope = scope || (state.activeScene === 'round2' ? 'round2' : 'round1');
    state.timer.running = false;
    state.timer.expired = false;
    state.timer.remainingMs = DURATION_MS;
    state.timer.endAt = 0;
    state.timer.visible = Boolean(visibleOnStage);
    lastTickWholeSec = 15;
    if (shouldCommit) {
      commitState(null, null);
      broadcastTimerTick(null);
    }
  }

  /* ========================================================================
     SCENE & GLOBAL ACTIONS
     ======================================================================== */

  function setScene(sceneId) {
    if (sceneId !== 'standby' && sceneId !== 'round1' && sceneId !== 'round2') return;
    if (state.activeScene === sceneId) return;
    pauseTimer(true);
    state.activeScene = sceneId;
    if (sceneId === 'round1') {
      resetTimer('round1', state.round1.questionVisible && !state.round1.showSummary, false);
    } else if (sceneId === 'round2') {
      resetTimer('round2', state.round2.showQuestion && !state.round2.keywordRevealed, false);
    } else {
      resetTimer('round1', false, false);
    }
    commitState('SCENE_SWITCH', sceneId);
  }

  function setMuted(nextMuted) {
    state.muted = Boolean(nextMuted);
    commitState(null, null);
    showToast(state.muted ? 'Đã TẮT toàn bộ âm thanh Stage' : 'Đã BẬT âm thanh Stage');
  }

  function setScore(nextScore) {
    var clamped = Math.max(0, Math.min(9999, Math.round(Number(nextScore) || 0)));
    state.score = clamped;
    commitState(null, null);
  }

  /* ========================================================================
     PART 1 ACTIONS (20 QUESTIONS, 3 STAGES)
     ======================================================================== */

  function getCurrentQuestion() {
    return data.round1[state.round1.currentIndex] || data.round1[0];
  }

  function selectQuestionIndex(idx) {
    var bounded = Math.max(0, Math.min(data.round1.length - 1, idx));
    state.round1.currentIndex = bounded;
    state.round1.showSummary = false;
    state.round1.questionVisible = true;

    var q = data.round1[bounded];
    var savedRec = state.round1.results[q.id];
    if (savedRec) {
      state.round1.selectedOption = typeof savedRec.picked === 'number' ? savedRec.picked : null;
      state.round1.answerRevealed = true;
      resetTimer('round1', false, false);
    } else {
      state.round1.selectedOption = null;
      state.round1.answerRevealed = false;
      resetTimer('round1', true, false);
    }
    commitState('R1_SHOW_Q', q.id);
  }

  function showQuestionR1() {
    state.round1.showSummary = false;
    state.round1.questionVisible = true;
    if (!state.round1.answerRevealed) {
      state.timer.scope = 'round1';
      state.timer.visible = true;
    }
    commitState('R1_SHOW_Q', getCurrentQuestion().id);
    showToast('Đang chiếu Câu ' + getCurrentQuestion().id + ' lên Stage');
  }

  function hideQuestionR1() {
    pauseTimer(true);
    state.round1.questionVisible = false;
    state.round1.showSummary = false;
    state.timer.visible = false;
    commitState('R1_HIDE_Q', null);
    showToast('Đã ẩn câu hỏi về màn chờ');
  }

  function pickOptionR1(optIdx) {
    if (state.round1.answerRevealed) {
      showToast('Câu này đã chốt đáp án — chuyển câu khác hoặc Reset nếu muốn chọn lại.');
      return;
    }
    state.round1.showSummary = false;
    state.round1.questionVisible = true;
    state.round1.selectedOption = optIdx;
    commitState('R1_PICK', optIdx);
    showToast('Đã đánh dấu phương án đội chọn: ' + OPTION_LABELS[optIdx]);
  }

  function clearPickR1() {
    if (state.round1.answerRevealed) return;
    state.round1.selectedOption = null;
    commitState(null, null);
    showToast('Đã bỏ đánh dấu phương án đội chọn');
  }

  function revealAnswerR1() {
    pauseTimer(true);
    state.round1.showSummary = false;
    state.round1.questionVisible = true;

    var q = getCurrentQuestion();
    var picked = state.round1.selectedOption;
    var isTeamCorrect = picked !== null && picked === q.correctIndex;
    var alreadyScoredCorrect = Boolean(state.round1.results[q.id] && state.round1.results[q.id].scored);

    var autoScoreEl = document.getElementById('ctrl-auto-score');
    var shouldAward = Boolean(autoScoreEl && autoScoreEl.checked && isTeamCorrect && !alreadyScoredCorrect);
    if (shouldAward) {
      state.score = Math.min(9999, state.score + 10);
    }

    state.round1.answerRevealed = true;
    state.round1.results[q.id] = {
      picked: picked,
      correct: isTeamCorrect,
      scored: alreadyScoredCorrect || shouldAward
    };

    var outcome = (picked !== null && !isTeamCorrect) ? 'wrong' : 'correct';
    commitState('R1_REVEAL', outcome);
    showToast(
      'Chốt Câu ' + q.id + ' — Đáp án đúng: ' + OPTION_LABELS[q.correctIndex] +
      (shouldAward ? ' (+10 điểm!)' : '')
    );
  }

  function toggleSummaryR1() {
    pauseTimer(true);
    state.round1.showSummary = !state.round1.showSummary;
    state.timer.visible = !state.round1.showSummary && state.round1.questionVisible && !state.round1.answerRevealed;
    commitState('R1_SUMMARY', state.round1.showSummary);
    showToast(state.round1.showSummary ? 'Đang chiếu Bảng tổng kết Phần 1' : 'Đã ẩn Bảng tổng kết Phần 1');
  }

  function resetRound1() {
    var ok = global.confirm('Xác nhận RESET toàn bộ Phần 1 (xóa trạng thái 20 câu đã chốt và đưa về Câu 1)?');
    if (!ok) return;
    state.round1 = {
      currentIndex: 0,
      questionVisible: true,
      selectedOption: null,
      answerRevealed: false,
      showSummary: false,
      results: {}
    };
    resetTimer('round1', true, false);
    commitState('R1_RESET', null);
    showToast('Đã Reset Phần 1 về Câu 1/20');
  }

  /* ========================================================================
     PART 2 ACTIONS (7 HORIZONTAL ROWS -> "TÁI SINH")
     ======================================================================== */

  function getRowById(rowId) {
    for (var i = 0; i < r2Rows.length; i++) {
      if (r2Rows[i].id === rowId) return r2Rows[i];
    }
    return null;
  }

  function selectRowR2(rowId) {
    var row = getRowById(rowId);
    if (!row) return;
    resetTimer('round2', true, false);
    state.round2.activeRowId = row.id;
    state.round2.showQuestion = true;
    state.round2.keywordRevealed = false;
    commitState('R2_SELECT_ROW', row.id);
    showToast('Đang hỏi Hàng ' + row.id + ' (' + row.letterCount + ' chữ cái)');
  }

  function revealRowR2(rowId) {
    var row = getRowById(rowId);
    if (!row) return;
    pauseTimer(true);
    state.round2.activeRowId = row.id;
    state.round2.revealedRows[row.id] = true;
    delete state.round2.wrongRows[row.id];
    commitState('R2_REVEAL_ROW', row.id);
    showToast('Đã mở đáp án Hàng ' + row.id + ': ' + row.answer);
  }

  function markWrongRowR2(rowId) {
    var row = getRowById(rowId);
    if (!row) return;
    pauseTimer(true);
    state.round2.activeRowId = row.id;
    delete state.round2.revealedRows[row.id];
    state.round2.wrongRows[row.id] = true;
    commitState('R2_MARK_WRONG', row.id);
    showToast('Đã đánh dấu Trả lời sai Hàng ' + row.id + ' (chữ vẫn ẩn)');
  }

  function hideRowR2(rowId) {
    var row = getRowById(rowId);
    if (!row) return;
    delete state.round2.revealedRows[row.id];
    delete state.round2.wrongRows[row.id];
    commitState('R2_HIDE_ROW', row.id);
    showToast('Đã ẩn lại đáp án Hàng ' + row.id);
  }

  function hideQuestionR2() {
    pauseTimer(true);
    state.timer.visible = false;
    state.round2.showQuestion = false;
    state.round2.keywordRevealed = false;
    commitState('R2_HIDE_Q', null);
    showToast('Đã ẩn khung câu hỏi Phần 2');
  }

  function pulseVerticalColumnR2() {
    postMessage('PULSE_COLUMN', null, true);
    showToast('Đã chạy hào quang gợi ý cột dọc!');
  }

  function revealKeywordR2() {
    pauseTimer(true);
    state.timer.visible = false;
    state.round2.keywordRevealed = true;
    state.round2.showQuestion = false;
    commitState('R2_REVEAL_KEYWORD', null);
    showToast('Vinh danh từ khóa dọc: TÁI SINH (Hàng 2 tự chuẩn hóa Ả → Á)!');
  }

  function revealAllR2() {
    pauseTimer(true);
    state.timer.visible = false;
    r2Rows.forEach(function (r) {
      state.round2.revealedRows[r.id] = true;
      delete state.round2.wrongRows[r.id];
    });
    state.round2.keywordRevealed = true;
    state.round2.showQuestion = false;
    commitState('R2_REVEAL_ALL', null);
    showToast('Đã mở toàn bộ 7 hàng ngang & từ khóa TÁI SINH');
  }

  function resetRound2() {
    var ok = global.confirm('Xác nhận RESET toàn bộ Phần 2 (ẩn toàn bộ 7 hàng ngang, từ khóa TÁI SINH và đặt lại đồng hồ 15s)?');
    if (!ok) return;
    state.round2 = {
      activeRowId: null,
      showQuestion: false,
      revealedRows: {},
      wrongRows: {},
      keywordRevealed: false
    };
    resetTimer('round2', false, false);
    commitState('R2_RESET', null);
    showToast('Đã Reset toàn bộ Phần 2');
  }

  /* ========================================================================
     UI RENDERING (control.html)
     ======================================================================== */

  function formatAnswerHighlightHtml(row) {
    var chars = Array.from(row.answer);
    var nonSpaceIdx = 0;
    return chars.map(function (ch) {
      if (/\s/.test(ch)) return ' ';
      var isKey = nonSpaceIdx === row.keyIndex;
      nonSpaceIdx++;
      return isKey ? '<span class="r2-key-char">' + escapeHtml(ch) + '</span>' : escapeHtml(ch);
    }).join('');
  }

  function stripR2Prefix(text) {
    var idx = text.indexOf(':');
    return idx > 0 && idx < 42 ? text.slice(idx + 1).trim() : text;
  }

  function buildStaticLists() {
    // 1..20 Quick Grid
    var qGrid = document.getElementById('r1-ctrl-qgrid');
    if (qGrid) {
      qGrid.innerHTML = data.round1.map(function (q, idx) {
        return '<button type="button" class="r1-qbtn" data-q-idx="' + idx + '" title="' + escapeHtml(q.stage) + '">' + q.id + '</button>';
      }).join('');
    }

    // 7 Rows Control List
    var r2List = document.getElementById('r2-ctrl-rows-list');
    if (r2List) {
      r2List.innerHTML = r2Rows.map(function (row) {
        return (
          '<div class="r2-row-item" data-ctrl-row="' + row.id + '">' +
            '<div class="r2-ctrl-badge">' + row.id + '</div>' +
            '<div class="r2-ctrl-qcol">' +
              '<div class="r2-ctrl-qmeta">HÀNG ' + row.id + ' • ' + row.letterCount + ' chữ cái (Giao cột dọc ô #' + (row.keyIndex + 1) + ')</div>' +
              '<div class="r2-ctrl-qsummary" title="' + escapeHtml(row.question) + '">' + escapeHtml(stripR2Prefix(row.question)) + '</div>' +
            '</div>' +
            '<div class="r2-ctrl-answer" title="Đáp án đúng (chỉ hiện trên màn điều khiển)">' +
              formatAnswerHighlightHtml(row) +
            '</div>' +
            '<div data-ctrl-status="' + row.id + '"><span class="r2-status-tag r2-status-hidden">Chưa mở</span></div>' +
            '<div class="r2-row-actions">' +
              '<button type="button" class="ctrl-btn ctrl-btn-primary" data-r2-act="select" data-row="' + row.id + '">Chọn / Hiện câu hỏi</button>' +
              '<button type="button" class="ctrl-btn ctrl-btn-success" data-r2-act="reveal" data-row="' + row.id + '">Mở đáp án</button>' +
              '<button type="button" class="ctrl-btn ctrl-btn-danger" data-r2-act="wrong" data-row="' + row.id + '">Đánh dấu sai</button>' +
              '<button type="button" class="ctrl-btn" data-r2-act="hide" data-row="' + row.id + '">Ẩn lại đáp án</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }
  }

  function renderAll() {
    renderTopbarAndScore();
    renderSceneVisibility();
    renderRound1Control();
    renderRound2Control();
    renderTimerUI();
  }

  function renderTopbarAndScore() {
    document.querySelectorAll('[data-scene-btn]').forEach(function (btn) {
      var active = btn.getAttribute('data-scene-btn') === state.activeScene;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    var muteBtn = document.getElementById('ctrl-mute-btn');
    if (muteBtn) {
      muteBtn.classList.toggle('is-muted', state.muted);
      muteBtn.textContent = state.muted ? '🔇 Âm thanh: TẮT' : '🔊 Âm thanh: BẬT';
    }
    var r2MuteBtn = document.getElementById('r2-btn-mute-sync');
    if (r2MuteBtn) {
      r2MuteBtn.textContent = state.muted ? '🔇 Âm thanh: TẮT' : '🔊 Âm thanh: BẬT';
    }

    var pill = document.getElementById('ctrl-stage-status');
    if (pill) {
      var isLive = stageConnected && (Date.now() - lastStagePongAt < 10000);
      pill.classList.toggle('status-connected', isLive);
      pill.classList.toggle('status-waiting', !isLive);
      var txt = pill.querySelector('.status-text');
      if (txt) {
        if (!isLive) txt.textContent = 'Chờ Stage';
        else if (stageAudioUnlocked) txt.textContent = 'Stage: Sẵn sàng 🔊';
        else txt.textContent = 'Stage: Đã kết nối';
      }
    }

    var teamInput = document.getElementById('ctrl-team-name');
    if (teamInput && document.activeElement !== teamInput) {
      teamInput.value = state.teamName;
    }

    var scoreInput = document.getElementById('ctrl-score-input');
    if (scoreInput && !scoreDraftFocused) {
      scoreInput.value = String(state.score);
    }

    var mini = document.getElementById('ctrl-mini-progress');
    if (mini) {
      var r1Done = Object.keys(state.round1.results || {}).length;
      var r2Done = Object.keys(state.round2.revealedRows || {}).length;
      mini.textContent = 'Phần 1: ' + r1Done + '/20 đã chốt • Phần 2: ' + r2Done + '/7 đã mở';
    }
  }

  function renderSceneVisibility() {
    document.querySelectorAll('.control-scene').forEach(function (sec) {
      sec.hidden = sec.getAttribute('data-scene') !== state.activeScene;
    });
  }

  function renderRound1Control() {
    var r1 = state.round1;
    var q = getCurrentQuestion();
    if (!q) return;

    // 1..20 Grid Statuses
    document.querySelectorAll('.r1-qbtn').forEach(function (btn) {
      var idx = Number(btn.getAttribute('data-q-idx'));
      var itemQ = data.round1[idx];
      var rec = r1.results[itemQ.id];
      btn.classList.toggle('is-current', idx === r1.currentIndex);
      btn.classList.toggle('is-correct', Boolean(rec && rec.correct));
      btn.classList.toggle('is-wrong', Boolean(rec && !rec.correct));
    });

    var prevBtn = document.getElementById('r1-btn-prev');
    var nextBtn = document.getElementById('r1-btn-next');
    if (prevBtn) prevBtn.disabled = r1.currentIndex <= 0;
    if (nextBtn) nextBtn.disabled = r1.currentIndex >= data.round1.length - 1;

    var stageLabel = document.getElementById('r1-mc-stage-label');
    var visTag = document.getElementById('r1-mc-visibility-tag');
    var mcQ = document.getElementById('r1-mc-question-text');
    var mcOpts = document.getElementById('r1-mc-options-list');
    var mcExp = document.getElementById('r1-mc-explanation-text');

    if (stageLabel) stageLabel.textContent = q.stage + ' • Câu ' + q.id + ' / ' + data.round1.length;
    if (visTag) {
      if (r1.showSummary) visTag.textContent = 'Đang chiếu Bảng Tổng Kết';
      else if (!r1.questionVisible) visTag.textContent = 'Đang ẩn câu hỏi';
      else if (r1.answerRevealed) visTag.textContent = 'Đã chốt đáp án & Dẫn giải';
      else visTag.textContent = 'Đang chiếu trên Stage';
    }
    if (mcQ) mcQ.textContent = 'Câu ' + q.id + '. ' + q.question;
    if (mcExp) mcExp.textContent = q.explanation;

    if (mcOpts) {
      mcOpts.innerHTML = q.options.map(function (optText, idx) {
        var isRight = idx === q.correctIndex;
        var isPicked = r1.selectedOption === idx;
        return (
          '<div class="r1-mc-opt' + (isRight ? ' is-right' : '') + (isPicked ? ' is-team-pick' : '') + '">' +
            '<span class="r1-mc-opt-key">' + OPTION_LABELS[idx] + '</span>' +
            '<span>' + escapeHtml(optText) + '</span>' +
            '<span class="r1-mc-opt-tags">' +
              (isPicked ? '<span class="mc-mini-tag mc-tag-pick">Đội chọn</span>' : '') +
              (isRight ? '<span class="mc-mini-tag mc-tag-correct">Đáp án đúng</span>' : '') +
            '</span>' +
          '</div>'
        );
      }).join('');
    }

    document.querySelectorAll('[data-pick-opt]').forEach(function (btn) {
      var idx = Number(btn.getAttribute('data-pick-opt'));
      btn.classList.toggle('is-picked', r1.selectedOption === idx);
      btn.disabled = r1.answerRevealed;
    });

    var clearPickBtn = document.getElementById('r1-btn-clear-pick');
    if (clearPickBtn) clearPickBtn.disabled = r1.answerRevealed || r1.selectedOption === null;

    var sumBtn = document.getElementById('r1-btn-toggle-summary');
    if (sumBtn) {
      sumBtn.textContent = r1.showSummary ? '📊 Ẩn bảng tổng kết Phần 1' : '📊 Hiện bảng tổng kết Phần 1';
    }
  }

  function renderRound2Control() {
    var r2 = state.round2;
    var solvedCount = 0;

    r2Rows.forEach(function (row) {
      var item = document.querySelector('[data-ctrl-row="' + row.id + '"]');
      var stCell = document.querySelector('[data-ctrl-status="' + row.id + '"]');
      if (!item || !stCell) return;

      var isRevealed = Boolean(r2.revealedRows[row.id]);
      var isWrong = Boolean(r2.wrongRows[row.id]) && !isRevealed;
      var isAsking = r2.activeRowId === row.id && r2.showQuestion && !r2.keywordRevealed;
      if (isRevealed) solvedCount++;

      item.classList.toggle('is-asking', isAsking);
      item.classList.toggle('is-revealed', isRevealed);
      item.classList.toggle('is-wrong', isWrong);

      if (isRevealed) {
        stCell.innerHTML = '<span class="r2-status-tag r2-status-revealed">Đã mở</span>';
      } else if (isWrong) {
        stCell.innerHTML = '<span class="r2-status-tag r2-status-wrong">Trả lời sai</span>';
      } else if (isAsking) {
        stCell.innerHTML = '<span class="r2-status-tag r2-status-asking">Đang hỏi</span>';
      } else {
        stCell.innerHTML = '<span class="r2-status-tag r2-status-hidden">Chưa mở</span>';
      }

      var hideBtn = item.querySelector('[data-r2-act="hide"]');
      if (hideBtn) hideBtn.disabled = !isRevealed && !isWrong;
    });

    var monText = document.getElementById('r2-monitor-text');
    var monPill = document.getElementById('r2-monitor-pill');
    if (monText && monPill) {
      if (r2.keywordRevealed) {
        monText.innerHTML = '<strong>ĐANG VINH DANH TỪ KHÓA TÁI SINH:</strong> 7 ô cột dọc đã lật mở (Hàng 2 chuẩn hóa Ả → Á) • ' + solvedCount + '/7 hàng đã giải.';
        monPill.textContent = '★ ' + data.round2.verticalKeyword;
      } else if (r2.activeRowId && r2.showQuestion) {
        var activeRow = getRowById(r2.activeRowId);
        if (activeRow) {
          monText.innerHTML = '<strong>ĐANG CHIẾU HÀNG ' + activeRow.id + ':</strong> ' + escapeHtml(stripR2Prefix(activeRow.question));
          monPill.textContent = 'Đáp án: ' + activeRow.answer;
        }
      } else {
        monText.textContent = 'Khung câu hỏi đang ẩn trên Stage (' + solvedCount + '/7 hàng đã mở). Bấm phím 1–7 hoặc nút "Chọn / Hiện câu hỏi".';
        monPill.textContent = 'TỪ KHÓA: ' + data.round2.verticalKeyword;
      }
    }
  }

  function renderTimerUI() {
    var sec = Math.max(0, Math.ceil(state.timer.remainingMs / 1000));
    var pct = Math.max(0, Math.min(100, (state.timer.remainingMs / DURATION_MS) * 100));
    var isUrgent = state.timer.running && sec <= 3 && sec > 0;
    var isExpired = state.timer.expired || state.timer.remainingMs <= 0;

    ['r1', 'r2'].forEach(function (prefix) {
      var scopeMatch = state.timer.scope === (prefix === 'r1' ? 'round1' : 'round2');
      var big = document.getElementById(prefix + '-ctrl-timer-big');
      var bar = document.getElementById(prefix + '-ctrl-timer-bar');
      var badge = document.getElementById(prefix + '-timer-status-badge');
      var note = document.getElementById(prefix + '-ctrl-timer-note');
      var toggleBtn = document.getElementById(prefix + '-btn-timer-toggle');
      var pauseBtn = document.getElementById(prefix + '-btn-timer-pause');
      if (!big || !bar) return;

      var displaySec = scopeMatch ? sec : 15;
      var displayPct = scopeMatch ? pct : 100;
      var showUrgent = scopeMatch && isUrgent;
      var showExpired = scopeMatch && isExpired;
      var showRunning = scopeMatch && state.timer.running;

      big.textContent = showExpired ? 'HẾT GIỜ' : displaySec + 's';
      big.classList.toggle('is-urgent', showUrgent);
      big.classList.toggle('is-expired', showExpired);

      bar.style.width = displayPct.toFixed(1) + '%';
      bar.classList.toggle('is-urgent', showUrgent || showExpired);

      if (badge) {
        badge.textContent = showExpired ? 'Hết giờ' : (showRunning ? 'Đang chạy' : (scopeMatch && state.timer.remainingMs < DURATION_MS ? 'Tạm dừng' : 'Sẵn sàng'));
      }
      if (note) {
        if (showExpired) note.textContent = 'Đã hết 15 giây và phát âm báo hết giờ trên Stage.';
        else if (showRunning) note.textContent = showUrgent ? '3 giây cuối — cảnh báo gấp trên Stage!' : 'Đang đếm ngược đồng bộ thời gian thực sang Stage.';
        else note.textContent = 'Bấm Bắt đầu hoặc phím T để chạy đếm ngược 15 giây.';
      }
      if (toggleBtn) {
        toggleBtn.textContent = showRunning ? '⏸ Tạm dừng (T)' : (showExpired ? '▶ Chạy lại 15s (T)' : '▶ Bắt đầu 15s (T)');
      }
      if (pauseBtn) {
        pauseBtn.disabled = !showRunning;
      }
    });
  }

  /* ========================================================================
     EVENT BINDINGS (Auto-Blur + Input-Safe Shortcuts + Draft-String Score)
     ======================================================================== */

  function bindAllEvents() {
    // Auto-blur EVERY button after click so Spacebar never re-triggers last clicked button
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (btn && typeof btn.blur === 'function') {
        setTimeout(function () { btn.blur(); }, 0);
      }
    }, true);

    // Topbar Scene Tabs & Standby Jump Buttons
    document.querySelectorAll('[data-scene-btn], [data-jump-scene]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-scene-btn') || btn.getAttribute('data-jump-scene');
        setScene(target);
      });
    });

    function onClick(id, fn) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    }

    onClick('ctrl-open-stage-btn', function () {
      global.open('stage.html', 'renaissance_stage_window', 'width=1280,height=720');
      showToast('Đã mở cửa sổ Stage — kéo sang màn máy chiếu và nhấn F11.');
    });

    onClick('ctrl-mute-btn', function () { setMuted(!state.muted); });
    onClick('r2-btn-mute-sync', function () { setMuted(!state.muted); });
    onClick('ctrl-test-sfx-btn', function () {
      postMessage('PLAY_SFX', { cue: 'unlock' }, true);
      showToast('Đã gửi âm thanh thử sang Stage');
    });

    // Team Name Input (Vietnamese IME safe)
    var teamInput = document.getElementById('ctrl-team-name');
    if (teamInput) {
      teamInput.addEventListener('compositionstart', function () { isComposingTeam = true; });
      teamInput.addEventListener('compositionend', function () {
        isComposingTeam = false;
        state.teamName = teamInput.value;
        commitState(null, null);
      });
      teamInput.addEventListener('input', function () {
        if (isComposingTeam) return;
        state.teamName = teamInput.value;
        commitState(null, null);
      });
    }

    // Numeric Score Input — STRICT Draft-String Buffer (Allows Backspace-to-empty, clamps only on blur/Enter!)
    var scoreInput = document.getElementById('ctrl-score-input');
    if (scoreInput) {
      scoreInput.addEventListener('focus', function () {
        scoreDraftFocused = true;
      });
      scoreInput.addEventListener('input', function () {
        // Permit empty "" and partial digits cleanly without clamping in onChange
        var cleaned = scoreInput.value.replace(/[^\d]/g, '');
        if (scoreInput.value !== cleaned) scoreInput.value = cleaned;
      });
      scoreInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          scoreInput.blur();
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          var curUp = scoreInput.value === '' ? state.score : Number(scoreInput.value);
          var nextUp = Math.min(9999, (isNaN(curUp) ? 0 : curUp) + 10);
          scoreInput.value = String(nextUp);
          state.score = nextUp;
          commitState(null, null);
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          var curDn = scoreInput.value === '' ? state.score : Number(scoreInput.value);
          var nextDn = Math.max(0, (isNaN(curDn) ? 0 : curDn) - 10);
          scoreInput.value = String(nextDn);
          state.score = nextDn;
          commitState(null, null);
        }
      });
      scoreInput.addEventListener('blur', function () {
        scoreDraftFocused = false;
        var raw = scoreInput.value.trim();
        var num = raw === '' ? 0 : Number(raw);
        setScore(isNaN(num) ? 0 : num);
      });
    }

    onClick('ctrl-score-plus', function () { setScore(state.score + 10); });
    onClick('ctrl-score-minus', function () { setScore(state.score - 10); });

    // Part 1 Events
    var qGrid = document.getElementById('r1-ctrl-qgrid');
    if (qGrid) {
      qGrid.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-q-idx]') : null;
        if (!btn) return;
        selectQuestionIndex(Number(btn.getAttribute('data-q-idx')));
      });
    }

    onClick('r1-btn-prev', function () { selectQuestionIndex(state.round1.currentIndex - 1); });
    onClick('r1-btn-next', function () { selectQuestionIndex(state.round1.currentIndex + 1); });
    onClick('r1-btn-show-q', showQuestionR1);
    onClick('r1-btn-hide-q', hideQuestionR1);
    onClick('r1-btn-clear-pick', clearPickR1);
    onClick('r1-btn-reveal-answer', revealAnswerR1);
    onClick('r1-btn-toggle-summary', toggleSummaryR1);
    onClick('r1-btn-reset', resetRound1);

    document.querySelectorAll('[data-pick-opt]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        pickOptionR1(Number(btn.getAttribute('data-pick-opt')));
      });
    });

    onClick('r1-btn-timer-toggle', function () { toggleTimer('round1'); });
    onClick('r1-btn-timer-pause', function () { pauseTimer(false); });
    onClick('r1-btn-timer-reset', function () {
      resetTimer('round1', state.round1.questionVisible && !state.round1.showSummary, true);
      showToast('Đã Reset đồng hồ 15 giây (Phần 1)');
    });

    // Part 2 Events
    var r2List = document.getElementById('r2-ctrl-rows-list');
    if (r2List) {
      r2List.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-r2-act]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-r2-act');
        var rowId = Number(btn.getAttribute('data-row'));
        if (act === 'select') selectRowR2(rowId);
        else if (act === 'reveal') revealRowR2(rowId);
        else if (act === 'wrong') markWrongRowR2(rowId);
        else if (act === 'hide') hideRowR2(rowId);
      });
    }

    onClick('r2-btn-hide-q', hideQuestionR2);
    onClick('r2-btn-pulse-col', pulseVerticalColumnR2);
    onClick('r2-btn-reveal-kw', revealKeywordR2);
    onClick('r2-btn-reveal-all', revealAllR2);
    onClick('r2-btn-reset', resetRound2);

    onClick('r2-btn-timer-toggle', function () { toggleTimer('round2'); });
    onClick('r2-btn-timer-pause', function () { pauseTimer(false); });
    onClick('r2-btn-timer-reset', function () {
      resetTimer('round2', state.round2.showQuestion && !state.round2.keywordRevealed, true);
      showToast('Đã Reset đồng hồ 15 giây (Phần 2)');
    });

    // Global Keyboard Shortcuts — STRICTLY DISABLED while typing inside <input>/<textarea>/<select>
    document.addEventListener('keydown', function (ev) {
      var target = ev.target;
      var tag = target && target.tagName ? target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) {
        return;
      }
      if (ev.ctrlKey || ev.altKey || ev.metaKey) return;

      if (state.activeScene === 'round1') {
        var k = ev.key.toLowerCase();
        if (k === 'a' || ev.key === '1') { ev.preventDefault(); pickOptionR1(0); return; }
        if (k === 'b' || ev.key === '2') { ev.preventDefault(); pickOptionR1(1); return; }
        if (k === 'c' || ev.key === '3') { ev.preventDefault(); pickOptionR1(2); return; }
        if (k === 'd' || ev.key === '4') { ev.preventDefault(); pickOptionR1(3); return; }
        if (ev.code === 'Space' || ev.key === ' ') { ev.preventDefault(); revealAnswerR1(); return; }
        if (k === 't') { ev.preventDefault(); toggleTimer('round1'); return; }
        if (ev.key === 'ArrowRight') { ev.preventDefault(); selectQuestionIndex(state.round1.currentIndex + 1); return; }
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); selectQuestionIndex(state.round1.currentIndex - 1); return; }
      } else if (state.activeScene === 'round2') {
        var k2 = ev.key.toLowerCase();
        if (ev.key >= '1' && ev.key <= '7') { ev.preventDefault(); selectRowR2(Number(ev.key)); return; }
        if (ev.code === 'Space' || ev.key === ' ') {
          ev.preventDefault();
          if (state.round2.activeRowId) revealRowR2(state.round2.activeRowId);
          else showToast('Chọn 1 hàng ngang (1–7) trước khi nhấn Space.');
          return;
        }
        if (k2 === 't') { ev.preventDefault(); toggleTimer('round2'); return; }
        if (k2 === 'h') { ev.preventDefault(); hideQuestionR2(); return; }
      }
    });
  }

  function setupChannel() {
    if (typeof global.BroadcastChannel === 'function') {
      try {
        channel = new global.BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = function (ev) {
          var msg = ev && ev.data;
          if (!msg || msg.sender === 'control') return;
          if (msg.type === 'STAGE_HELLO' || msg.type === 'STAGE_PONG') {
            stageConnected = true;
            lastStagePongAt = Date.now();
            if (msg.payload && typeof msg.payload.audioUnlocked === 'boolean') {
              stageAudioUnlocked = msg.payload.audioUnlocked;
            }
            renderTopbarAndScore();
            if (msg.type === 'STAGE_HELLO') {
              postMessage('SYNC_STATE', state, false);
              broadcastTimerTick(null);
            }
          } else if (msg.type === 'STAGE_AUDIO_UNLOCKED') {
            stageConnected = true;
            stageAudioUnlocked = true;
            lastStagePongAt = Date.now();
            renderTopbarAndScore();
            showToast('Sân khấu đã mở khóa âm thanh!');
          }
        };
      } catch (_err) {
        channel = null;
      }
    }

    setInterval(function () {
      postMessage('CONTROL_PING', null, false);
      renderTopbarAndScore();
    }, 3000);
  }

  function initControl() {
    if (!data) return;
    r2Rows = data.round2.rows.map(function (r) {
      return Object.assign({}, r, { id: Number(r.id), keyIndex: Number(r.keyIndex) });
    });

    hydrateFromStorage();
    buildStaticLists();
    setupChannel();
    bindAllEvents();
    renderAll();

    // Persist initial snapshot & push to Stage if already open
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_e) {}
    postMessage('SYNC_STATE', state, false);
    postMessage('CONTROL_PING', null, false);
  }

  global.addEventListener('DOMContentLoaded', initControl);
})(window);
