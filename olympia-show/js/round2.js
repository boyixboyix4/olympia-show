/* ==========================================================================
   OLYMPIA SHOW — ROUND 2 MODULE: Ô CHỮ PHỤC HƯNG (7 ROWS -> "TÁI SINH")
   Integrated cleanly into OlympiaCore ('olympia_show_channel')
   ========================================================================== */

(function (global) {
  'use strict';

  if (!global.OlympiaCore) return;

  var ROUND_ID = 'round2';
  var DURATION_SEC = 15;
  var FLIP_STEP_MS = 85;

  var core = null;
  var role = null;
  var stageContainer = null;
  var controlContainer = null;

  var dataset = null;
  var dataSourceLabel = 'js/round2-data.js';
  var layoutInfo = { maxLeft: 0, totalColumns: 12, rows: [] };

  // Persistent Round 2 state stored in OlympiaCore.state.rounds.round2
  // (Timer ticks are NEVER persisted to localStorage every second!)
  function createDefaultRoundState() {
    return {
      activeRowId: null,
      showQuestion: false,
      revealedRows: {}, // { "1": true, ... }
      keywordRevealed: false,
      lastAction: null // { type, rowId, seq }
    };
  }

  var r2State = createDefaultRoundState();
  var prevStageSnapshot = null;

  // Authoritative 15-second master timer (runs strictly on control.html)
  var timer = {
    durationMs: DURATION_SEC * 1000,
    remainingMs: DURATION_SEC * 1000,
    running: false,
    expired: false,
    visibleOnStage: false,
    intervalId: null,
    lastTickWholeSec: DURATION_SEC,
    endAt: 0
  };

  // Stage-side display copy of timer received from control.html
  var stageTimer = {
    remainingMs: DURATION_SEC * 1000,
    remainingSec: DURATION_SEC,
    running: false,
    expired: false,
    visible: false
  };

  var stageAudioTimers = [];

  function clearStageAudioTimers() {
    stageAudioTimers.forEach(function (tid) {
      clearTimeout(tid);
    });
    stageAudioTimers = [];
  }

  function normalizeDataset(raw) {
    var source = raw && Array.isArray(raw.rows) && raw.rows.length > 0 ? raw : global.ROUND2_DATA;
    var rows = source.rows.map(function (row) {
      var cleanNoSpace = String(row.answerNoSpace || '').normalize('NFC').replace(/\s+/g, '');
      var chars = Array.from(cleanNoSpace);
      return {
        id: Number(row.id),
        letterCount: Number(row.letterCount || chars.length),
        question: String(row.question || '').normalize('NFC'),
        answer: String(row.answer || '').normalize('NFC'),
        answerNoSpace: cleanNoSpace,
        chars: chars,
        keyIndex: Number(row.keyIndex)
      };
    });

    var maxLeft = 0;
    rows.forEach(function (r) {
      if (r.keyIndex > maxLeft) maxLeft = r.keyIndex;
    });

    var totalColumns = 0;
    var computedRows = rows.map(function (r) {
      var leftOffset = maxLeft - r.keyIndex;
      var rightEdge = leftOffset + r.chars.length;
      if (rightEdge > totalColumns) totalColumns = rightEdge;
      return Object.assign({}, r, { leftOffset: leftOffset });
    });

    dataset = {
      roundTitle: String(source.roundTitle || 'Ô chữ Phục Hưng').normalize('NFC'),
      verticalKeyword: String(source.verticalKeyword || 'TÁI SINH').normalize('NFC'),
      rows: computedRows
    };

    layoutInfo = {
      maxLeft: maxLeft,
      totalColumns: totalColumns,
      rows: computedRows
    };
  }

  function loadRound2Data(callback) {
    // Prefer data/round2.json when served over HTTP(S), fallback cleanly to window.ROUND2_DATA offline
    var isHttp = global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:');
    if (isHttp && typeof global.fetch === 'function') {
      global.fetch('data/round2.json', { cache: 'no-store' })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (json) {
          dataSourceLabel = 'data/round2.json';
          normalizeDataset(json);
          callback();
        })
        .catch(function () {
          dataSourceLabel = 'js/round2-data.js (fallback)';
          normalizeDataset(global.ROUND2_DATA);
          callback();
        });
    } else {
      dataSourceLabel = 'js/round2-data.js (file://)';
      normalizeDataset(global.ROUND2_DATA);
      callback();
    }
  }

  function hydrateState(incoming) {
    var base = createDefaultRoundState();
    if (!incoming || typeof incoming !== 'object') return base;
    base.activeRowId = typeof incoming.activeRowId === 'number' ? incoming.activeRowId : null;
    base.showQuestion = Boolean(incoming.showQuestion);
    base.revealedRows = incoming.revealedRows && typeof incoming.revealedRows === 'object'
      ? Object.assign({}, incoming.revealedRows)
      : {};
    base.keywordRevealed = Boolean(incoming.keywordRevealed);
    base.lastAction = incoming.lastAction || null;
    return base;
  }

  function commitRoundState(nextState) {
    r2State = nextState;
    core.updateRoundState(ROUND_ID, r2State);
  }

  function nextActionMeta(type, rowId) {
    var prevSeq = r2State.lastAction && typeof r2State.lastAction.seq === 'number' ? r2State.lastAction.seq : 0;
    return { type: type, rowId: rowId || null, seq: prevSeq + 1 };
  }

  function getRowById(id) {
    if (!dataset) return null;
    for (var i = 0; i < dataset.rows.length; i++) {
      if (dataset.rows[i].id === id) return dataset.rows[i];
    }
    return null;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatQuestionMarkup(questionText) {
    var idx = questionText.indexOf(':');
    if (idx > 0 && idx < 42) {
      var prefix = questionText.slice(0, idx + 1);
      var body = questionText.slice(idx + 1);
      return '<span class="r2-question-prefix">' + escapeHtml(prefix) + '</span>' + escapeHtml(body);
    }
    return escapeHtml(questionText);
  }

  function formatControlAnswerHtml(row) {
    // Highlight the exact keyIndex character inside row.answer (skipping spaces when counting)
    var chars = Array.from(row.answer);
    var nonSpaceIdx = 0;
    return chars.map(function (ch) {
      if (/\s/.test(ch)) {
        return ' ';
      }
      var isKey = nonSpaceIdx === row.keyIndex;
      nonSpaceIdx++;
      if (isKey) {
        return '<span class="r2-key-char">' + escapeHtml(ch) + '</span>';
      }
      return escapeHtml(ch);
    }).join('');
  }

  function stripQuestionPrefix(questionText) {
    var idx = questionText.indexOf(':');
    return idx > 0 && idx < 42 ? questionText.slice(idx + 1).trim() : questionText;
  }

  /* ========================================================================
     STAGE RENDERING & ANIMATIONS (stage.html)
     ======================================================================== */

  function buildStageDOM() {
    if (!stageContainer || !dataset) return;

    var gridTilesHtml = '';
    dataset.rows.forEach(function (row, rowIdx) {
      var gridRow = rowIdx + 1;

      // Column 1: Fixed Far-Left Diamond Badge (strictly straight vertical column 1..7)
      gridTilesHtml +=
        '<div class="r2-badge-cell" data-badge-row="' + row.id + '" style="grid-column: 1; grid-row: ' + gridRow + ';">' +
          '<div class="r2-diamond"><span class="r2-badge-num">' + row.id + '</span></div>' +
        '</div>';

      // Tiles placed at grid-column = 3 + leftOffset + charIndex (col 2 is clean spacer)
      row.chars.forEach(function (ch, charIdx) {
        var gridCol = 3 + row.leftOffset + charIdx;
        var isKey = charIdx === row.keyIndex;
        gridTilesHtml +=
          '<div class="r2-tile' + (isKey ? ' is-key' : '') + '"' +
            ' data-row-id="' + row.id + '"' +
            ' data-char-idx="' + charIdx + '"' +
            ' data-key-tile="' + (isKey ? 'true' : 'false') + '"' +
            ' style="grid-column: ' + gridCol + '; grid-row: ' + gridRow + ';">' +
            '<div class="r2-tile-inner">' +
              '<div class="r2-tile-face r2-tile-front" aria-hidden="true"></div>' +
              '<div class="r2-tile-face r2-tile-back">' +
                '<span class="r2-tile-letter">' + escapeHtml(ch) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>';
      });
    });

    stageContainer.innerHTML =
      '<div class="r2-stage">' +
        '<div class="r2-bg-layer" aria-hidden="true"></div>' +
        '<div class="r2-vignette" aria-hidden="true"></div>' +

        '<div class="r2-board-zone">' +
          '<div class="r2-grid" id="r2-stage-grid" style="--r2-cols: ' + layoutInfo.totalColumns + ';">' +
            gridTilesHtml +
          '</div>' +
        '</div>' +

        '<div class="r2-bottom-zone">' +
          '<div class="r2-question-plaque" id="r2-stage-plaque">' +
            '<div class="r2-timer-dock" id="r2-stage-timer-dock">' +
              '<div class="r2-timer-track"><div class="r2-timer-fill" id="r2-stage-timer-fill"></div></div>' +
              '<div class="r2-timer-value" id="r2-stage-timer-value">15s</div>' +
            '</div>' +
            '<p class="r2-question-text" id="r2-stage-question-text"></p>' +
          '</div>' +

          '<div class="r2-victory-banner" id="r2-stage-victory-banner">' +
            '<div class="r2-victory-eyebrow">✦ TỪ KHÓA LỊCH SỬ THỜI KÌ PHỤC HƯNG ✦</div>' +
            '<h2 class="r2-victory-keyword">' + escapeHtml(dataset.verticalKeyword) + '</h2>' +
            '<p class="r2-victory-sub">Renaissance — Sự hồi sinh rực rỡ của tri thức, nghệ thuật và vẻ đẹp con người</p>' +
          '</div>' +
        '</div>' +
      '</div>';

    renderStageState(r2State, true);
    renderStageTimer();
  }

  function renderStageState(nextState, isInitial) {
    if (!stageContainer || !dataset) return;
    var grid = document.getElementById('r2-stage-grid');
    if (!grid) return;

    var prev = prevStageSnapshot;
    var action = nextState.lastAction;
    var isNewAction = Boolean(!isInitial && action && (!prev || !prev.lastAction || prev.lastAction.seq !== action.seq));

    if (isNewAction) {
      clearStageAudioTimers();
    }

    // 1. Update Diamond Badges
    dataset.rows.forEach(function (row) {
      var badge = grid.querySelector('[data-badge-row="' + row.id + '"]');
      if (!badge) return;
      var isActive = nextState.activeRowId === row.id && nextState.showQuestion && !nextState.keywordRevealed;
      var isSolved = Boolean(nextState.revealedRows[row.id]);
      badge.classList.toggle('is-active', isActive);
      badge.classList.toggle('is-solved', isSolved);
    });

    // 2. Update Tiles with exact rule:
    // Tile is revealed iff row is revealed OR (keywordRevealed && isKeyTile)
    dataset.rows.forEach(function (row, rowIdx) {
      var rowSolved = Boolean(nextState.revealedRows[row.id]);
      var rowWasSolved = prev ? Boolean(prev.revealedRows[row.id]) : false;
      var rowActive = nextState.activeRowId === row.id && nextState.showQuestion && !nextState.keywordRevealed;

      row.chars.forEach(function (_ch, charIdx) {
        var tile = grid.querySelector('.r2-tile[data-row-id="' + row.id + '"][data-char-idx="' + charIdx + '"]');
        if (!tile) return;

        var isKey = charIdx === row.keyIndex;
        var shouldFlip = rowSolved || (nextState.keywordRevealed && isKey);
        var wasFlipped = prev ? (rowWasSolved || (prev.keywordRevealed && isKey)) : false;

        tile.classList.toggle('is-row-active', rowActive);
        tile.classList.toggle('is-keyword-crowned', Boolean(nextState.keywordRevealed && isKey));

        // Compute staggered delay only when freshly revealing
        var delayMs = 0;
        if (shouldFlip && !wasFlipped && !isInitial) {
          if (action && action.type === 'REVEAL_ROW' && action.rowId === row.id) {
            delayMs = charIdx * FLIP_STEP_MS;
          } else if (action && action.type === 'REVEAL_KEYWORD' && isKey) {
            delayMs = rowIdx * 120;
          } else if (action && action.type === 'REVEAL_ALL') {
            delayMs = rowIdx * 95 + charIdx * 35;
          }
        }
        tile.style.setProperty('--flip-delay', delayMs + 'ms');
        tile.classList.toggle('is-flipped', shouldFlip);
      });
    });

    // 3. Synchronized Web Audio cues on Stage for fresh actions
    if (isNewAction && global.OlympiaAudio) {
      if (action.type === 'SELECT_ROW') {
        global.OlympiaAudio.play('selectRow');
      } else if (action.type === 'REVEAL_ROW' && action.rowId) {
        var targetRow = getRowById(action.rowId);
        if (targetRow) {
          targetRow.chars.forEach(function (_c, idx) {
            var isKey = idx === targetRow.keyIndex;
            stageAudioTimers.push(setTimeout(function () {
              global.OlympiaAudio.playLetterFlip(idx, isKey);
            }, idx * FLIP_STEP_MS));
          });
          stageAudioTimers.push(setTimeout(function () {
            global.OlympiaAudio.play('rowSolved');
          }, targetRow.chars.length * FLIP_STEP_MS + 140));
        }
      } else if (action.type === 'REVEAL_KEYWORD') {
        dataset.rows.forEach(function (_r, idx) {
          stageAudioTimers.push(setTimeout(function () {
            global.OlympiaAudio.playLetterFlip(idx, true);
          }, idx * 120));
        });
        stageAudioTimers.push(setTimeout(function () {
          global.OlympiaAudio.play('keywordVictory');
        }, dataset.rows.length * 120 + 100));
      } else if (action.type === 'REVEAL_ALL') {
        global.OlympiaAudio.play('keywordVictory');
      } else if (action.type === 'HIDE_ROW' || action.type === 'HIDE_QUESTION' || action.type === 'RESET_ALL') {
        global.OlympiaAudio.play('hide');
      }
    }

    // 4. Question Plaque vs Victory Banner
    var plaque = document.getElementById('r2-stage-plaque');
    var qTextEl = document.getElementById('r2-stage-question-text');
    var victoryEl = document.getElementById('r2-stage-victory-banner');

    if (nextState.keywordRevealed) {
      if (plaque) plaque.classList.remove('is-visible');
      if (victoryEl) victoryEl.classList.add('is-visible');
    } else {
      if (victoryEl) victoryEl.classList.remove('is-visible');
      var activeRow = nextState.activeRowId ? getRowById(nextState.activeRowId) : null;
      if (plaque && qTextEl && activeRow && nextState.showQuestion) {
        qTextEl.innerHTML = formatQuestionMarkup(activeRow.question);
        plaque.classList.add('is-visible');
      } else if (plaque) {
        plaque.classList.remove('is-visible');
      }
    }

    prevStageSnapshot = {
      activeRowId: nextState.activeRowId,
      showQuestion: nextState.showQuestion,
      revealedRows: Object.assign({}, nextState.revealedRows),
      keywordRevealed: nextState.keywordRevealed,
      lastAction: nextState.lastAction ? Object.assign({}, nextState.lastAction) : null
    };
  }

  function renderStageTimer() {
    var dock = document.getElementById('r2-stage-timer-dock');
    var fill = document.getElementById('r2-stage-timer-fill');
    var val = document.getElementById('r2-stage-timer-value');
    if (!dock || !fill || !val) return;

    var shouldShow = stageTimer.visible && r2State.showQuestion && !r2State.keywordRevealed;
    dock.classList.toggle('is-shown', shouldShow);

    var pct = Math.max(0, Math.min(100, (stageTimer.remainingMs / (DURATION_SEC * 1000)) * 100));
    fill.style.width = pct.toFixed(1) + '%';

    var sec = Math.max(0, Math.ceil(stageTimer.remainingMs / 1000));
    var isUrgent = stageTimer.running && sec <= 3 && sec > 0;
    var isExpired = stageTimer.expired || stageTimer.remainingMs <= 0;

    dock.classList.toggle('is-urgent', isUrgent);
    dock.classList.toggle('is-expired', isExpired);
    val.textContent = isExpired ? 'HẾT GIỜ' : sec + 's';
  }

  function triggerStageColumnPulse() {
    var grid = document.getElementById('r2-stage-grid');
    if (!grid) return;

    var keyTiles = grid.querySelectorAll('.r2-tile.is-key');
    keyTiles.forEach(function (tile, idx) {
      tile.classList.remove('is-col-pulse');
      tile.style.setProperty('--pulse-delay', idx * 90 + 'ms');
      // Force reflow to restart CSS keyframe animation cleanly
      void tile.offsetWidth;
      tile.classList.add('is-col-pulse');
    });

    if (global.OlympiaAudio) {
      global.OlympiaAudio.play('highlightColumn');
    }

    setTimeout(function () {
      keyTiles.forEach(function (tile) {
        tile.classList.remove('is-col-pulse');
      });
    }, 3400);
  }

  /* ========================================================================
     CONTROL CONSOLE & MASTER 15s TIMER (control.html)
     ======================================================================== */

  function stopMasterTimerInterval() {
    if (timer.intervalId) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
    }
  }

  function broadcastTimerState(sfxCue) {
    var sec = Math.max(0, Math.ceil(timer.remainingMs / 1000));
    core.sendModuleEvent(ROUND_ID, 'ROUND2_TIMER_SYNC', {
      remainingMs: timer.remainingMs,
      remainingSec: sec,
      running: timer.running,
      expired: timer.expired,
      visible: timer.visibleOnStage,
      sfxCue: sfxCue || null
    }, false);
    renderControlTimerUI();
  }

  function startMasterTimer() {
    if (timer.remainingMs <= 0) {
      timer.remainingMs = timer.durationMs;
      timer.expired = false;
      timer.lastTickWholeSec = DURATION_SEC;
    }
    if (timer.running) return;

    timer.running = true;
    timer.expired = false;
    timer.visibleOnStage = true;
    timer.endAt = Date.now() + timer.remainingMs;
    timer.lastTickWholeSec = Math.ceil(timer.remainingMs / 1000);

    broadcastTimerState(timer.lastTickWholeSec <= 3 ? 'tickUrgent' : 'tick');

    stopMasterTimerInterval();
    timer.intervalId = setInterval(function () {
      var left = Math.max(0, timer.endAt - Date.now());
      timer.remainingMs = left;
      var wholeSec = Math.ceil(left / 1000);

      if (left <= 0) {
        stopMasterTimerInterval();
        timer.running = false;
        timer.expired = true;
        timer.remainingMs = 0;
        timer.lastTickWholeSec = 0;
        broadcastTimerState('timeout');
        core.showToast('Hết 15 giây!');
        return;
      }

      if (wholeSec !== timer.lastTickWholeSec) {
        timer.lastTickWholeSec = wholeSec;
        broadcastTimerState(wholeSec <= 3 ? 'tickUrgent' : 'tick');
      } else {
        // Smooth local bar update on control & smooth sync on stage
        broadcastTimerState(null);
      }
    }, 150);
  }

  function pauseMasterTimer() {
    if (!timer.running) return;
    stopMasterTimerInterval();
    timer.remainingMs = Math.max(0, timer.endAt - Date.now());
    timer.running = false;
    broadcastTimerState(null);
  }

  function toggleMasterTimer() {
    if (timer.running) {
      pauseMasterTimer();
    } else {
      startMasterTimer();
    }
  }

  function resetMasterTimer(keepVisible) {
    stopMasterTimerInterval();
    timer.running = false;
    timer.expired = false;
    timer.remainingMs = timer.durationMs;
    timer.lastTickWholeSec = DURATION_SEC;
    timer.visibleOnStage = Boolean(keepVisible);
    broadcastTimerState(null);
  }

  // Round 2 MC Actions
  function selectRow(rowId) {
    var row = getRowById(rowId);
    if (!row) return;

    // Reset 15s timer ready for the newly selected row
    resetMasterTimer(true);

    var next = hydrateState(r2State);
    next.activeRowId = row.id;
    next.showQuestion = true;
    next.keywordRevealed = false;
    next.lastAction = nextActionMeta('SELECT_ROW', row.id);
    commitRoundState(next);
    core.showToast('Đang hỏi Hàng ' + row.id + ' (' + row.letterCount + ' chữ cái)');
  }

  function revealRow(rowId) {
    var row = getRowById(rowId);
    if (!row) return;

    // Pause timer automatically when revealing answer
    if (timer.running) pauseMasterTimer();

    var next = hydrateState(r2State);
    next.activeRowId = row.id;
    next.revealedRows[row.id] = true;
    next.lastAction = nextActionMeta('REVEAL_ROW', row.id);
    commitRoundState(next);
    core.showToast('Đã mở đáp án Hàng ' + row.id + ': ' + row.answer);
  }

  function hideRow(rowId) {
    var row = getRowById(rowId);
    if (!row) return;

    var next = hydrateState(r2State);
    delete next.revealedRows[row.id];
    next.lastAction = nextActionMeta('HIDE_ROW', row.id);
    commitRoundState(next);
    core.showToast('Đã ẩn lại đáp án Hàng ' + row.id);
  }

  function hideQuestionPanel() {
    pauseMasterTimer();
    timer.visibleOnStage = false;
    broadcastTimerState(null);

    var next = hydrateState(r2State);
    next.showQuestion = false;
    next.keywordRevealed = false;
    next.lastAction = nextActionMeta('HIDE_QUESTION', null);
    commitRoundState(next);
    core.showToast('Đã ẩn khung câu hỏi trên Stage');
  }

  function highlightVerticalColumn() {
    core.sendModuleEvent(ROUND_ID, 'ROUND2_PULSE_COLUMN', {}, true);
    core.showToast('Đã chạy hiệu ứng hào quang gợi ý cột dọc!');
  }

  function revealVerticalKeyword() {
    pauseMasterTimer();
    timer.visibleOnStage = false;
    broadcastTimerState(null);

    // STRICT RULE: Only flip the 7 vertical cells at keyIndex (do NOT mark unsolved rows as revealed!)
    var next = hydrateState(r2State);
    next.keywordRevealed = true;
    next.showQuestion = false;
    next.lastAction = nextActionMeta('REVEAL_KEYWORD', null);
    commitRoundState(next);
    core.showToast('Vinh danh từ khóa dọc: ' + dataset.verticalKeyword + '!');
  }

  function revealAllAnswers() {
    pauseMasterTimer();
    timer.visibleOnStage = false;
    broadcastTimerState(null);

    var next = hydrateState(r2State);
    dataset.rows.forEach(function (r) {
      next.revealedRows[r.id] = true;
    });
    next.keywordRevealed = true;
    next.showQuestion = false;
    next.lastAction = nextActionMeta('REVEAL_ALL', null);
    commitRoundState(next);
    core.showToast('Đã mở toàn bộ 7 hàng ngang & từ khóa TÁI SINH');
  }

  function resetAllRound2() {
    var ok = global.confirm('Xác nhận RESET toàn bộ Phần 2 (ẩn toàn bộ 7 hàng ngang, từ khóa TÁI SINH và đặt lại đồng hồ 15s)?');
    if (!ok) return;

    resetMasterTimer(false);
    var next = createDefaultRoundState();
    next.lastAction = nextActionMeta('RESET_ALL', null);
    commitRoundState(next);
    core.showToast('Đã Reset ẩn tất cả ô chữ Phần 2');
  }

  function buildControlDOM() {
    if (!controlContainer || !dataset) return;

    var rowsHtml = dataset.rows.map(function (row) {
      return (
        '<div class="r2-row-item" data-ctrl-row="' + row.id + '">' +
          '<div class="r2-ctrl-badge">' + row.id + '</div>' +
          '<div class="r2-ctrl-qcol">' +
            '<div class="r2-ctrl-qmeta">HÀNG ' + row.id + ' • ' + row.letterCount + ' chữ cái (Ô từ khóa #' + (row.keyIndex + 1) + ')</div>' +
            '<div class="r2-ctrl-qsummary" title="' + escapeHtml(row.question) + '">' + escapeHtml(stripQuestionPrefix(row.question)) + '</div>' +
          '</div>' +
          '<div class="r2-ctrl-answer" title="Đáp án đúng (chỉ hiện trên màn điều khiển)">' +
            formatControlAnswerHtml(row) +
          '</div>' +
          '<div class="r2-status-cell" data-ctrl-status="' + row.id + '">' +
            '<span class="r2-status-tag r2-status-hidden">Chưa mở</span>' +
          '</div>' +
          '<div class="r2-row-actions">' +
            '<button type="button" class="ctrl-btn ctrl-btn-primary" data-act="select" data-row="' + row.id + '">Chọn / Hiện câu hỏi</button>' +
            '<button type="button" class="ctrl-btn ctrl-btn-success" data-act="reveal" data-row="' + row.id + '">Hiện đáp án</button>' +
            '<button type="button" class="ctrl-btn" data-act="hide" data-row="' + row.id + '">Ẩn lại đáp án</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    controlContainer.innerHTML =
      '<div class="r2-ctrl-layout">' +
        '<div class="r2-ctrl-header-grid">' +
          /* Global Tools Card */
          '<section class="r2-card">' +
            '<div class="r2-card-title-row">' +
              '<h2 class="r2-card-title">Phần 2: ' + escapeHtml(dataset.roundTitle) + ' • Từ khóa: ' + escapeHtml(dataset.verticalKeyword) + '</h2>' +
              '<span class="r2-source-badge" id="r2-data-source-badge">Nguồn: ' + escapeHtml(dataSourceLabel) + '</span>' +
            '</div>' +
            '<div class="r2-toolbar">' +
              '<button type="button" class="ctrl-btn" id="r2-btn-hide-q">Ẩn khung câu hỏi (H)</button>' +
              '<button type="button" class="ctrl-btn ctrl-btn-warn" id="r2-btn-pulse-col">✦ Nhấn mạnh cột dọc</button>' +
              '<button type="button" class="ctrl-btn ctrl-btn-gold" id="r2-btn-reveal-kw">★ Mở từ khóa TÁI SINH</button>' +
              '<button type="button" class="ctrl-btn ctrl-btn-success" id="r2-btn-reveal-all">Mở toàn bộ đáp án</button>' +
              '<button type="button" class="ctrl-btn ctrl-btn-danger" id="r2-btn-reset-all">Reset ẩn tất cả</button>' +
              '<button type="button" class="ctrl-btn" id="r2-btn-mute-sync">🔊 Bật/Tắt âm thanh</button>' +
            '</div>' +
            '<div class="r2-shortcuts-bar">' +
              '<span><strong>Phím tắt nhanh:</strong></span>' +
              '<span><kbd>1</kbd>–<kbd>7</kbd> Chọn hàng</span>' +
              '<span><kbd>Space</kbd> Hiện đáp án hàng đang chọn</span>' +
              '<span><kbd>T</kbd> Bật/Tắt đồng hồ 15s</span>' +
              '<span><kbd>H</kbd> Ẩn khung câu hỏi</span>' +
            '</div>' +
          '</section>' +

          /* Master 15s Countdown Card */
          '<section class="r2-card r2-timer-card">' +
            '<div class="r2-card-title-row">' +
              '<h2 class="r2-card-title">Đồng hồ 15 giây (Nguồn chuẩn → Stage)</h2>' +
              '<span class="r2-source-badge" id="r2-timer-badge">Sẵn sàng</span>' +
            '</div>' +
            '<div class="r2-timer-display-row">' +
              '<div class="r2-timer-big" id="r2-ctrl-timer-big">15s</div>' +
              '<div class="r2-timer-meta">' +
                '<div class="r2-timer-progress-wrap">' +
                  '<div class="r2-timer-progress-bar" id="r2-ctrl-timer-bar"></div>' +
                '</div>' +
                '<div class="r2-timer-status-text" id="r2-ctrl-timer-note">Bấm Bắt đầu hoặc phím T để chạy đếm ngược 15 giây.</div>' +
              '</div>' +
            '</div>' +
            '<div class="r2-timer-actions">' +
              '<button type="button" class="ctrl-btn ctrl-btn-gold" id="r2-btn-timer-toggle">▶ Bắt đầu 15s (T)</button>' +
              '<button type="button" class="ctrl-btn" id="r2-btn-timer-pause">⏸ Tạm dừng</button>' +
              '<button type="button" class="ctrl-btn" id="r2-btn-timer-reset">↺ Reset 15s</button>' +
            '</div>' +
          '</section>' +
        '</div>' +

        /* Live Active Question & Answer Monitor */
        '<div class="r2-active-preview" id="r2-active-preview">' +
          '<div class="r2-active-preview-text" id="r2-active-preview-text">Trạng thái khởi đầu: Chưa chọn hàng ngang nào. Khán giả đang nhìn toàn bộ lưới 7 hàng ẩn sạch đẹp.</div>' +
          '<div class="r2-active-answer-pill" id="r2-active-answer-pill">TỪ KHÓA: TÁI SINH</div>' +
        '</div>' +

        /* 7 Horizontal Rows Control Table */
        '<section class="r2-rows-list" id="r2-rows-list">' +
          rowsHtml +
        '</section>' +
      '</div>';

    bindControlEvents();
    renderControlStateUI(r2State);
    renderControlTimerUI();
  }

  function bindControlEvents() {
    if (!controlContainer) return;

    var rowsList = document.getElementById('r2-rows-list');
    if (rowsList) {
      rowsList.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('button[data-act]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-act');
        var rowId = Number(btn.getAttribute('data-row'));
        if (act === 'select') selectRow(rowId);
        else if (act === 'reveal') revealRow(rowId);
        else if (act === 'hide') hideRow(rowId);
        btn.blur();
      });
    }

    function bindBtn(id, fn) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', function () {
        fn();
        el.blur();
      });
    }

    bindBtn('r2-btn-hide-q', hideQuestionPanel);
    bindBtn('r2-btn-pulse-col', highlightVerticalColumn);
    bindBtn('r2-btn-reveal-kw', revealVerticalKeyword);
    bindBtn('r2-btn-reveal-all', revealAllAnswers);
    bindBtn('r2-btn-reset-all', resetAllRound2);
    bindBtn('r2-btn-mute-sync', function () {
      var nextMuted = !core.getState().muted;
      core.setMuted(nextMuted);
      core.showToast(nextMuted ? 'Đã TẮT toàn bộ âm thanh Stage' : 'Đã BẬT âm thanh Stage');
    });

    bindBtn('r2-btn-timer-toggle', toggleMasterTimer);
    bindBtn('r2-btn-timer-pause', pauseMasterTimer);
    bindBtn('r2-btn-timer-reset', function () {
      resetMasterTimer(Boolean(r2State.showQuestion));
      core.showToast('Đã đặt lại đồng hồ 15 giây');
    });
  }

  function renderControlStateUI(stateObj) {
    if (!controlContainer || !dataset) return;

    var solvedCount = 0;
    dataset.rows.forEach(function (row) {
      var itemEl = controlContainer.querySelector('[data-ctrl-row="' + row.id + '"]');
      var statusCell = controlContainer.querySelector('[data-ctrl-status="' + row.id + '"]');
      if (!itemEl || !statusCell) return;

      var isRevealed = Boolean(stateObj.revealedRows[row.id]);
      var isAsking = stateObj.activeRowId === row.id && stateObj.showQuestion && !stateObj.keywordRevealed;
      if (isRevealed) solvedCount++;

      itemEl.classList.toggle('is-asking', isAsking);
      itemEl.classList.toggle('is-revealed', isRevealed);

      if (isRevealed) {
        statusCell.innerHTML = '<span class="r2-status-tag r2-status-revealed">Đã mở</span>';
      } else if (isAsking) {
        statusCell.innerHTML = '<span class="r2-status-tag r2-status-asking">Đang hỏi</span>';
      } else {
        statusCell.innerHTML = '<span class="r2-status-tag r2-status-hidden">Chưa mở</span>';
      }

      var hideBtn = itemEl.querySelector('button[data-act="hide"]');
      if (hideBtn) {
        hideBtn.disabled = !isRevealed;
      }
    });

    // Update Active Preview Strip
    var previewText = document.getElementById('r2-active-preview-text');
    var answerPill = document.getElementById('r2-active-answer-pill');
    if (previewText && answerPill) {
      if (stateObj.keywordRevealed) {
        previewText.innerHTML = '<strong>ĐANG VINH DANH TỪ KHÓA DỌC:</strong> 7 ô chữ thuộc cột dọc đã lật mở (' + solvedCount + '/7 hàng ngang đã giải).';
        answerPill.textContent = '★ ' + dataset.verticalKeyword;
      } else if (stateObj.activeRowId && stateObj.showQuestion) {
        var activeRow = getRowById(stateObj.activeRowId);
        if (activeRow) {
          previewText.innerHTML = '<strong>ĐANG CHIẾU HÀNG ' + activeRow.id + ':</strong> ' + escapeHtml(stripQuestionPrefix(activeRow.question));
          answerPill.textContent = 'Đáp án: ' + activeRow.answer;
        }
      } else {
        previewText.textContent = 'Khung câu hỏi đang ẩn trên Stage (' + solvedCount + '/7 hàng đã mở). Bấm phím 1–7 hoặc nút "Chọn / Hiện câu hỏi" để bắt đầu.';
        answerPill.textContent = 'TỪ KHÓA: ' + dataset.verticalKeyword;
      }
    }

    // Update Mute Sync button label
    var muteSyncBtn = document.getElementById('r2-btn-mute-sync');
    if (muteSyncBtn && core) {
      var muted = core.getState().muted;
      muteSyncBtn.textContent = muted ? '🔇 Âm thanh: ĐANG TẮT' : '🔊 Âm thanh: ĐANG BẬT';
    }
  }

  function renderControlTimerUI() {
    var big = document.getElementById('r2-ctrl-timer-big');
    var bar = document.getElementById('r2-ctrl-timer-bar');
    var badge = document.getElementById('r2-timer-badge');
    var note = document.getElementById('r2-ctrl-timer-note');
    var toggleBtn = document.getElementById('r2-btn-timer-toggle');
    var pauseBtn = document.getElementById('r2-btn-timer-pause');
    if (!big || !bar) return;

    var sec = Math.max(0, Math.ceil(timer.remainingMs / 1000));
    var pct = Math.max(0, Math.min(100, (timer.remainingMs / timer.durationMs) * 100));
    var isUrgent = timer.running && sec <= 3 && sec > 0;
    var isExpired = timer.expired || timer.remainingMs <= 0;

    big.textContent = isExpired ? 'HẾT GIỜ' : sec + 's';
    big.classList.toggle('is-urgent', isUrgent);
    big.classList.toggle('is-expired', isExpired);

    bar.style.width = pct.toFixed(1) + '%';
    bar.classList.toggle('is-urgent', isUrgent || isExpired);

    if (badge) {
      badge.textContent = isExpired ? 'Đã hết giờ' : (timer.running ? 'Đang chạy' : (timer.remainingMs < timer.durationMs ? 'Tạm dừng' : 'Sẵn sàng'));
    }
    if (note) {
      if (isExpired) note.textContent = 'Đã hết 15 giây và phát âm báo hết giờ sang Stage.';
      else if (timer.running) note.textContent = isUrgent ? '3 giây cuối — cảnh báo gấp trên Stage!' : 'Đang đồng bộ thanh đếm ngược thời gian thực sang Stage.';
      else note.textContent = 'Bấm Bắt đầu hoặc phím T để chạy đồng hồ 15 giây.';
    }
    if (toggleBtn) {
      toggleBtn.textContent = timer.running ? '⏸ Tạm dừng (T)' : (isExpired ? '▶ Chạy lại 15s (T)' : '▶ Bắt đầu 15s (T)');
    }
    if (pauseBtn) {
      pauseBtn.disabled = !timer.running;
    }
  }

  /* ========================================================================
     REGISTER MODULE WITH OLYMPIA CORE
     ======================================================================== */

  global.OlympiaCore.registerModule(ROUND_ID, {
    initStage: function (container, olympiaCore) {
      core = olympiaCore;
      role = 'stage';
      stageContainer = container;
      r2State = hydrateState(core.getRoundState(ROUND_ID));

      loadRound2Data(function () {
        buildStageDOM();
      });
    },

    initControl: function (container, olympiaCore) {
      core = olympiaCore;
      role = 'control';
      controlContainer = container;
      r2State = hydrateState(core.getRoundState(ROUND_ID));

      loadRound2Data(function () {
        buildControlDOM();
      });
    },

    onStageState: function (roundState) {
      r2State = hydrateState(roundState);
      if (dataset) {
        renderStageState(r2State, false);
        renderStageTimer();
      }
    },

    onControlState: function (roundState) {
      r2State = hydrateState(roundState);
      if (dataset) {
        renderControlStateUI(r2State);
      }
    },

    onStageMessage: function (msg) {
      if (!msg || !msg.type) return;
      if (msg.type === 'ROUND2_TIMER_SYNC' && msg.payload) {
        stageTimer.remainingMs = Number(msg.payload.remainingMs || 0);
        stageTimer.remainingSec = Number(msg.payload.remainingSec || 0);
        stageTimer.running = Boolean(msg.payload.running);
        stageTimer.expired = Boolean(msg.payload.expired);
        stageTimer.visible = Boolean(msg.payload.visible);
        renderStageTimer();

        if (msg.payload.sfxCue && global.OlympiaAudio) {
          global.OlympiaAudio.play(msg.payload.sfxCue);
        }
      } else if (msg.type === 'ROUND2_PULSE_COLUMN') {
        triggerStageColumnPulse();
      }
    },

    onStageConnected: function () {
      // Push live timer state when Stage opens or reloads mid-round
      if (role === 'control') {
        broadcastTimerState(null);
      }
    },

    onSceneLeave: function (currentRole) {
      if (currentRole === 'control') {
        pauseMasterTimer();
      } else if (currentRole === 'stage') {
        clearStageAudioTimers();
      }
    },

    onKeyDown: function (ev) {
      if (role !== 'control' || !dataset) return;
      if (ev.ctrlKey || ev.altKey || ev.metaKey) return;

      // Keys 1..7 -> Select row 1..7
      if (ev.key >= '1' && ev.key <= '7') {
        ev.preventDefault();
        selectRow(Number(ev.key));
        return;
      }

      // Space -> Reveal answer for currently selected row
      if (ev.code === 'Space' || ev.key === ' ') {
        ev.preventDefault();
        if (r2State.activeRowId) {
          revealRow(r2State.activeRowId);
        } else {
          core.showToast('Hãy chọn 1 hàng ngang (phím 1–7) trước khi nhấn Space.');
        }
        return;
      }

      // T -> Toggle 15s countdown timer
      if (ev.key === 't' || ev.key === 'T') {
        ev.preventDefault();
        toggleMasterTimer();
        return;
      }

      // H -> Hide question plaque
      if (ev.key === 'h' || ev.key === 'H') {
        ev.preventDefault();
        hideQuestionPanel();
      }
    }
  });
})(window);
