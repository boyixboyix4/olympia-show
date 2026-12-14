/* ==========================================================================
   THỜI KÌ PHỤC HƯNG & LEONARDO DA VINCI — STAGE ENGINE (stage.js)
   Sync: BroadcastChannel('renaissance_olympia_channel') + localStorage
   100% Offline | file:// & localhost resilient | Zero fetch()
   ========================================================================== */

(function (global) {
  'use strict';

  var CHANNEL_NAME = 'renaissance_olympia_channel';
  var STORAGE_KEY = 'renaissance_olympia_state_v1';
  var SIGNAL_KEY = 'renaissance_olympia_signal_v1';
  var DURATION_MS = 15000;
  var FLIP_STEP_MS = 85;

  var data = global.GAME_DATA;
  var audio = global.RenaissanceAudio;
  var channel = null;

  var r2Rows = [];
  var r2KeywordChars = [];
  var r2TotalCols = 12;

  var currentState = createDefaultState();
  var prevSnapshot = null;

  // Live timer state on Stage (driven by BroadcastChannel ticks, with file:// local mirror fallback)
  var timerView = {
    scope: 'round1',
    running: false,
    expired: false,
    visible: false,
    remainingMs: DURATION_MS,
    endAt: 0
  };
  var fallbackTimerId = null;
  var fallbackLastWholeSec = 15;
  var receivedBcTickRecently = false;
  var bcTickGuardTimer = null;
  var stageAudioTimers = [];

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

  function clearAudioTimers() {
    stageAudioTimers.forEach(function (id) { clearTimeout(id); });
    stageAudioTimers = [];
  }

  function stopFallbackTimer() {
    if (fallbackTimerId) {
      clearInterval(fallbackTimerId);
      fallbackTimerId = null;
    }
  }

  function prepareRound2Geometry() {
    if (!data || !data.round2 || !Array.isArray(data.round2.rows)) return;
    var kwNoSpace = String(data.round2.verticalKeyword || 'TÁI SINH').normalize('NFC').replace(/\s+/g, '');
    r2KeywordChars = Array.from(kwNoSpace);

    var rawRows = data.round2.rows.map(function (r) {
      var clean = String(r.answerNoSpace || '').normalize('NFC').replace(/\s+/g, '');
      return {
        id: Number(r.id),
        letterCount: Number(r.letterCount || Array.from(clean).length),
        question: String(r.question || '').normalize('NFC'),
        answer: String(r.answer || '').normalize('NFC'),
        answerNoSpace: clean,
        chars: Array.from(clean),
        keyIndex: Number(r.keyIndex)
      };
    });

    var maxLeft = 0;
    rawRows.forEach(function (r) {
      if (r.keyIndex > maxLeft) maxLeft = r.keyIndex;
    });

    var totalCols = 0;
    r2Rows = rawRows.map(function (r, idx) {
      var leftOffset = maxLeft - r.keyIndex;
      var rightEdge = leftOffset + r.chars.length;
      if (rightEdge > totalCols) totalCols = rightEdge;
      return Object.assign({}, r, {
        leftOffset: leftOffset,
        keywordChar: r2KeywordChars[idx] || r.chars[r.keyIndex] || ''
      });
    });
    r2TotalCols = totalCols;
  }

  function buildRound2GridDOM() {
    var grid = document.getElementById('r2-stage-grid');
    if (!grid) return;

    grid.style.setProperty('--r2-cols', String(r2TotalCols));
    var html = '';

    r2Rows.forEach(function (row, rowIdx) {
      var gridRow = rowIdx + 1;

      // Col 1: Fixed Far-Left Diamond Badge (straight vertical 1..7)
      html +=
        '<div class="r2-badge-cell" data-badge-row="' + row.id + '" style="grid-column: 1; grid-row: ' + gridRow + ';">' +
          '<div class="r2-diamond"><span class="r2-badge-num">' + row.id + '</span></div>' +
        '</div>';

      // Col 3..: Square 3D tiles aligned strictly so keyIndex lands on col #6 (grid-col = 3 + 5 = 8)
      row.chars.forEach(function (ch, charIdx) {
        var gridCol = 3 + row.leftOffset + charIdx;
        var isKey = charIdx === row.keyIndex;
        html +=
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

    grid.innerHTML = html;

    var kwEl = document.getElementById('r2-victory-keyword');
    var msgEl = document.getElementById('r2-victory-message');
    if (kwEl) kwEl.textContent = data.round2.verticalKeyword || 'TÁI SINH';
    if (msgEl) msgEl.textContent = data.round2.keywordMessage || '';
  }

  function mergeIncomingState(raw) {
    var base = createDefaultState();
    if (!raw || typeof raw !== 'object') return base;

    if (raw.activeScene === 'standby' || raw.activeScene === 'round1' || raw.activeScene === 'round2') {
      base.activeScene = raw.activeScene;
    }
    base.muted = Boolean(raw.muted);
    if (typeof raw.teamName === 'string') base.teamName = raw.teamName;
    if (typeof raw.score === 'number' && !isNaN(raw.score)) base.score = raw.score;

    if (raw.round1 && typeof raw.round1 === 'object') {
      base.round1.currentIndex = Math.max(0, Math.min((data.round1.length || 20) - 1, Number(raw.round1.currentIndex || 0)));
      base.round1.questionVisible = raw.round1.questionVisible !== false;
      base.round1.selectedOption = typeof raw.round1.selectedOption === 'number' ? raw.round1.selectedOption : null;
      base.round1.answerRevealed = Boolean(raw.round1.answerRevealed);
      base.round1.showSummary = Boolean(raw.round1.showSummary);
      base.round1.results = raw.round1.results && typeof raw.round1.results === 'object' ? Object.assign({}, raw.round1.results) : {};
    }

    if (raw.round2 && typeof raw.round2 === 'object') {
      base.round2.activeRowId = typeof raw.round2.activeRowId === 'number' ? raw.round2.activeRowId : null;
      base.round2.showQuestion = Boolean(raw.round2.showQuestion);
      base.round2.revealedRows = raw.round2.revealedRows && typeof raw.round2.revealedRows === 'object' ? Object.assign({}, raw.round2.revealedRows) : {};
      base.round2.wrongRows = raw.round2.wrongRows && typeof raw.round2.wrongRows === 'object' ? Object.assign({}, raw.round2.wrongRows) : {};
      base.round2.keywordRevealed = Boolean(raw.round2.keywordRevealed);
    }

    if (raw.timer && typeof raw.timer === 'object') {
      base.timer.scope = raw.timer.scope === 'round2' ? 'round2' : 'round1';
      base.timer.running = Boolean(raw.timer.running);
      base.timer.expired = Boolean(raw.timer.expired);
      base.timer.visible = Boolean(raw.timer.visible);
      base.timer.remainingMs = typeof raw.timer.remainingMs === 'number' ? raw.timer.remainingMs : DURATION_MS;
      base.timer.endAt = typeof raw.timer.endAt === 'number' ? raw.timer.endAt : 0;
    }

    base.actionSeq = Number(raw.actionSeq || 0);
    base.lastAction = raw.lastAction || null;
    return base;
  }

  function applyState(nextState, isInitial) {
    currentState = nextState;
    if (audio) audio.setMuted(currentState.muted);

    var isNewAction = Boolean(
      !isInitial &&
      currentState.lastAction &&
      (!prevSnapshot || !prevSnapshot.lastAction || prevSnapshot.lastAction.seq !== currentState.lastAction.seq)
    );

    if (isNewAction) {
      clearAudioTimers();
    }

    // 1. Active Scene Switching
    var scenes = document.querySelectorAll('.stage-scene');
    scenes.forEach(function (el) {
      var active = el.getAttribute('data-scene') === currentState.activeScene;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-hidden', active ? 'false' : 'true');
    });

    // 2. Render Round 1
    renderRound1(currentState);

    // 3. Render Round 2
    renderRound2(currentState, isInitial, isNewAction);

    // 4. Sync Timer snapshot (and enable file:// mirror if BroadcastChannel ticks aren't active)
    syncTimerFromState(currentState.timer);

    // 5. Trigger Audio cues on fresh action
    if (isNewAction && audio) {
      playActionAudio(currentState.lastAction);
    }

    prevSnapshot = JSON.parse(JSON.stringify(currentState));
  }

  /* ========================================================================
     ROUND 1 RENDERING (20 QUESTIONS, 3 STAGES + SUMMARY)
     ======================================================================== */

  function renderRound1(st) {
    var r1 = st.round1;
    var q = data.round1[r1.currentIndex] || data.round1[0];
    if (!q) return;

    var stageNameEl = document.getElementById('r1-stage-name');
    var counterEl = document.getElementById('r1-question-counter');
    var scoreEl = document.getElementById('r1-team-score-badge');
    var waitingCard = document.getElementById('r1-waiting-card');
    var waitingStage = document.getElementById('r1-waiting-stage');
    var waitingNum = document.getElementById('r1-waiting-num');
    var quizContent = document.getElementById('r1-quiz-content');
    var qTextEl = document.getElementById('r1-question-text');
    var expCard = document.getElementById('r1-explanation-card');
    var expText = document.getElementById('r1-explanation-text');
    var summaryOverlay = document.getElementById('r1-summary-overlay');

    if (stageNameEl) stageNameEl.textContent = q.stage;
    if (counterEl) counterEl.textContent = 'Câu ' + q.id + ' / ' + data.round1.length;
    if (scoreEl) {
      var labelPrefix = st.teamName && st.teamName.trim() ? st.teamName.trim() + ': ' : 'Điểm: ';
      scoreEl.textContent = labelPrefix + st.score + 'đ';
    }

    if (waitingStage) waitingStage.textContent = q.stage;
    if (waitingNum) waitingNum.textContent = 'Chuẩn bị Câu ' + q.id + ' / ' + data.round1.length;

    var showQuestionNow = r1.questionVisible && !r1.showSummary;
    if (waitingCard) waitingCard.classList.toggle('is-visible', !r1.questionVisible && !r1.showSummary);
    if (quizContent) quizContent.classList.toggle('is-visible', showQuestionNow);

    if (qTextEl) {
      var fullPrompt = 'Câu ' + q.id + '. ' + q.question;
      qTextEl.textContent = fullPrompt;
      qTextEl.classList.toggle('is-compact', fullPrompt.length > 135);
    }

    // 4 Hexagonal Option Plaques
    var optEls = document.querySelectorAll('#scene-round1 .r1-option');
    optEls.forEach(function (optEl) {
      var idx = Number(optEl.getAttribute('data-opt-index'));
      var txtEl = optEl.querySelector('[data-opt-text]');
      var optStr = q.options[idx] || '';
      if (txtEl) {
        txtEl.textContent = optStr;
        txtEl.classList.toggle('is-compact', optStr.length > 82);
      }

      var isSelected = r1.selectedOption === idx;
      var isCorrect = r1.answerRevealed && idx === q.correctIndex;
      var isWrong = r1.answerRevealed && isSelected && idx !== q.correctIndex;
      var isDimmed = r1.answerRevealed && !isCorrect && !isWrong;

      optEl.classList.toggle('is-selected', !r1.answerRevealed && isSelected);
      optEl.classList.toggle('is-correct', isCorrect);
      optEl.classList.toggle('is-wrong', isWrong);
      optEl.classList.toggle('is-dimmed', isDimmed);
    });

    if (expCard && expText) {
      expText.textContent = q.explanation;
      expCard.classList.toggle('is-visible', Boolean(r1.answerRevealed && showQuestionNow));
    }

    // Part 1 Summary Overlay
    if (summaryOverlay) {
      summaryOverlay.classList.toggle('is-visible', Boolean(r1.showSummary));
      summaryOverlay.setAttribute('aria-hidden', r1.showSummary ? 'false' : 'true');
      if (r1.showSummary) {
        renderRound1Summary(st);
      }
    }
  }

  function renderRound1Summary(st) {
    var results = st.round1.results || {};
    var totalQ = data.round1.length;
    var correctCount = 0;
    var stageMap = {};
    var stageOrder = [];

    data.round1.forEach(function (q) {
      if (!stageMap[q.stage]) {
        stageMap[q.stage] = { total: 0, correct: 0 };
        stageOrder.push(q.stage);
      }
      stageMap[q.stage].total += 1;
      var rec = results[q.id];
      if (rec && rec.correct) {
        correctCount += 1;
        stageMap[q.stage].correct += 1;
      }
    });

    var titleEl = document.getElementById('r1-summary-team-title');
    var sumCorrectEl = document.getElementById('r1-sum-correct');
    var sumScoreEl = document.getElementById('r1-sum-score');
    var sumAccEl = document.getElementById('r1-sum-accuracy');
    var bdEl = document.getElementById('r1-stage-breakdown');

    if (titleEl) {
      titleEl.textContent = st.teamName && st.teamName.trim()
        ? 'TỔNG KẾT PHẦN 1 — ' + st.teamName.trim().toUpperCase()
        : 'TỔNG KẾT PHẦN 1';
    }
    if (sumCorrectEl) sumCorrectEl.textContent = correctCount + ' / ' + totalQ;
    if (sumScoreEl) sumScoreEl.textContent = st.score + ' điểm';
    if (sumAccEl) sumAccEl.textContent = Math.round((correctCount / totalQ) * 100) + '%';

    if (bdEl) {
      bdEl.innerHTML = stageOrder.map(function (stageTitle) {
        var item = stageMap[stageTitle];
        return (
          '<div class="r1-bd-item">' +
            '<div class="r1-bd-name">' + escapeHtml(stageTitle) + '</div>' +
            '<div class="r1-bd-val">Đúng ' + item.correct + ' / ' + item.total + ' câu</div>' +
          '</div>'
        );
      }).join('');
    }
  }

  /* ========================================================================
     ROUND 2 RENDERING (7 ROWS -> VERTICAL KEYWORD "TÁI SINH", Ả -> Á RULE)
     ======================================================================== */

  function formatR2QuestionHtml(text) {
    var idx = text.indexOf(':');
    if (idx > 0 && idx < 42) {
      return '<span class="r2-question-prefix">' + escapeHtml(text.slice(0, idx + 1)) + '</span>' + escapeHtml(text.slice(idx + 1));
    }
    return escapeHtml(text);
  }

  function renderRound2(st, isInitial, isNewAction) {
    var grid = document.getElementById('r2-stage-grid');
    if (!grid) return;

    var r2 = st.round2;
    var prevR2 = prevSnapshot ? prevSnapshot.round2 : null;
    var action = st.lastAction;

    // 1. Update 7 Far-Left Diamond Badges
    r2Rows.forEach(function (row) {
      var badge = grid.querySelector('[data-badge-row="' + row.id + '"]');
      if (!badge) return;
      var isActive = r2.activeRowId === row.id && r2.showQuestion && !r2.keywordRevealed;
      var isSolved = Boolean(r2.revealedRows[row.id]);
      var isWrong = Boolean(r2.wrongRows[row.id]) && !isSolved;

      badge.classList.toggle('is-active', isActive);
      badge.classList.toggle('is-solved', isSolved);
      badge.classList.toggle('is-wrong', isWrong);
    });

    // 2. Update All Tiles (Exact Rule: Row 2 displays 'Ả' normally; normalizes to 'Á' when keywordRevealed === true!)
    r2Rows.forEach(function (row, rowIdx) {
      var rowSolved = Boolean(r2.revealedRows[row.id]);
      var rowWasSolved = prevR2 ? Boolean(prevR2.revealedRows[row.id]) : false;
      var rowWrong = Boolean(r2.wrongRows[row.id]) && !rowSolved;
      var rowActive = r2.activeRowId === row.id && r2.showQuestion && !r2.keywordRevealed;

      row.chars.forEach(function (ch, charIdx) {
        var tile = grid.querySelector('.r2-tile[data-row-id="' + row.id + '"][data-char-idx="' + charIdx + '"]');
        if (!tile) return;

        var isKey = charIdx === row.keyIndex;
        var shouldFlip = rowSolved || (r2.keywordRevealed && isKey);
        var wasFlipped = prevR2 ? (rowWasSolved || (prevR2.keywordRevealed && isKey)) : false;

        // CRITICAL NORMALIZATION RULE:
        // Row 2 normally shows 'Ả' ("PHỐI CẢNH"), but when keywordRevealed is active,
        // the intersection cell on Column #6 normalizes to 'Á' so vertical reads "TÁI SINH"!
        var letterEl = tile.querySelector('.r2-tile-letter');
        if (letterEl) {
          var displayChar = (isKey && r2.keywordRevealed) ? row.keywordChar : ch;
          if (letterEl.textContent !== displayChar) {
            letterEl.textContent = displayChar;
          }
        }

        tile.classList.toggle('is-row-active', rowActive);
        tile.classList.toggle('is-row-wrong', rowWrong);
        tile.classList.toggle('is-keyword-crowned', Boolean(r2.keywordRevealed && isKey));

        var delayMs = 0;
        if (shouldFlip && !wasFlipped && !isInitial && isNewAction && action) {
          if (action.type === 'R2_REVEAL_ROW' && action.detail === row.id) {
            delayMs = charIdx * FLIP_STEP_MS;
          } else if (action.type === 'R2_REVEAL_KEYWORD' && isKey) {
            delayMs = rowIdx * 120;
          } else if (action.type === 'R2_REVEAL_ALL') {
            delayMs = rowIdx * 90 + charIdx * 35;
          }
        }
        tile.style.setProperty('--flip-delay', delayMs + 'ms');
        tile.classList.toggle('is-flipped', shouldFlip);
      });
    });

    // 3. Lower 25% Hexagonal Question Plaque vs Victory Banner
    var plaque = document.getElementById('r2-stage-plaque');
    var qTextEl = document.getElementById('r2-stage-question-text');
    var victoryEl = document.getElementById('r2-stage-victory');

    if (r2.keywordRevealed) {
      if (plaque) plaque.classList.remove('is-visible');
      if (victoryEl) victoryEl.classList.add('is-visible');
    } else {
      if (victoryEl) victoryEl.classList.remove('is-visible');
      var activeRow = null;
      for (var i = 0; i < r2Rows.length; i++) {
        if (r2Rows[i].id === r2.activeRowId) {
          activeRow = r2Rows[i];
          break;
        }
      }
      if (plaque && qTextEl && activeRow && r2.showQuestion) {
        qTextEl.innerHTML = formatR2QuestionHtml(activeRow.question);
        plaque.classList.add('is-visible');
      } else if (plaque) {
        plaque.classList.remove('is-visible');
      }
    }
  }

  function triggerColumnPulse() {
    var grid = document.getElementById('r2-stage-grid');
    if (!grid) return;
    var keyTiles = grid.querySelectorAll('.r2-tile.is-key');
    keyTiles.forEach(function (tile, idx) {
      tile.classList.remove('is-col-pulse');
      tile.style.setProperty('--pulse-delay', idx * 90 + 'ms');
      void tile.offsetWidth;
      tile.classList.add('is-col-pulse');
    });
    if (audio) audio.play('highlightColumn');
    setTimeout(function () {
      keyTiles.forEach(function (tile) { tile.classList.remove('is-col-pulse'); });
    }, 3400);
  }

  /* ========================================================================
     AUDIO CUE DISPATCHER
     ======================================================================== */

  function playActionAudio(action) {
    if (!action || !audio) return;
    switch (action.type) {
      case 'SCENE_SWITCH':
        audio.play('sceneSwitch');
        break;
      case 'R1_SHOW_Q':
      case 'R2_SELECT_ROW':
        audio.play('openQuestion');
        break;
      case 'R1_PICK':
        audio.play('selectOption');
        break;
      case 'R1_REVEAL':
        audio.play(action.detail === 'wrong' ? 'wrong' : 'correct');
        break;
      case 'R1_SUMMARY':
        if (action.detail === true) audio.play('summary');
        break;
      case 'R2_REVEAL_ROW': {
        var row = null;
        for (var i = 0; i < r2Rows.length; i++) {
          if (r2Rows[i].id === action.detail) { row = r2Rows[i]; break; }
        }
        if (row) {
          row.chars.forEach(function (_c, idx) {
            var isKey = idx === row.keyIndex;
            stageAudioTimers.push(setTimeout(function () {
              audio.playLetterFlip(idx, isKey);
            }, idx * FLIP_STEP_MS));
          });
          stageAudioTimers.push(setTimeout(function () {
            audio.play('correct');
          }, row.chars.length * FLIP_STEP_MS + 140));
        }
        break;
      }
      case 'R2_MARK_WRONG':
        audio.play('wrong');
        break;
      case 'R2_REVEAL_KEYWORD':
        r2Rows.forEach(function (_r, idx) {
          stageAudioTimers.push(setTimeout(function () {
            audio.playLetterFlip(idx, true);
          }, idx * 120));
        });
        stageAudioTimers.push(setTimeout(function () {
          audio.play('keywordVictory');
        }, r2Rows.length * 120 + 100));
        break;
      case 'R2_REVEAL_ALL':
        audio.play('keywordVictory');
        break;
      case 'R2_HIDE_ROW':
      case 'R2_HIDE_Q':
      case 'R2_RESET':
      case 'R1_HIDE_Q':
      case 'R1_RESET':
        audio.play('hide');
        break;
      default:
        break;
    }
  }

  /* ========================================================================
     TIMER RENDERING (BC MASTER TICK + FILE:// LOCAL MIRROR FALLBACK)
     ======================================================================== */

  function syncTimerFromState(t) {
    if (!t) return;
    timerView.scope = t.scope;
    timerView.running = Boolean(t.running);
    timerView.expired = Boolean(t.expired);
    timerView.visible = Boolean(t.visible);
    timerView.endAt = Number(t.endAt || 0);
    timerView.remainingMs = timerView.running && timerView.endAt > 0
      ? Math.max(0, timerView.endAt - Date.now())
      : Number(t.remainingMs || 0);

    renderTimerDocks();

    stopFallbackTimer();
    if (timerView.running && timerView.endAt > Date.now()) {
      fallbackLastWholeSec = Math.ceil(timerView.remainingMs / 1000);
      fallbackTimerId = setInterval(function () {
        if (receivedBcTickRecently) return; // BroadcastChannel master is driving ticks cleanly
        var left = Math.max(0, timerView.endAt - Date.now());
        timerView.remainingMs = left;
        var whole = Math.ceil(left / 1000);
        if (left <= 0) {
          stopFallbackTimer();
          timerView.running = false;
          timerView.expired = true;
          timerView.remainingMs = 0;
          renderTimerDocks();
          if (audio) audio.play('timeout');
          return;
        }
        if (whole !== fallbackLastWholeSec) {
          fallbackLastWholeSec = whole;
          if (audio) audio.play(whole <= 3 ? 'tickUrgent' : 'tick');
        }
        renderTimerDocks();
      }, 160);
    }
  }

  function renderTimerDocks() {
    var sec = Math.max(0, Math.ceil(timerView.remainingMs / 1000));
    var pct = Math.max(0, Math.min(100, (timerView.remainingMs / DURATION_MS) * 100));
    var isUrgent = timerView.running && sec <= 3 && sec > 0;
    var isExpired = timerView.expired || timerView.remainingMs <= 0;

    // Round 1 Dock
    var d1 = document.getElementById('r1-timer-dock');
    var f1 = document.getElementById('r1-timer-fill');
    var v1 = document.getElementById('r1-timer-value');
    if (d1 && f1 && v1) {
      var show1 = currentState.activeScene === 'round1' && timerView.scope === 'round1' && timerView.visible && currentState.round1.questionVisible && !currentState.round1.showSummary;
      d1.classList.toggle('is-shown', show1);
      d1.classList.toggle('is-urgent', isUrgent);
      d1.classList.toggle('is-expired', isExpired);
      f1.style.width = pct.toFixed(1) + '%';
      v1.textContent = isExpired ? 'HẾT GIỜ' : sec + 's';
    }

    // Round 2 Dock
    var d2 = document.getElementById('r2-timer-dock');
    var f2 = document.getElementById('r2-timer-fill');
    var v2 = document.getElementById('r2-timer-value');
    if (d2 && f2 && v2) {
      var show2 = currentState.activeScene === 'round2' && timerView.scope === 'round2' && timerView.visible && currentState.round2.showQuestion && !currentState.round2.keywordRevealed;
      d2.classList.toggle('is-shown', show2);
      d2.classList.toggle('is-urgent', isUrgent);
      d2.classList.toggle('is-expired', isExpired);
      f2.style.width = pct.toFixed(1) + '%';
      v2.textContent = isExpired ? 'HẾT GIỜ' : sec + 's';
    }
  }

  /* ========================================================================
     MESSAGING & BOOTSTRAP (BroadcastChannel + localStorage Immediate Hydration)
     ======================================================================== */

  function postToControl(type, payload) {
    if (!channel) return;
    try {
      channel.postMessage({ type: type, payload: payload || null, sender: 'stage', ts: Date.now() });
    } catch (_err) {
      // Ignore
    }
  }

  function handleIncoming(msg) {
    if (!msg || !msg.type || msg.sender === 'stage') return;

    switch (msg.type) {
      case 'SYNC_STATE':
        if (msg.payload) {
          applyState(mergeIncomingState(msg.payload), false);
        }
        break;
      case 'TIMER_TICK':
        if (msg.payload) {
          receivedBcTickRecently = true;
          if (bcTickGuardTimer) clearTimeout(bcTickGuardTimer);
          bcTickGuardTimer = setTimeout(function () { receivedBcTickRecently = false; }, 1200);

          timerView.scope = msg.payload.scope === 'round2' ? 'round2' : 'round1';
          timerView.remainingMs = Number(msg.payload.remainingMs || 0);
          timerView.running = Boolean(msg.payload.running);
          timerView.expired = Boolean(msg.payload.expired);
          timerView.visible = Boolean(msg.payload.visible);
          renderTimerDocks();

          if (msg.payload.sfxCue && audio) {
            audio.play(msg.payload.sfxCue);
          }
        }
        break;
      case 'PULSE_COLUMN':
        triggerColumnPulse();
        break;
      case 'PLAY_SFX':
        if (audio && msg.payload && msg.payload.cue) {
          audio.play(msg.payload.cue);
        }
        break;
      case 'CONTROL_PING':
        postToControl('STAGE_PONG', { audioUnlocked: audio ? audio.isUnlocked() : false });
        break;
      default:
        break;
    }
  }

  function setupUnlockOverlay() {
    var overlay = document.getElementById('stage-unlock-overlay');
    if (!overlay) return;

    function unlockNow() {
      overlay.classList.add('is-hidden');
      if (audio) {
        audio.unlock();
        audio.setMuted(currentState.muted);
        audio.play('unlock');
      }
      postToControl('STAGE_AUDIO_UNLOCKED', { audioUnlocked: true });
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          var p = document.documentElement.requestFullscreen();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        }
      } catch (_err) {
        // Ignore fullscreen rejection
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

  function initStage() {
    if (!data) return;
    prepareRound2Geometry();
    buildRound2GridDOM();
    setupUnlockOverlay();

    // MANDATORY: Read latest persisted state from localStorage immediately on DOMContentLoaded
    var persisted = null;
    try {
      persisted = safeParse(global.localStorage.getItem(STORAGE_KEY));
    } catch (_err) {
      persisted = null;
    }
    applyState(mergeIncomingState(persisted), true);

    if (typeof global.BroadcastChannel === 'function') {
      try {
        channel = new global.BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = function (ev) {
          if (ev && ev.data) handleIncoming(ev.data);
        };
      } catch (_err) {
        channel = null;
      }
    }

    // Resilient cross-tab sync via localStorage storage event (essential for file://)
    global.addEventListener('storage', function (ev) {
      if (ev.key === STORAGE_KEY && ev.newValue) {
        var parsed = safeParse(ev.newValue);
        if (parsed) applyState(mergeIncomingState(parsed), false);
      } else if (ev.key === SIGNAL_KEY && ev.newValue) {
        var sig = safeParse(ev.newValue);
        if (sig && sig.sender !== 'stage') handleIncoming(sig);
      }
    });

    postToControl('STAGE_HELLO', { audioUnlocked: audio ? audio.isUnlocked() : false });
  }

  global.addEventListener('DOMContentLoaded', initStage);
})(window);
