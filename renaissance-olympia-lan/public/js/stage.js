/* ==========================================================================
   RENAISSANCE OLYMPIA LAN — STAGE CLIENT (public/js/stage.js)
   Socket.IO Real-time Sync | 4-Team Bar | Round 1 & 2 | Fireworks Canvas 60 FPS
   ========================================================================== */

(function (global) {
  'use strict';

  var DURATION_MS = 15000;
  var FLIP_STEP_MS = 85;
  var data = global.GAME_DATA;
  var audio = global.RenaissanceAudio;
  var socket = null;

  var r2Rows = [];
  var r2TotalCols = 12;
  var state = null;
  var prevState = null;
  var flipAudioTimers = [];

  // Canvas Fireworks loop (active ONLY during summary2 scene!)
  var fwRunning = false;
  var fwRafId = null;
  var fwLastTs = 0;
  var fwParticles = [];
  var fwSpawnAcc = 0;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function clearFlipAudioTimers() {
    flipAudioTimers.forEach(function (t) { clearTimeout(t); });
    flipAudioTimers = [];
  }

  function prepareRound2Geometry() {
    if (!data || !data.round2 || !Array.isArray(data.round2.rows)) return;
    var kwNoSpace = String(data.round2.verticalKeyword || 'TÁI SINH').normalize('NFC').replace(/\s+/g, '');
    var kwChars = Array.from(kwNoSpace);

    var rawRows = data.round2.rows.map(function (r) {
      var clean = String(r.answerNoSpace || '').normalize('NFC').replace(/\s+/g, '');
      return {
        id: Number(r.id),
        letterCount: Number(r.letterCount || Array.from(clean).length),
        question: String(r.question || '').normalize('NFC'),
        answer: String(r.answer || '').normalize('NFC'),
        chars: Array.from(clean),
        keyIndex: Number(r.keyIndex)
      };
    });

    var maxLeft = 0;
    rawRows.forEach(function (r) { if (r.keyIndex > maxLeft) maxLeft = r.keyIndex; });

    var totalCols = 0;
    r2Rows = rawRows.map(function (r, idx) {
      var leftOffset = maxLeft - r.keyIndex;
      var rightEdge = leftOffset + r.chars.length;
      if (rightEdge > totalCols) totalCols = rightEdge;
      return Object.assign({}, r, {
        leftOffset: leftOffset,
        keywordChar: kwChars[idx] || r.chars[r.keyIndex] || ''
      });
    });
    r2TotalCols = totalCols;
  }

  function buildRound2Grid() {
    var grid = document.getElementById('r2-stage-grid');
    if (!grid) return;
    grid.style.setProperty('--r2-cols', String(r2TotalCols));

    var html = '';
    r2Rows.forEach(function (row, rowIdx) {
      var gridRow = rowIdx + 1;
      html +=
        '<div class="r2-badge-cell" data-badge-row="' + row.id + '" style="grid-column: 1; grid-row: ' + gridRow + ';">' +
          '<div class="r2-diamond"><span class="r2-badge-num">' + row.id + '</span></div>' +
        '</div>';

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

  /* ========================================================================
     RENDER ALL SCENES FROM SERVER-AUTHORITATIVE STATE
     ======================================================================== */

  function renderState(next) {
    var isInitial = prevState === null;
    state = next;
    if (audio) audio.setMuted(Boolean(state.muted));

    var isNewAction = Boolean(
      !isInitial &&
      state.lastAction &&
      (!prevState || !prevState.lastAction || prevState.lastAction.seq !== state.lastAction.seq)
    );

    // 1. Scene visibility
    document.querySelectorAll('.stage-scene').forEach(function (el) {
      var active = el.getAttribute('data-scene') === state.activeScene;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-hidden', active ? 'false' : 'true');
    });

    // 2. Permanent 4-Team Scoreboard Bar (shown cleanly in Round 1 & Round 2)
    renderScoreboardBar(state);

    // 3. Floating Buzzer Banner
    renderBuzzerBanner(state);

    // 4. Scene-specific views
    renderRound1(state);
    renderRound2(state, isInitial, isNewAction);

    if (state.activeScene === 'summary1') {
      renderSummary1(state);
    }

    if (state.activeScene === 'summary2') {
      renderSummary2(state);
      startFireworks();
    } else {
      stopFireworks();
    }

    // 5. Render timer snapshot
    if (state.timer) {
      renderTimer(state.timer);
    }

    prevState = JSON.parse(JSON.stringify(state));
  }

  function renderScoreboardBar(st) {
    var bar = document.getElementById('stage-scoreboard-bar');
    if (!bar) return;
    var showBar = st.activeScene === 'round1' || st.activeScene === 'round2';
    bar.classList.toggle('is-shown', showBar);

    var buzz = st.buzzer && st.buzzer.activeBuzz;
    var locked = (st.buzzer && st.buzzer.lockedTeamIds) || [];

    (st.teams || []).forEach(function (team) {
      var card = bar.querySelector('[data-sb-team="' + team.id + '"]');
      if (!card) return;
      var nameEl = card.querySelector('.sb-team-name');
      var scoreEl = card.querySelector('.sb-team-score');
      if (nameEl) nameEl.textContent = team.name;
      if (scoreEl) scoreEl.textContent = String(team.totalScore);

      card.classList.toggle('is-online', Number(team.onlineCount || 0) > 0);
      card.classList.toggle('is-buzzing', Boolean(buzz && buzz.teamId === team.id));
      card.classList.toggle('is-locked-out', locked.indexOf(team.id) !== -1 && !(buzz && buzz.teamId === team.id));
    });
  }

  function renderBuzzerBanner(st) {
    var banner = document.getElementById('stage-buzzer-banner');
    var iconEl = document.getElementById('bb-icon');
    var textEl = document.getElementById('bb-text');
    if (!banner || !iconEl || !textEl) return;

    var buzz = st.buzzer && st.buzzer.activeBuzz;
    var visible = Boolean(buzz && (st.activeScene === 'round1' || st.activeScene === 'round2'));
    banner.classList.toggle('is-visible', visible);

    if (visible) {
      var isKw = buzz.kind === 'r2_keyword';
      banner.classList.toggle('is-keyword-buzz', isKw);
      iconEl.textContent = isKw ? '⚡' : '🔔';
      textEl.textContent = isKw
        ? buzz.teamName.toUpperCase() + ' GIÀNH QUYỀN ĐOÁN TỪ KHÓA “TÁI SINH”!'
        : buzz.teamName.toUpperCase() + ' GIÀNH QUYỀN TRẢ LỜI!';
    }
  }

  function renderRound1(st) {
    var r1 = st.round1;
    var q = data.round1[r1.currentIndex] || data.round1[0];
    if (!q) return;

    var stageNameEl = document.getElementById('r1-stage-name');
    var counterEl = document.getElementById('r1-question-counter');
    var buzzInd = document.getElementById('r1-buzzer-indicator');
    var waitingCard = document.getElementById('r1-waiting-card');
    var waitingStage = document.getElementById('r1-waiting-stage');
    var waitingNum = document.getElementById('r1-waiting-num');
    var quizContent = document.getElementById('r1-quiz-content');
    var qTextEl = document.getElementById('r1-question-text');
    var expCard = document.getElementById('r1-explanation-card');
    var expText = document.getElementById('r1-explanation-text');

    if (stageNameEl) stageNameEl.textContent = q.stage;
    if (counterEl) counterEl.textContent = 'Câu ' + q.id + ' / ' + data.round1.length;

    if (buzzInd) {
      var isOpen = Boolean(st.buzzer && st.buzzer.open);
      var hasWinner = Boolean(st.buzzer && st.buzzer.activeBuzz);
      buzzInd.classList.toggle('is-open', isOpen);
      buzzInd.textContent = hasWinner
        ? '🔔 ' + st.buzzer.activeBuzz.teamName.toUpperCase()
        : (isOpen ? '🟢 MỞ CHUÔNG' : 'CHUÔNG ĐÓNG');
    }

    if (waitingStage) waitingStage.textContent = q.stage;
    if (waitingNum) waitingNum.textContent = 'Chuẩn bị Câu ' + q.id + ' / ' + data.round1.length;

    if (waitingCard) waitingCard.classList.toggle('is-visible', !r1.questionVisible);
    if (quizContent) quizContent.classList.toggle('is-visible', Boolean(r1.questionVisible));

    if (qTextEl) {
      var fullPrompt = 'Câu ' + q.id + '. ' + q.question;
      qTextEl.textContent = fullPrompt;
      qTextEl.classList.toggle('is-compact', fullPrompt.length > 135);
    }

    document.querySelectorAll('#scene-round1 .r1-option').forEach(function (optEl) {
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
      expCard.classList.toggle('is-visible', Boolean(r1.answerRevealed && r1.questionVisible));
    }
  }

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
    var prevR2 = prevState ? prevState.round2 : null;
    var action = st.lastAction;

    if (isNewAction && action && (action.type === 'R2_REVEAL_ROW' || action.type === 'R2_REVEAL_KEYWORD')) {
      clearFlipAudioTimers();
    }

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

        // Normalize Row 2 'Ả' -> 'Á' strictly when keywordRevealed === true
        var letterEl = tile.querySelector('.r2-tile-letter');
        if (letterEl) {
          var displayChar = (isKey && r2.keywordRevealed) ? row.keywordChar : ch;
          if (letterEl.textContent !== displayChar) letterEl.textContent = displayChar;
        }

        tile.classList.toggle('is-row-active', rowActive);
        tile.classList.toggle('is-row-wrong', rowWrong);
        tile.classList.toggle('is-keyword-crowned', Boolean(r2.keywordRevealed && isKey));

        var delayMs = 0;
        if (shouldFlip && !wasFlipped && !isInitial && isNewAction && action) {
          if (action.type === 'R2_REVEAL_ROW' && action.detail === row.id) delayMs = charIdx * FLIP_STEP_MS;
          else if (action.type === 'R2_REVEAL_KEYWORD' && isKey) delayMs = rowIdx * 120;
          else if (action.type === 'R2_REVEAL_ALL') delayMs = rowIdx * 90 + charIdx * 35;
        }
        tile.style.setProperty('--flip-delay', delayMs + 'ms');
        tile.classList.toggle('is-flipped', shouldFlip);
      });
    });

    // Synchronized flip audio for Round 2 row & keyword reveals
    if (isNewAction && action && audio) {
      if (action.type === 'R2_REVEAL_ROW') {
        var targetRow = r2Rows.find(function (r) { return r.id === action.detail; });
        if (targetRow) {
          targetRow.chars.forEach(function (_c, idx) {
            flipAudioTimers.push(setTimeout(function () {
              audio.playLetterFlip(idx, idx === targetRow.keyIndex);
            }, idx * FLIP_STEP_MS));
          });
          flipAudioTimers.push(setTimeout(function () { audio.play('correct'); }, targetRow.chars.length * FLIP_STEP_MS + 140));
        }
      } else if (action.type === 'R2_REVEAL_KEYWORD') {
        r2Rows.forEach(function (_r, idx) {
          flipAudioTimers.push(setTimeout(function () { audio.playLetterFlip(idx, true); }, idx * 120));
        });
        flipAudioTimers.push(setTimeout(function () { audio.play('keywordVictory'); }, r2Rows.length * 120 + 100));
      }
    }

    var plaque = document.getElementById('r2-stage-plaque');
    var qTextEl = document.getElementById('r2-stage-question-text');
    var victoryEl = document.getElementById('r2-stage-victory');

    if (r2.keywordRevealed) {
      if (plaque) plaque.classList.remove('is-visible');
      if (victoryEl) victoryEl.classList.add('is-visible');
    } else {
      if (victoryEl) victoryEl.classList.remove('is-visible');
      var activeRow = r2Rows.find(function (r) { return r.id === r2.activeRowId; });
      if (plaque && qTextEl && activeRow && r2.showQuestion) {
        qTextEl.innerHTML = formatR2QuestionHtml(activeRow.question);
        plaque.classList.add('is-visible');
      } else if (plaque) {
        plaque.classList.remove('is-visible');
      }
    }
  }

  function renderSummary1(st) {
    var list = document.getElementById('s1-bars-list');
    if (!list) return;
    var sorted = (st.teams || []).slice().sort(function (a, b) {
      return b.scoreRound1 - a.scoreRound1 || a.id - b.id;
    });
    var maxScore = Math.max(10, sorted.reduce(function (m, t) { return Math.max(m, t.scoreRound1); }, 0));
    var medals = ['🥇 #1', '🥈 #2', '🥉 #3', '#4'];

    list.innerHTML = sorted.map(function (t, idx) {
      var pct = Math.max(6, Math.min(100, Math.round((Math.max(0, t.scoreRound1) / maxScore) * 100)));
      return (
        '<div class="s1-rank-row' + (idx === 0 ? ' is-top1' : '') + '">' +
          '<div class="s1-medal">' + medals[idx] + '</div>' +
          '<div class="s1-name">' + escapeHtml(t.name) + '</div>' +
          '<div class="s1-bar-track"><div class="s1-bar-fill" data-target-pct="' + pct + '"></div></div>' +
          '<div class="s1-score">' + t.scoreRound1 + ' đ</div>' +
        '</div>'
      );
    }).join('');

    requestAnimationFrame(function () {
      list.querySelectorAll('.s1-bar-fill').forEach(function (bar) {
        bar.style.width = bar.getAttribute('data-target-pct') + '%';
      });
    });
  }

  function renderSummary2(st) {
    var grid = document.getElementById('s2-podium-grid');
    if (!grid) return;

    var sorted = (st.teams || []).slice().sort(function (a, b) {
      return b.totalScore - a.totalScore || b.scoreRound2 - a.scoreRound2 || a.id - b.id;
    });

    // Arrange visually as Podium order: Rank 2, Rank 1 (tall center-left), Rank 3, Rank 4
    var rankBadges = ['👑 HẠNG 1', '🥈 HẠNG 2', '🥉 HẠNG 3', '✦ HẠNG 4'];
    var displayOrder = [
      { team: sorted[1], rank: 2 },
      { team: sorted[0], rank: 1 },
      { team: sorted[2], rank: 3 },
      { team: sorted[3], rank: 4 }
    ];

    grid.innerHTML = displayOrder.map(function (entry) {
      var t = entry.team;
      var r = entry.rank;
      if (!t) return '';
      return (
        '<div class="podium-card rank-' + r + '">' +
          '<div>' +
            '<div class="podium-rank-badge">' + rankBadges[r - 1] + '</div>' +
            '<div class="podium-team-name">' + escapeHtml(t.name) + '</div>' +
          '</div>' +
          '<div class="podium-total">' + t.totalScore + 'đ</div>' +
          '<div class="podium-breakdown">' +
            'Đợt 1: <strong>' + t.scoreRound1 + 'đ</strong> + Đợt 2: <strong>' + t.scoreRound2 + 'đ</strong><br />' +
            '= <strong>' + t.totalScore + ' điểm</strong>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  function renderTimer(t) {
    if (!t || !state) return;
    var sec = Math.max(0, Math.ceil(t.remainingMs / 1000));
    var pct = Math.max(0, Math.min(100, (t.remainingMs / DURATION_MS) * 100));
    var isUrgent = Boolean(t.running && sec <= 3 && sec > 0);
    var isExpired = Boolean(t.expired || t.remainingMs <= 0);

    var d1 = document.getElementById('r1-timer-dock');
    var f1 = document.getElementById('r1-timer-fill');
    var v1 = document.getElementById('r1-timer-value');
    if (d1 && f1 && v1) {
      var show1 = state.activeScene === 'round1' && t.scope === 'round1' && t.visible && state.round1.questionVisible;
      d1.classList.toggle('is-shown', show1);
      d1.classList.toggle('is-urgent', isUrgent);
      d1.classList.toggle('is-expired', isExpired);
      f1.style.width = pct.toFixed(1) + '%';
      v1.textContent = isExpired ? 'HẾT GIỜ' : sec + 's';
    }

    var d2 = document.getElementById('r2-timer-dock');
    var f2 = document.getElementById('r2-timer-fill');
    var v2 = document.getElementById('r2-timer-value');
    if (d2 && f2 && v2) {
      var show2 = state.activeScene === 'round2' && t.scope === 'round2' && t.visible && state.round2.showQuestion && !state.round2.keywordRevealed;
      d2.classList.toggle('is-shown', show2);
      d2.classList.toggle('is-urgent', isUrgent);
      d2.classList.toggle('is-expired', isExpired);
      f2.style.width = pct.toFixed(1) + '%';
      v2.textContent = isExpired ? 'HẾT GIỜ' : sec + 's';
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
     CELEBRATORY GOLD & SAPPHIRE FIREWORKS (HTML5 Canvas 60 FPS + deltaTime)
     ======================================================================== */

  function spawnFireworkBurst(w, h) {
    var cx = (0.14 + Math.random() * 0.72) * w;
    var cy = (0.12 + Math.random() * 0.44) * h;
    var palette = ['#fff2b2', '#f7de8a', '#d4af37', '#6ee7b7', '#93c5fd'];
    var color = palette[Math.floor(Math.random() * palette.length)];
    var count = 34;
    for (var i = 0; i < count; i++) {
      var angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
      var speed = 90 + Math.random() * 190;
      fwParticles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1.0,
        decay: 0.62 + Math.random() * 0.45,
        size: 2.2 + Math.random() * 2.6,
        color: color
      });
    }
  }

  function fireworksLoop(ts) {
    if (!fwRunning) return;
    var canvas = document.getElementById('fireworks-canvas');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var dt = fwLastTs ? Math.min((ts - fwLastTs) / 1000, 0.05) : 0.016;
    fwLastTs = ts;

    if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
      canvas.width = canvas.clientWidth || 1280;
      canvas.height = canvas.clientHeight || 720;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    fwSpawnAcc += dt;
    if (fwSpawnAcc >= 0.85) {
      fwSpawnAcc = 0;
      spawnFireworkBurst(canvas.width, canvas.height);
    }

    for (var i = fwParticles.length - 1; i >= 0; i--) {
      var p = fwParticles[i];
      p.life -= p.decay * dt;
      if (p.life <= 0) {
        fwParticles.splice(i, 1);
        continue;
      }
      p.vy += 125 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    fwRafId = requestAnimationFrame(fireworksLoop);
  }

  function startFireworks() {
    if (fwRunning) return;
    fwRunning = true;
    fwLastTs = 0;
    fwSpawnAcc = 0.65;
    fwParticles = [];
    fwRafId = requestAnimationFrame(fireworksLoop);
  }

  function stopFireworks() {
    fwRunning = false;
    if (fwRafId) {
      cancelAnimationFrame(fwRafId);
      fwRafId = null;
    }
    fwParticles = [];
    var canvas = document.getElementById('fireworks-canvas');
    if (canvas) {
      var ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  /* ========================================================================
     BOOTSTRAP & SOCKET.IO CONNECTION
     ======================================================================== */

  function setupUnlockOverlay() {
    var overlay = document.getElementById('stage-unlock-overlay');
    if (!overlay) return;

    function unlockNow() {
      overlay.classList.add('is-hidden');
      if (audio) {
        audio.unlock();
        if (state) audio.setMuted(Boolean(state.muted));
        audio.play('unlock');
      }
      if (socket) socket.emit('stage:audioUnlocked');
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          var p = document.documentElement.requestFullscreen();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        }
      } catch (_err) {}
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
    prepareRound2Geometry();
    buildRound2Grid();
    setupUnlockOverlay();

    socket = global.io();
    socket.on('connect', function () {
      socket.emit('client:register', { role: 'stage' });
      if (audio && audio.isUnlocked()) {
        socket.emit('stage:audioUnlocked');
      }
    });

    socket.on('state:sync', function (serverState) {
      renderState(serverState);
    });

    socket.on('timer:tick', function (t) {
      renderTimer(t);
      if (t && t.sfxCue && audio) {
        audio.play(t.sfxCue);
      }
    });

    socket.on('sfx:play', function (payload) {
      if (payload && payload.cue && audio) {
        audio.play(payload.cue);
      }
    });

    socket.on('r2:pulseColumn', function () {
      triggerColumnPulse();
    });
  }

  global.addEventListener('DOMContentLoaded', initStage);
})(window);
