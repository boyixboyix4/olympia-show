/* ==========================================================================
   RENAISSANCE OLYMPIA LAN — MOBILE 4-TEAM BUZZER CLIENT (public/js/buzzer.js)
   pointerdown zero-latency | localStorage auto-rejoin | vibrate(80) | Wake Lock
   ========================================================================== */

(function (global) {
  'use strict';

  var STORAGE_TEAM_KEY = 'renaissance_lan_buzzer_team_v1';
  var socket = null;
  var state = null;
  var selectedTeamId = null;
  var isConnected = false;
  var wakeLockSentinel = null;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getQueryTeamId() {
    try {
      var params = new URLSearchParams(global.location.search);
      var num = Number(params.get('team'));
      return num >= 1 && num <= 4 ? num : null;
    } catch (_err) {
      return null;
    }
  }

  var fixedQueryTeamId = getQueryTeamId();

  function loadSavedTeamId() {
    if (fixedQueryTeamId !== null) return fixedQueryTeamId;
    try {
      var raw = global.localStorage.getItem(STORAGE_TEAM_KEY);
      var num = Number(raw);
      return num >= 1 && num <= 4 ? num : null;
    } catch (_err) {
      return null;
    }
  }

  function saveTeamId(id) {
    if (fixedQueryTeamId !== null) return;
    try {
      if (id === null) global.localStorage.removeItem(STORAGE_TEAM_KEY);
      else global.localStorage.setItem(STORAGE_TEAM_KEY, String(id));
    } catch (_err) {}
  }

  /* ========================================================================
     SCREEN WAKE LOCK API (Prevent phone sleep during live show)
     ======================================================================== */

  function requestWakeLock() {
    var statusEl = document.getElementById('bz-wakelock-status');
    if (!('wakeLock' in navigator) || !navigator.wakeLock) {
      if (statusEl) statusEl.textContent = 'Chống tắt màn hình: Không khả dụng trên trình duyệt này';
      return;
    }
    try {
      navigator.wakeLock.request('screen').then(function (sentinel) {
        wakeLockSentinel = sentinel;
        if (statusEl) statusEl.textContent = 'Chống tắt màn hình: Đang bật ✓';
        sentinel.addEventListener('release', function () {
          wakeLockSentinel = null;
        });
      }).catch(function () {
        if (statusEl) statusEl.textContent = 'Chống tắt màn hình: Chạm màn hình để giữ sáng';
      });
    } catch (_err) {}
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && selectedTeamId !== null) {
      requestWakeLock();
    }
  });

  /* ========================================================================
     SELECT TEAM & REGISTER SOCKET
     ======================================================================== */

  function chooseTeam(teamId) {
    selectedTeamId = Number(teamId);
    saveTeamId(selectedTeamId);
    if (socket && isConnected) {
      socket.emit('client:register', { role: 'buzzer', teamId: selectedTeamId });
    }
    requestWakeLock();
    renderScreens();
  }

  function leaveTeam() {
    selectedTeamId = null;
    saveTeamId(null);
    if (socket && isConnected) {
      socket.emit('client:register', { role: 'buzzer', teamId: null });
    }
    renderScreens();
  }

  function vibratePattern(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (_err) {}
  }

  /* ========================================================================
     RENDER TEAM PICKER & 5 VISUAL BUZZER STATES
     ======================================================================== */

  function renderConnectionBadges() {
    var badge = document.getElementById('buzzer-conn-select');
    if (badge) {
      badge.classList.toggle('is-online', isConnected);
      badge.classList.toggle('is-offline', !isConnected);
      var lbl = badge.querySelector('.conn-label');
      if (lbl) lbl.textContent = isConnected ? 'Đã kết nối máy chủ LAN ✓' : 'Đang kết nối lại máy chủ...';
    }

    var mini = document.getElementById('bz-conn-pill');
    if (mini) {
      mini.classList.toggle('is-online', isConnected);
      mini.classList.toggle('is-offline', !isConnected);
      mini.textContent = isConnected ? '● Online' : '○ Mất mạng';
    }
  }

  function renderScreens() {
    var selectScreen = document.getElementById('buzzer-select-screen');
    var playScreen = document.getElementById('buzzer-play-screen');
    if (!selectScreen || !playScreen) return;

    var inGame = selectedTeamId !== null;
    selectScreen.hidden = inGame;
    playScreen.hidden = !inGame;

    renderConnectionBadges();

    if (!state) return;

    if (!inGame) {
      renderTeamGrid();
    } else {
      renderPlayArena();
    }
  }

  function renderTeamGrid() {
    var grid = document.getElementById('buzzer-team-grid');
    if (!grid || !state) return;

    grid.innerHTML = (state.teams || []).map(function (t) {
      var hasDevice = Number(t.onlineCount || 0) > 0;
      return (
        '<button type="button" class="team-pick-btn' + (hasDevice ? ' has-device' : '') + '" data-choose-team="' + t.id + '">' +
          '<span class="team-pick-name">' + escapeHtml(t.name) + '</span>' +
          '<span class="team-pick-score">' + t.totalScore + ' điểm</span>' +
          '<span class="team-pick-status">' + (hasDevice ? '● Đang online (' + t.onlineCount + ')' : '○ Chưa chọn') + '</span>' +
        '</button>'
      );
    }).join('');
  }

  function getSceneDisplayName(scene) {
    if (scene === 'round1') return 'Đợt 1 • Câu ' + (state.round1.currentIndex + 1) + '/20';
    if (scene === 'summary1') return 'Bảng Điểm Đợt 1';
    if (scene === 'round2') return state.round2.activeRowId ? 'Đợt 2 • Hàng ' + state.round2.activeRowId : 'Đợt 2 • Giải Mã Ô Chữ';
    if (scene === 'summary2') return 'Bảng Tổng Kết Chung Cuộc';
    return 'Màn hình chờ';
  }

  function renderPlayArena() {
    if (!state || selectedTeamId === null) return;
    var myTeam = (state.teams || []).find(function (t) { return t.id === selectedTeamId; });
    if (!myTeam) return;

    var nameEl = document.getElementById('bz-team-name');
    var scoreEl = document.getElementById('bz-team-score');
    var roundEl = document.getElementById('bz-round-label');
    if (nameEl) nameEl.textContent = myTeam.name;
    if (scoreEl) scoreEl.textContent = String(myTeam.totalScore);
    if (roundEl) roundEl.textContent = getSceneDisplayName(state.activeScene);

    renderTimerPill(state.timer);

    // Compute exact 1 of 5 Visual States for Main Buzzer
    var btn = document.getElementById('bz-main-btn');
    var icon = document.getElementById('bz-main-icon');
    var title = document.getElementById('bz-main-title');
    var sub = document.getElementById('bz-main-sub');
    if (!btn || !icon || !title || !sub) return;

    var bz = state.buzzer || {};
    var activeBuzz = bz.activeBuzz;
    var locked = Array.isArray(bz.lockedTeamIds) && bz.lockedTeamIds.indexOf(selectedTeamId) !== -1;
    var inPlayableRound = state.activeScene === 'round1' || state.activeScene === 'round2';

    btn.className = 'buzzer-main-btn';

    if (activeBuzz && activeBuzz.teamId === selectedTeamId) {
      // STATE 3: Giành quyền thành công!
      btn.classList.add('state-won');
      btn.disabled = true;
      icon.textContent = activeBuzz.kind === 'r2_keyword' ? '⚡' : '👑';
      title.textContent = activeBuzz.kind === 'r2_keyword'
        ? 'ĐỘI BẠN GIÀNH QUYỀN ĐOÁN TỪ KHÓA!'
        : 'ĐỘI BẠN GIÀNH QUYỀN TRẢ LỜI!';
      sub.textContent = 'Hãy trả lời câu hỏi cùng MC!';
    } else if (activeBuzz && activeBuzz.teamId !== selectedTeamId) {
      // STATE 4: Đội khác nhanh hơn!
      btn.classList.add('state-other');
      // Keep pointerdown clickable ONLY if not yet in queue so server can measure exact ms delay!
      var myQueueEntry = (bz.queue || []).find(function (q) { return q.teamId === selectedTeamId; });
      btn.disabled = Boolean(myQueueEntry || locked);
      icon.textContent = '⏱️';
      title.textContent = activeBuzz.teamName.toUpperCase() + ' ĐÃ BẤM NHANH HƠN';
      sub.textContent = myQueueEntry
        ? 'Đội bạn chậm hơn ' + (myQueueEntry.deltaMs / 1000).toFixed(2) + ' giây'
        : 'Chờ MC phán quyết hoặc mở lại lượt';
    } else if (locked && inPlayableRound) {
      // STATE 5: Bị khóa lượt!
      btn.classList.add('state-locked');
      btn.disabled = true;
      icon.textContent = '🚫';
      title.textContent = 'ĐỘI BẠN ĐÃ MẤT LƯỢT Ở CÂU NÀY';
      sub.textContent = 'Chờ chuyển sang câu hỏi / hàng ngang tiếp theo';
    } else if (bz.open && inPlayableRound && isConnected) {
      // STATE 2: Sẵn sàng!
      btn.classList.add('state-ready');
      btn.disabled = false;
      icon.textContent = '🔔';
      title.textContent = 'NHẤN CHUÔNG GIÀNH QUYỀN!';
      sub.textContent = 'Chạm ngay vào nút đỏ để giành quyền trả lời';
    } else {
      // STATE 1: Chờ mở chuông!
      btn.classList.add('state-waiting');
      btn.disabled = true;
      icon.textContent = '🔒';
      title.textContent = 'CHỜ MỞ CHUÔNG';
      sub.textContent = inPlayableRound ? 'Chờ MC mở chuông cho lượt này...' : 'Chờ MC chuyển sang Đợt thi...';
    }

    // Round 2 Special Gold Secondary Button: "⚡ ĐOÁN TỪ KHÓA TÁI SINH"
    var kwWrap = document.getElementById('bz-keyword-wrap');
    var kwBtn = document.getElementById('bz-keyword-btn');
    var kwSub = document.getElementById('bz-keyword-sub');
    if (kwWrap && kwBtn && kwSub) {
      var showKw = state.activeScene === 'round2' && !state.round2.keywordRevealed;
      kwWrap.hidden = !showKw;
      if (showKw) {
        kwBtn.className = 'buzzer-keyword-btn';
        if (myTeam.keywordLocked) {
          kwBtn.classList.add('is-locked-kw');
          kwBtn.disabled = true;
          kwSub.textContent = 'Đội bạn đã đoán sai và bị khóa quyền đoán từ khóa';
        } else if (!bz.keywordOpen || Boolean(activeBuzz) || !isConnected) {
          kwBtn.classList.add('is-disabled');
          kwBtn.disabled = true;
          kwSub.textContent = activeBuzz
            ? activeBuzz.teamName + ' đang giữ quyền trả lời'
            : 'Chờ MC bật quyền đoán từ khóa dọc';
        } else {
          kwBtn.disabled = false;
          kwSub.textContent = 'Đúng +' + state.scoring.r2KeywordCorrect + 'đ | Sai ' + state.scoring.r2KeywordWrong + 'đ & khóa quyền';
        }
      }
    }
  }

  function renderTimerPill(t) {
    var pill = document.getElementById('bz-timer-pill');
    if (!pill || !t) return;
    pill.hidden = !t.visible;
    if (t.visible) {
      var sec = Math.max(0, Math.ceil(t.remainingMs / 1000));
      pill.textContent = t.expired || t.remainingMs <= 0 ? 'HẾT GIỜ' : sec + 's';
      pill.classList.toggle('is-urgent', Boolean(t.running && sec <= 3));
    }
  }

  /* ========================================================================
     EVENTS & BOOTSTRAP
     ======================================================================== */

  function bindEvents() {
    var grid = document.getElementById('buzzer-team-grid');
    if (grid) {
      grid.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-choose-team]') : null;
        if (!btn) return;
        vibratePattern(40);
        chooseTeam(Number(btn.getAttribute('data-choose-team')));
      });
    }

    var switchBtn = document.getElementById('bz-switch-team-btn');
    if (switchBtn) {
      switchBtn.addEventListener('click', function () {
        leaveTeam();
      });
    }

    // Zero-delay pointerdown on Main Buzzer!
    var mainBtn = document.getElementById('bz-main-btn');
    if (mainBtn) {
      mainBtn.addEventListener('pointerdown', function (ev) {
        if (mainBtn.disabled || selectedTeamId === null || !socket || !isConnected) return;
        ev.preventDefault();
        vibratePattern(80);
        socket.emit('buzzer:press', { teamId: selectedTeamId, kind: 'main' });
      });
    }

    // Zero-delay pointerdown on Round 2 Gold Keyword Button!
    var kwBtn = document.getElementById('bz-keyword-btn');
    if (kwBtn) {
      kwBtn.addEventListener('pointerdown', function (ev) {
        if (kwBtn.disabled || selectedTeamId === null || !socket || !isConnected) return;
        ev.preventDefault();
        vibratePattern([60, 40, 100]);
        socket.emit('buzzer:press', { teamId: selectedTeamId, kind: 'keyword' });
      });
    }
  }

  function initBuzzer() {
    selectedTeamId = loadSavedTeamId();
    bindEvents();
    renderScreens();

    socket = global.io();
    socket.on('connect', function () {
      isConnected = true;
      socket.emit('client:register', { role: 'buzzer', teamId: selectedTeamId });
      if (selectedTeamId !== null) requestWakeLock();
      renderScreens();
    });

    socket.on('disconnect', function () {
      isConnected = false;
      renderScreens();
    });

    socket.on('state:sync', function (serverState) {
      state = serverState;
      renderScreens();
    });

    socket.on('timer:tick', function (t) {
      if (state) state.timer = t;
      renderTimerPill(t);
    });
  }

  global.addEventListener('DOMContentLoaded', initBuzzer);
})(window);
