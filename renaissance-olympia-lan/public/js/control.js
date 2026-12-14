/* ==========================================================================
   RENAISSANCE OLYMPIA LAN — MC DIRECTOR CLIENT (public/js/control.js)
   Socket.IO | Offline QR/IPv4 Switcher | 1-Click Judge | 10-Step Undo
   Input-safe shortcuts | Auto-blur buttons | Draft-string numeric inputs
   ========================================================================== */

(function (global) {
  'use strict';

  var OPTION_LABELS = ['A', 'B', 'C', 'D'];
  var DURATION_MS = 15000;
  var data = global.GAME_DATA;
  var socket = null;
  var state = null;
  var toastTimer = null;
  var setupDrawerManuallyToggled = false;
  var focusedInputIds = Object.create(null);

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
    toastTimer = setTimeout(function () { el.classList.remove('is-visible'); }, 2400);
  }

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

  /* ========================================================================
     LAN IPv4 & OFFLINE QR CODE LOADER
     ======================================================================== */

  function loadNetworkQr() {
    global.fetch('/api/network')
      .then(function (r) { return r.json(); })
      .then(function (info) {
        var select = document.getElementById('ctrl-ip-select');
        var manual = document.getElementById('ctrl-ip-manual');
        if (select && Array.isArray(info.interfaces)) {
          select.innerHTML = info.interfaces.map(function (item) {
            return '<option value="' + escapeHtml(item.address) + '">' +
              escapeHtml(item.address + ' — ' + item.iface + ' [' + item.kindLabel + ']') +
            '</option>';
          }).join('');
          select.value = info.recommendedIp;
        }
        if (manual) manual.value = info.recommendedIp || '';
        applyQrDisplay(info.buzzerUrl, info.qrDataUrl);
      })
      .catch(function () {
        var urlEl = document.getElementById('ctrl-buzzer-url');
        if (urlEl) urlEl.textContent = global.location.origin + '/buzzer';
      });
  }

  function updateQrForIp(ip) {
    if (!ip || !ip.trim()) return;
    global.fetch('/api/qr?ip=' + encodeURIComponent(ip.trim()))
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.qrDataUrl) {
          applyQrDisplay(res.url, res.qrDataUrl);
          showToast('Đã cập nhật mã QR sang: ' + res.url);
        }
      })
      .catch(function () {
        showToast('Không thể tạo mã QR cho IP này');
      });
  }

  function applyQrDisplay(url, dataUrl) {
    var img = document.getElementById('ctrl-qr-img');
    var urlEl = document.getElementById('ctrl-buzzer-url');
    if (img && dataUrl) img.src = dataUrl;
    if (urlEl && url) urlEl.textContent = url;
  }

  /* ========================================================================
     STATIC DOM BUILDERS
     ======================================================================== */

  function buildStaticLists() {
    // 1..20 Quick Grid
    var qGrid = document.getElementById('r1-ctrl-qgrid');
    if (qGrid) {
      qGrid.innerHTML = data.round1.map(function (q, idx) {
        return '<button type="button" class="r1-qbtn" data-q-idx="' + idx + '" title="' + escapeHtml(q.stage) + '">' + q.id + '</button>';
      }).join('');
    }

    // 4 Teams Manager Cards
    var teamsGrid = document.getElementById('ctrl-teams-grid');
    if (teamsGrid) {
      teamsGrid.innerHTML = [1, 2, 3, 4].map(function (id) {
        return (
          '<div class="team-ctrl-card" data-ctrl-team="' + id + '">' +
            '<div class="tc-top">' +
              '<span class="tc-dot" title="Trạng thái online"></span>' +
              '<input type="text" class="opaque-control tc-name-input" id="tc-name-' + id + '" data-team-rename="' + id + '" value="Đội ' + id + '" autocomplete="off" />' +
              '<span class="tc-total-badge" id="tc-total-' + id + '">0đ</span>' +
            '</div>' +
            '<div class="tc-bottom">' +
              '<span class="tc-split" id="tc-split-' + id + '">Đ1: <strong>0</strong> | Đ2: <strong>0</strong></span>' +
              '<div class="tc-adjust-btns">' +
                '<button type="button" class="ctrl-btn tc-kw-locked-btn" id="tc-kw-unlock-' + id + '" data-unlock-kw="' + id + '" hidden title="Mở lại quyền đoán từ khóa cho đội này">🔒 Khóa TK (Mở)</button>' +
                '<button type="button" class="ctrl-btn" data-adj-team="' + id + '" data-adj-delta="-5">-5</button>' +
                '<button type="button" class="ctrl-btn" data-adj-team="' + id + '" data-adj-delta="5">+5</button>' +
                '<button type="button" class="ctrl-btn ctrl-btn-success" data-adj-team="' + id + '" data-adj-delta="10">+10</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }

    // 7 Rows Table
    var r2List = document.getElementById('r2-ctrl-rows-list');
    if (r2List) {
      r2List.innerHTML = data.round2.rows.map(function (row) {
        return (
          '<div class="r2-row-item" data-ctrl-row="' + row.id + '">' +
            '<div class="r2-ctrl-badge">' + row.id + '</div>' +
            '<div class="r2-ctrl-qcol">' +
              '<div class="r2-ctrl-qmeta">HÀNG ' + row.id + ' • ' + row.letterCount + ' chữ cái (Giao cột dọc ô #' + (row.keyIndex + 1) + ')</div>' +
              '<div class="r2-ctrl-qsummary" title="' + escapeHtml(row.question) + '">' + escapeHtml(stripR2Prefix(row.question)) + '</div>' +
            '</div>' +
            '<div class="r2-ctrl-answer">' + formatAnswerHighlightHtml(row) + '</div>' +
            '<div data-ctrl-status="' + row.id + '"><span class="r2-status-tag st-hidden">Chưa mở</span></div>' +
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

  /* ========================================================================
     RENDER ALL UI FROM SERVER STATE
     ======================================================================== */

  function renderAll(st) {
    state = st;

    // Auto-collapse setup drawer once leaving standby unless user opened it
    var drawer = document.getElementById('ctrl-setup-drawer');
    if (drawer && !setupDrawerManuallyToggled) {
      drawer.hidden = st.activeScene !== 'standby';
    }

    renderTopbar(st);
    renderScoringConfig(st);
    renderJudgeDeck(st);
    renderTeamsGrid(st);
    renderScenesVisibility(st);
    renderRound1(st);
    renderRound2(st);
    if (st.timer) renderTimer(st.timer);
  }

  function renderTopbar(st) {
    document.querySelectorAll('[data-scene-btn]').forEach(function (btn) {
      var active = btn.getAttribute('data-scene-btn') === st.activeScene;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    var pill = document.getElementById('ctrl-stage-status');
    if (pill && st.presence) {
      var live = st.presence.stageCount > 0;
      pill.classList.toggle('status-connected', live);
      pill.classList.toggle('status-waiting', !live);
      var txt = pill.querySelector('.status-text');
      if (txt) {
        if (!live) txt.textContent = 'Chờ /stage';
        else if (st.presence.stageAudioUnlocked) txt.textContent = 'Stage: Sẵn sàng 🔊';
        else txt.textContent = 'Stage: Đã kết nối';
      }
    }

    var muteBtn = document.getElementById('ctrl-mute-btn');
    if (muteBtn) {
      muteBtn.classList.toggle('is-muted', Boolean(st.muted));
      muteBtn.textContent = st.muted ? '🔇 Loa: TẮT' : '🔊 Loa: BẬT';
    }

    var undoBtn = document.getElementById('ctrl-undo-btn');
    if (undoBtn) {
      var count = Number(st.undoCount || 0);
      undoBtn.disabled = count === 0;
      undoBtn.textContent = '↩ Hoàn tác (' + count + ')';
      undoBtn.title = st.undoLastLabel ? 'Hoàn tác: ' + st.undoLastLabel : 'Chưa có thao tác để hoàn tác';
    }
  }

  function renderScoringConfig(st) {
    if (!st.scoring) return;
    document.querySelectorAll('[data-score-key]').forEach(function (input) {
      if (focusedInputIds[input.id]) return; // Preserve draft-string while focused!
      var key = input.getAttribute('data-score-key');
      if (typeof st.scoring[key] === 'number') {
        input.value = String(st.scoring[key]);
      }
    });
    var negCb = document.getElementById('ctrl-allow-negative');
    if (negCb) negCb.checked = Boolean(st.scoring.allowNegative);
  }

  function renderJudgeDeck(st) {
    var bz = st.buzzer || {};
    var activeBuzz = bz.activeBuzz;
    var queue = bz.queue || [];
    var locked = bz.lockedTeamIds || [];

    var card = document.getElementById('ctrl-judge-card');
    var pill = document.getElementById('ctrl-buzzer-state-pill');
    var mainTxt = document.getElementById('ctrl-bw-main');
    var queueTxt = document.getElementById('ctrl-bw-queue');
    var okBtn = document.getElementById('ctrl-judge-correct-btn');
    var badBtn = document.getElementById('ctrl-judge-wrong-btn');
    var reopenBtn = document.getElementById('ctrl-reopen-buzzer-btn');
    var toggleBtn = document.getElementById('ctrl-buzzer-toggle-btn');
    var lockedEl = document.getElementById('ctrl-locked-summary');

    if (card) card.classList.toggle('has-active-buzz', Boolean(activeBuzz));

    if (pill) {
      pill.className = 'pill-tag';
      if (activeBuzz) {
        pill.classList.add('pill-buzz');
        pill.textContent = activeBuzz.kind === 'r2_keyword' ? '⚡ ĐOÁN TỪ KHÓA' : '🔔 ĐANG GIỮ CHUÔNG';
      } else if (bz.open) {
        pill.classList.add('pill-open');
        pill.textContent = '🟢 ĐANG MỞ CHUÔNG';
      } else {
        pill.textContent = '🔒 CHUÔNG ĐÓNG';
      }
    }

    if (mainTxt && queueTxt) {
      if (activeBuzz) {
        var kindLabel = activeBuzz.kind === 'r2_keyword'
          ? 'ĐOÁN TỪ KHÓA DỌC “TÁI SINH”'
          : (activeBuzz.kind === 'r1' ? 'TRẢ LỜI TRẮC NGHIỆM ĐỢT 1' : 'TRẢ LỜI HÀNG NGANG ĐỢT 2');
        mainTxt.textContent = (activeBuzz.kind === 'r2_keyword' ? '⚡ ' : '🔔 ') + activeBuzz.teamName + ' giành quyền — ' + kindLabel;

        if (queue.length > 1) {
          var runners = queue.slice(1).map(function (q) {
            return q.teamName + ' chậm hơn ' + (q.deltaMs / 1000).toFixed(2) + 's';
          }).join(' • ');
          queueTxt.textContent = activeBuzz.teamName + ' giành quyền — ' + runners;
        } else {
          queueTxt.textContent = 'Chưa có đội khác bấm theo sau.';
        }
      } else if (bz.lastOutcome) {
        var lo = bz.lastOutcome;
        var sign = lo.delta > 0 ? '+' + lo.delta : String(lo.delta);
        mainTxt.textContent = (lo.verdict === 'correct' ? '✅ ' : '❌ ') + lo.teamName + ': ' + (lo.verdict === 'correct' ? 'ĐÚNG' : 'SAI') + ' (' + sign + ' điểm)';
        queueTxt.textContent = lo.verdict === 'wrong'
          ? 'Đội vừa sai đã bị khóa lượt — bấm “Mở lại chuông (đội còn lại)” để tiếp tục!'
          : 'Lượt đã chốt — sẵn sàng chuyển câu hỏi tiếp theo.';
      } else if (bz.open) {
        mainTxt.textContent = '🟢 Chuông đang MỞ — chờ 4 đội bấm giành quyền!';
        queueTxt.textContent = 'Đội bấm nhanh nhất sẽ tự khóa chuông và tạm dừng đồng hồ 15s.';
      } else {
        mainTxt.textContent = 'Chưa có đội bấm chuông ở lượt hiện tại';
        queueTxt.textContent = 'Bấm “Mở chuông (M)” khi MC đọc xong câu hỏi.';
      }
    }

    // Dynamic points labels on ✅ ĐÚNG / ❌ SAI buttons
    if (okBtn && badBtn) {
      okBtn.disabled = !activeBuzz;
      badBtn.disabled = !activeBuzz;
      if (activeBuzz) {
        var okPts = activeBuzz.kind === 'r2_keyword'
          ? st.scoring.r2KeywordCorrect
          : (activeBuzz.kind === 'r1' ? st.scoring.r1Correct : st.scoring.r2RowCorrect);
        var badPts = activeBuzz.kind === 'r2_keyword'
          ? st.scoring.r2KeywordWrong
          : (activeBuzz.kind === 'r1' ? st.scoring.r1Wrong : st.scoring.r2RowWrong);
        okBtn.textContent = '✅ ĐÚNG (' + (okPts >= 0 ? '+' + okPts : okPts) + 'đ)';
        badBtn.textContent = '❌ SAI (' + badPts + 'đ' + (activeBuzz.kind === 'r2_keyword' ? ' & khóa' : '') + ')';
      } else {
        okBtn.textContent = '✅ ĐÚNG';
        badBtn.textContent = '❌ SAI';
      }
    }

    if (reopenBtn) {
      var canReopen = (st.activeScene === 'round1' || st.activeScene === 'round2') && locked.length < 4;
      reopenBtn.disabled = !canReopen;
    }

    if (toggleBtn) {
      toggleBtn.textContent = bz.open ? '🔒 Khóa chuông (M)' : '🟢 Mở chuông (M)';
    }

    if (lockedEl) {
      if (locked.length === 0) {
        lockedEl.textContent = 'Chưa có đội bị khóa lượt';
      } else {
        var names = locked.map(function (tid) {
          var t = (st.teams || []).find(function (x) { return x.id === tid; });
          return t ? t.name : 'Đội ' + tid;
        }).join(', ');
        lockedEl.textContent = 'Khóa lượt câu này: ' + names;
      }
    }
  }

  function renderTeamsGrid(st) {
    var onlineCount = 0;
    var activeBuzz = st.buzzer && st.buzzer.activeBuzz;

    (st.teams || []).forEach(function (team) {
      var isOnline = Number(team.onlineCount || 0) > 0;
      if (isOnline) onlineCount++;

      var card = document.querySelector('[data-ctrl-team="' + team.id + '"]');
      if (!card) return;
      card.classList.toggle('is-online', isOnline);
      card.classList.toggle('is-buzzing', Boolean(activeBuzz && activeBuzz.teamId === team.id));

      var nameInput = document.getElementById('tc-name-' + team.id);
      if (nameInput && !focusedInputIds[nameInput.id]) {
        nameInput.value = team.name;
      }
      var totalEl = document.getElementById('tc-total-' + team.id);
      var splitEl = document.getElementById('tc-split-' + team.id);
      var kwUnlockBtn = document.getElementById('tc-kw-unlock-' + team.id);
      if (totalEl) totalEl.textContent = team.totalScore + 'đ';
      if (splitEl) splitEl.innerHTML = 'Đ1: <strong>' + team.scoreRound1 + '</strong> | Đ2: <strong>' + team.scoreRound2 + '</strong>';
      if (kwUnlockBtn) kwUnlockBtn.hidden = !team.keywordLocked;
    });

    var onlineSum = document.getElementById('ctrl-online-summary');
    if (onlineSum) onlineSum.textContent = onlineCount + '/4 đội online';
  }

  function renderScenesVisibility(st) {
    document.querySelectorAll('.control-scene').forEach(function (sec) {
      sec.hidden = sec.getAttribute('data-scene') !== st.activeScene;
    });
  }

  function renderRound1(st) {
    var r1 = st.round1;
    var q = data.round1[r1.currentIndex] || data.round1[0];
    if (!q) return;

    document.querySelectorAll('.r1-qbtn').forEach(function (btn) {
      var idx = Number(btn.getAttribute('data-q-idx'));
      var itemQ = data.round1[idx];
      btn.classList.toggle('is-current', idx === r1.currentIndex);
      btn.classList.toggle('is-done', Boolean(r1.results && r1.results[itemQ.id]));
    });

    var prevBtn = document.getElementById('r1-btn-prev');
    var nextBtn = document.getElementById('r1-btn-next');
    if (prevBtn) prevBtn.disabled = r1.currentIndex <= 0;
    if (nextBtn) nextBtn.disabled = r1.currentIndex >= data.round1.length - 1;

    var stageLbl = document.getElementById('r1-mc-stage-label');
    var statusTag = document.getElementById('r1-mc-status-tag');
    var mcQ = document.getElementById('r1-mc-question-text');
    var mcOpts = document.getElementById('r1-mc-options-list');
    var mcExp = document.getElementById('r1-mc-explanation-text');

    if (stageLbl) stageLbl.textContent = q.stage + ' • Câu ' + q.id + ' / ' + data.round1.length;
    if (statusTag) {
      statusTag.textContent = !r1.questionVisible
        ? 'Đang ẩn câu hỏi'
        : (r1.answerRevealed ? 'Đã chốt đáp án & Dẫn giải' : 'Đang chiếu trên /stage');
    }
    if (mcQ) mcQ.textContent = 'Câu ' + q.id + '. ' + q.question;
    if (mcExp) mcExp.textContent = q.explanation;

    if (mcOpts) {
      mcOpts.innerHTML = q.options.map(function (optText, idx) {
        var isRight = idx === q.correctIndex;
        var isPick = r1.selectedOption === idx;
        return (
          '<div class="r1-mc-opt' + (isRight ? ' is-right' : '') + (isPick ? ' is-team-pick' : '') + '">' +
            '<span class="r1-mc-opt-key">' + OPTION_LABELS[idx] + '</span>' +
            '<span>' + escapeHtml(optText) + '</span>' +
            '<span class="r1-mc-opt-tags">' +
              (isPick ? '<span class="mc-tag mc-tag-pick">Đội chọn</span>' : '') +
              (isRight ? '<span class="mc-tag mc-tag-ok">Đáp án đúng</span>' : '') +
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

    var openBuzzBtn = document.getElementById('r1-btn-open-buzz');
    if (openBuzzBtn) {
      openBuzzBtn.textContent = st.buzzer && st.buzzer.open ? '🔒 Khóa chuông (M)' : '🔔 Mở chuông (M)';
    }
  }

  function renderRound2(st) {
    var r2 = st.round2;
    data.round2.rows.forEach(function (row) {
      var item = document.querySelector('[data-ctrl-row="' + row.id + '"]');
      var stCell = document.querySelector('[data-ctrl-status="' + row.id + '"]');
      if (!item || !stCell) return;

      var isRevealed = Boolean(r2.revealedRows[row.id]);
      var isWrong = Boolean(r2.wrongRows[row.id]) && !isRevealed;
      var isAsking = r2.activeRowId === row.id && r2.showQuestion && !r2.keywordRevealed;

      item.classList.toggle('is-asking', isAsking);
      item.classList.toggle('is-revealed', isRevealed);
      item.classList.toggle('is-wrong', isWrong);

      if (isRevealed) stCell.innerHTML = '<span class="r2-status-tag st-revealed">Đã mở</span>';
      else if (isWrong) stCell.innerHTML = '<span class="r2-status-tag st-wrong">Trả lời sai</span>';
      else if (isAsking) stCell.innerHTML = '<span class="r2-status-tag st-asking">Đang hỏi</span>';
      else stCell.innerHTML = '<span class="r2-status-tag st-hidden">Chưa mở</span>';

      var hideBtn = item.querySelector('[data-r2-act="hide"]');
      if (hideBtn) hideBtn.disabled = !isRevealed && !isWrong;
    });

    var bzRowBtn = document.getElementById('r2-btn-buzz-row');
    if (bzRowBtn) {
      bzRowBtn.textContent = st.buzzer && st.buzzer.open ? '🔒 Khóa chuông Hàng ngang (M)' : '🔔 Mở chuông Hàng ngang (M)';
    }

    var bzKwBtn = document.getElementById('r2-btn-buzz-kw');
    if (bzKwBtn) {
      var kwOpen = Boolean(st.buzzer && st.buzzer.keywordOpen);
      bzKwBtn.textContent = kwOpen ? '⚡ Nút đoán Từ khóa: ĐANG BẬT' : '⚡ Nút đoán Từ khóa: ĐANG TẮT';
      bzKwBtn.classList.toggle('ctrl-btn-success', kwOpen);
      bzKwBtn.classList.toggle('ctrl-btn-gold', !kwOpen);
    }
  }

  function renderTimer(t) {
    if (!t) return;
    var sec = Math.max(0, Math.ceil(t.remainingMs / 1000));
    var pct = Math.max(0, Math.min(100, (t.remainingMs / DURATION_MS) * 100));
    var isUrgent = Boolean(t.running && sec <= 3 && sec > 0);
    var isExpired = Boolean(t.expired || t.remainingMs <= 0);

    ['r1', 'r2'].forEach(function (prefix) {
      var match = t.scope === (prefix === 'r1' ? 'round1' : 'round2');
      var big = document.getElementById(prefix + '-timer-big');
      var bar = document.getElementById(prefix + '-timer-bar');
      var badge = document.getElementById(prefix + '-timer-badge');
      var toggle = document.getElementById(prefix + '-btn-timer-toggle');
      var pause = document.getElementById(prefix + '-btn-timer-pause');
      if (!big || !bar) return;

      var dispSec = match ? sec : 15;
      var dispPct = match ? pct : 100;
      var showUrg = match && isUrgent;
      var showExp = match && isExpired;
      var showRun = match && t.running;

      big.textContent = showExp ? 'HẾT GIỜ' : dispSec + 's';
      big.classList.toggle('is-urgent', showUrg);
      big.classList.toggle('is-expired', showExp);
      bar.style.width = dispPct.toFixed(1) + '%';
      bar.classList.toggle('is-urgent', showUrg || showExp);

      if (badge) badge.textContent = showExp ? 'Hết giờ' : (showRun ? 'Đang chạy' : (match && t.remainingMs < DURATION_MS ? 'Tạm dừng' : 'Sẵn sàng'));
      if (toggle) toggle.textContent = showRun ? '⏸ Tạm dừng (T)' : (showExp ? '▶ Chạy lại 15s (T)' : '▶ Bắt đầu 15s (T)');
      if (pause) pause.disabled = !showRun;
    });
  }

  /* ========================================================================
     EVENT BINDINGS (Auto-Blur + Draft-String Numeric Inputs + Safe Shortcuts)
     ======================================================================== */

  function bindEvents() {
    // Auto-blur EVERY clicked button so Spacebar never re-triggers a focused button
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (btn && typeof btn.blur === 'function') {
        setTimeout(function () { btn.blur(); }, 0);
      }
    }, true);

    function onClick(id, fn) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    }

    // Track focused inputs so server syncs never overwrite active draft typing
    document.addEventListener('focusin', function (ev) {
      if (ev.target && ev.target.id) focusedInputIds[ev.target.id] = true;
    });
    document.addEventListener('focusout', function (ev) {
      if (ev.target && ev.target.id) delete focusedInputIds[ev.target.id];
    });

    // Scene navigation
    document.querySelectorAll('[data-scene-btn], [data-jump-scene]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var scene = btn.getAttribute('data-scene-btn') || btn.getAttribute('data-jump-scene');
        socket.emit('control:scene', { scene: scene });
      });
    });

    // Topbar tools
    onClick('ctrl-toggle-setup-btn', function () {
      var drawer = document.getElementById('ctrl-setup-drawer');
      if (!drawer) return;
      setupDrawerManuallyToggled = true;
      drawer.hidden = !drawer.hidden;
    });

    onClick('ctrl-open-stage-btn', function () {
      global.open('/stage', 'renaissance_lan_stage', 'width=1280,height=720');
      showToast('Đã mở /stage — kéo sang máy chiếu và nhấn F11.');
    });

    onClick('ctrl-open-buzzer-btn', function () {
      global.open('/buzzer', '_blank');
    });

    onClick('ctrl-mute-btn', function () {
      if (state) socket.emit('control:mute', { muted: !state.muted });
    });

    onClick('ctrl-test-sfx-btn', function () {
      socket.emit('control:sfx', { cue: 'unlock' });
      showToast('Đã gửi âm thanh thử sang /stage');
    });

    onClick('ctrl-undo-btn', function () {
      socket.emit('control:undo');
      showToast('Đã hoàn tác bước vừa rồi!');
    });

    onClick('ctrl-match-reset-btn', function () {
      var ok = global.confirm('Xác nhận RESET TOÀN BỘ TRẬN ĐẤU (xóa điểm 4 đội, xóa state.json và đưa về Màn hình Chờ)?');
      if (!ok) return;
      socket.emit('control:match:reset');
      showToast('Đã Reset toàn bộ trận đấu & xóa trắng state.json');
    });

    // LAN IPv4 selector & manual override
    var ipSelect = document.getElementById('ctrl-ip-select');
    if (ipSelect) {
      ipSelect.addEventListener('change', function () {
        var manual = document.getElementById('ctrl-ip-manual');
        if (manual) manual.value = ipSelect.value;
        updateQrForIp(ipSelect.value);
      });
    }

    onClick('ctrl-ip-apply-btn', function () {
      var manual = document.getElementById('ctrl-ip-manual');
      if (manual) updateQrForIp(manual.value);
    });

    var manualInput = document.getElementById('ctrl-ip-manual');
    if (manualInput) {
      manualInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          updateQrForIp(manualInput.value);
          manualInput.blur();
        }
      });
    }

    // Scoring rules draft-string numeric inputs (allows empty "" & "-" while typing; clamps on blur/Enter!)
    document.querySelectorAll('[data-score-key]').forEach(function (input) {
      var key = input.getAttribute('data-score-key');
      input.addEventListener('input', function () {
        var cleaned = input.value.replace(/(?!^-)[^\d]/g, '');
        if (input.value !== cleaned) input.value = cleaned;
      });
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          input.blur();
        } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
          ev.preventDefault();
          var cur = Number(input.value);
          var base = isNaN(cur) ? 0 : cur;
          var nextVal = Math.max(-500, Math.min(500, base + (ev.key === 'ArrowUp' ? 5 : -5)));
          input.value = String(nextVal);
          var p = {};
          p[key] = nextVal;
          socket.emit('control:scoring:update', p);
        }
      });
      input.addEventListener('blur', function () {
        var raw = input.value.trim();
        var parsed = (raw === '' || raw === '-') ? 0 : Number(raw);
        var clamped = Math.max(-500, Math.min(500, isNaN(parsed) ? 0 : Math.round(parsed)));
        input.value = String(clamped);
        var p = {};
        p[key] = clamped;
        socket.emit('control:scoring:update', p);
      });
    });

    var negCb = document.getElementById('ctrl-allow-negative');
    if (negCb) {
      negCb.addEventListener('change', function () {
        socket.emit('control:scoring:update', { allowNegative: negCb.checked });
      });
    }

    // Buzzer Judge Buttons
    onClick('ctrl-judge-correct-btn', function () { socket.emit('control:judge', { verdict: 'correct' }); });
    onClick('ctrl-judge-wrong-btn', function () { socket.emit('control:judge', { verdict: 'wrong' }); });
    onClick('ctrl-reopen-buzzer-btn', function () {
      socket.emit('control:buzzer:reopenRemaining');
      showToast('Đã mở lại chuông cho các đội còn lại!');
    });
    onClick('ctrl-buzzer-toggle-btn', function () { socket.emit('control:buzzer:toggle', {}); });
    onClick('ctrl-buzzer-clear-btn', function () {
      socket.emit('control:buzzer:clearLocks');
      showToast('Đã xóa toàn bộ khóa lượt câu này');
    });

    // 4-Team Rename & Manual Score +/-
    var teamsGrid = document.getElementById('ctrl-teams-grid');
    if (teamsGrid) {
      teamsGrid.addEventListener('change', function (ev) {
        var inp = ev.target && ev.target.closest ? ev.target.closest('[data-team-rename]') : null;
        if (!inp) return;
        socket.emit('control:team:rename', {
          teamId: Number(inp.getAttribute('data-team-rename')),
          name: inp.value
        });
      });

      teamsGrid.addEventListener('keydown', function (ev) {
        var inp = ev.target && ev.target.closest ? ev.target.closest('[data-team-rename]') : null;
        if (inp && ev.key === 'Enter') {
          ev.preventDefault();
          inp.blur();
        }
      });

      teamsGrid.addEventListener('click', function (ev) {
        var adj = ev.target && ev.target.closest ? ev.target.closest('[data-adj-team]') : null;
        if (adj) {
          socket.emit('control:team:adjustScore', {
            teamId: Number(adj.getAttribute('data-adj-team')),
            delta: Number(adj.getAttribute('data-adj-delta'))
          });
          return;
        }
        var unl = ev.target && ev.target.closest ? ev.target.closest('[data-unlock-kw]') : null;
        if (unl) {
          socket.emit('control:buzzer:unlockKeywordTeam', {
            teamId: Number(unl.getAttribute('data-unlock-kw'))
          });
          showToast('Đã mở lại quyền đoán từ khóa cho đội!');
        }
      });
    }

    // Round 1 Actions
    var qGrid = document.getElementById('r1-ctrl-qgrid');
    if (qGrid) {
      qGrid.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-q-idx]') : null;
        if (btn) socket.emit('control:r1:select', { index: Number(btn.getAttribute('data-q-idx')) });
      });
    }

    onClick('r1-btn-prev', function () {
      if (state) socket.emit('control:r1:select', { index: state.round1.currentIndex - 1 });
    });
    onClick('r1-btn-next', function () {
      if (state) socket.emit('control:r1:select', { index: state.round1.currentIndex + 1 });
    });
    onClick('r1-btn-show-q', function () { socket.emit('control:r1:visibility', { visible: true }); });
    onClick('r1-btn-hide-q', function () { socket.emit('control:r1:visibility', { visible: false }); });
    onClick('r1-btn-open-buzz', function () { socket.emit('control:buzzer:toggle', {}); });
    onClick('r1-btn-clear-pick', function () { socket.emit('control:r1:pick', { option: null }); });
    onClick('r1-btn-reveal', function () { socket.emit('control:r1:reveal'); });
    onClick('r1-btn-reset', function () {
      if (global.confirm('Xác nhận Reset toàn bộ Đợt 1 về Câu 1/20?')) {
        socket.emit('control:r1:reset');
      }
    });

    document.querySelectorAll('[data-pick-opt]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        socket.emit('control:r1:pick', { option: Number(btn.getAttribute('data-pick-opt')) });
      });
    });

    onClick('r1-btn-timer-toggle', function () { socket.emit('control:timer', { action: 'toggle', scope: 'round1' }); });
    onClick('r1-btn-timer-pause', function () { socket.emit('control:timer', { action: 'pause', scope: 'round1' }); });
    onClick('r1-btn-timer-reset', function () { socket.emit('control:timer', { action: 'reset', scope: 'round1' }); });

    // Round 2 Actions
    var r2List = document.getElementById('r2-ctrl-rows-list');
    if (r2List) {
      r2List.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-r2-act]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-r2-act');
        var rowId = Number(btn.getAttribute('data-row'));
        if (act === 'select') socket.emit('control:r2:selectRow', { rowId: rowId });
        else if (act === 'reveal') socket.emit('control:r2:revealRow', { rowId: rowId });
        else if (act === 'wrong') socket.emit('control:r2:markWrong', { rowId: rowId });
        else if (act === 'hide') socket.emit('control:r2:hideRow', { rowId: rowId });
      });
    }

    onClick('r2-btn-buzz-row', function () { socket.emit('control:buzzer:toggle', {}); });
    onClick('r2-btn-buzz-kw', function () { socket.emit('control:buzzer:toggleKeyword', {}); });
    onClick('r2-btn-hide-q', function () { socket.emit('control:r2:hideQuestion'); });
    onClick('r2-btn-pulse-col', function () {
      socket.emit('control:r2:pulseColumn');
      showToast('Đã chạy hào quang gợi ý cột dọc!');
    });
    onClick('r2-btn-reveal-kw', function () {
      socket.emit('control:r2:revealKeyword');
      showToast('Mở từ khóa TÁI SINH (Hàng 2 tự chuẩn hóa Ả → Á)!');
    });
    onClick('r2-btn-reveal-all', function () { socket.emit('control:r2:revealAll'); });
    onClick('r2-btn-reset', function () {
      if (global.confirm('Xác nhận Reset Đợt 2 (ẩn toàn bộ 7 hàng & mở lại khóa đoán từ khóa)?')) {
        socket.emit('control:r2:reset');
      }
    });

    onClick('r2-btn-timer-toggle', function () { socket.emit('control:timer', { action: 'toggle', scope: 'round2' }); });
    onClick('r2-btn-timer-pause', function () { socket.emit('control:timer', { action: 'pause', scope: 'round2' }); });
    onClick('r2-btn-timer-reset', function () { socket.emit('control:timer', { action: 'reset', scope: 'round2' }); });

    // Keyboard Shortcuts — STRICTLY DISABLED while focused in <input>/<textarea>/<select>
    document.addEventListener('keydown', function (ev) {
      var target = ev.target;
      var tag = target && target.tagName ? target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) {
        return;
      }
      if (!state || ev.ctrlKey || ev.altKey || ev.metaKey) return;

      var k = ev.key.toLowerCase();

      if (state.activeScene === 'round1') {
        if (k === 'a' || ev.key === '1') { ev.preventDefault(); socket.emit('control:r1:pick', { option: 0 }); return; }
        if (k === 'b' || ev.key === '2') { ev.preventDefault(); socket.emit('control:r1:pick', { option: 1 }); return; }
        if (k === 'c' || ev.key === '3') { ev.preventDefault(); socket.emit('control:r1:pick', { option: 2 }); return; }
        if (k === 'd' || ev.key === '4') { ev.preventDefault(); socket.emit('control:r1:pick', { option: 3 }); return; }
        if (k === 'm') { ev.preventDefault(); socket.emit('control:buzzer:toggle', {}); return; }
        if (ev.code === 'Space' || ev.key === ' ') { ev.preventDefault(); socket.emit('control:r1:reveal'); return; }
        if (k === 't') { ev.preventDefault(); socket.emit('control:timer', { action: 'toggle', scope: 'round1' }); return; }
        if (ev.key === 'ArrowRight') { ev.preventDefault(); socket.emit('control:r1:select', { index: state.round1.currentIndex + 1 }); return; }
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); socket.emit('control:r1:select', { index: state.round1.currentIndex - 1 }); return; }
      } else if (state.activeScene === 'round2') {
        if (ev.key >= '1' && ev.key <= '7') { ev.preventDefault(); socket.emit('control:r2:selectRow', { rowId: Number(ev.key) }); return; }
        if (ev.code === 'Space' || ev.key === ' ') {
          ev.preventDefault();
          if (state.round2.activeRowId) socket.emit('control:r2:revealRow', { rowId: state.round2.activeRowId });
          else showToast('Chọn 1 hàng ngang (1–7) trước khi nhấn Space.');
          return;
        }
        if (k === 'm') { ev.preventDefault(); socket.emit('control:buzzer:toggle', {}); return; }
        if (k === 't') { ev.preventDefault(); socket.emit('control:timer', { action: 'toggle', scope: 'round2' }); return; }
        if (k === 'h') { ev.preventDefault(); socket.emit('control:r2:hideQuestion'); return; }
      }
    });
  }

  function initControl() {
    buildStaticLists();
    loadNetworkQr();
    bindEvents();

    socket = global.io();
    socket.on('connect', function () {
      socket.emit('client:register', { role: 'control' });
    });

    socket.on('state:sync', function (serverState) {
      renderAll(serverState);
    });

    socket.on('timer:tick', function (t) {
      if (state) state.timer = t;
      renderTimer(t);
    });
  }

  global.addEventListener('DOMContentLoaded', initControl);
})(window);
