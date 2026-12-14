/* ==========================================================================
   RENAISSANCE OLYMPIA LAN SERVER (Node.js + Express + Socket.IO + QRCode)
   100% Offline | Bind 0.0.0.0:3000 | state.json | 10-step Undo | ms Buzzer
   ========================================================================== */

'use strict';

const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const vm = require('vm');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATE_FILE = process.env.STATE_FILE ? path.resolve(process.env.STATE_FILE) : path.join(__dirname, 'state.json');
const DURATION_MS = 15000;
const MAX_UNDO = 10;

// Load single source of truth from public/js/data.js
function loadGameData() {
  const raw = fs.readFileSync(path.join(PUBLIC_DIR, 'js', 'data.js'), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(raw, sandbox);
  return sandbox.window.GAME_DATA;
}

const GAME_DATA = loadGameData();

// ==========================================================================
// LAN IPv4 DISCOVERY (Prioritize real Wi-Fi / Ethernet, deprioritize virtual)
// ==========================================================================

const VIRTUAL_IFACE_RE = /vethernet|vmware|virtualbox|vbox|wsl|hyper-v|zerotier|tailscale|vpn|tap|tun|loopback|docker|radmin|hamachi|bluetooth|npcap/i;
const WIFI_IFACE_RE = /wi-?fi|wlan|wireless/i;
const ETH_IFACE_RE = /ethernet|eth\d|en\d|lan/i;

function getLanInterfaces() {
  const nets = os.networkInterfaces();
  const list = [];

  Object.keys(nets).forEach((name) => {
    const entries = nets[name] || [];
    entries.forEach((info) => {
      if (!info || info.family !== 'IPv4' || info.internal) return;
      const addr = info.address;
      const isApipa = addr.startsWith('169.254.');
      const isVirtual = VIRTUAL_IFACE_RE.test(name) || isApipa;
      const isWifi = !isVirtual && WIFI_IFACE_RE.test(name);
      const isEth = !isVirtual && ETH_IFACE_RE.test(name);

      let priority = 3;
      let kindLabel = 'Mạng LAN';
      if (isWifi) {
        priority = 1;
        kindLabel = 'Wi-Fi (Khuyên dùng)';
      } else if (isEth) {
        priority = 2;
        kindLabel = 'Ethernet LAN';
      } else if (isVirtual) {
        priority = 9;
        kindLabel = 'Card ảo / VPN';
      }

      list.push({
        iface: name,
        address: addr,
        isVirtual,
        isWifi,
        kindLabel,
        priority
      });
    });
  });

  list.sort((a, b) => a.priority - b.priority || a.iface.localeCompare(b.iface));

  if (list.length === 0) {
    list.push({
      iface: 'Localhost',
      address: '127.0.0.1',
      isVirtual: false,
      isWifi: false,
      kindLabel: 'Nội bộ (Chưa thấy Wi-Fi)',
      priority: 10
    });
  }

  return list;
}

async function generateQrForIp(ipRaw) {
  const cleanIp = String(ipRaw || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  const ip = cleanIp || getLanInterfaces()[0].address;
  const url = `http://${ip}:${PORT}/buzzer`;
  const qrDataUrl = await QRCode.toDataURL(url, {
    width: 280,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#081324', light: '#ffffff' }
  });
  return { ip, url, qrDataUrl };
}

// ==========================================================================
// PERSISTENT MATCH STATE + 10-STEP UNDO STACK
// ==========================================================================

function createDefaultState() {
  return {
    activeScene: 'standby', // 'standby' | 'round1' | 'summary1' | 'round2' | 'summary2'
    muted: false,
    scoring: {
      r1Correct: 10,
      r1Wrong: -5,
      r2RowCorrect: 10,
      r2RowWrong: 0,
      r2KeywordCorrect: 40,
      r2KeywordWrong: -20,
      allowNegative: false
    },
    teams: [
      { id: 1, name: 'Đội 1', scoreRound1: 0, scoreRound2: 0, keywordLocked: false },
      { id: 2, name: 'Đội 2', scoreRound1: 0, scoreRound2: 0, keywordLocked: false },
      { id: 3, name: 'Đội 3', scoreRound1: 0, scoreRound2: 0, keywordLocked: false },
      { id: 4, name: 'Đội 4', scoreRound1: 0, scoreRound2: 0, keywordLocked: false }
    ],
    round1: {
      currentIndex: 0,
      questionVisible: true,
      selectedOption: null,
      answerRevealed: false,
      judgedCurrentBuzz: false,
      results: {} // { [qId]: { teamId, picked, correct } }
    },
    round2: {
      activeRowId: null,
      showQuestion: false,
      revealedRows: {},
      wrongRows: {},
      keywordRevealed: false
    },
    buzzer: {
      open: false,
      keywordOpen: false,
      activeBuzz: null, // { teamId, teamName, kind: 'r1'|'r2_row'|'r2_keyword', ts }
      queue: [],        // [{ teamId, teamName, kind, deltaMs }]
      lockedTeamIds: [],
      lastOutcome: null // { teamId, teamName, kind, verdict, delta, ts }
    },
    actionSeq: 0,
    lastAction: null
  };
}

let state = createDefaultState();
let undoStack = []; // [{ label, snapshot }]
let activeBuzzWinNs = null;

// Live client presence tracking (transient)
const socketRoles = new Map(); // socketId -> { role: 'stage'|'control'|'buzzer', teamId?: number }
let stageAudioUnlocked = false;

// Server-authoritative 15-second timer (transient runtime, never spams state.json!)
const timer = {
  scope: 'round1', // 'round1' | 'round2'
  running: false,
  expired: false,
  visible: false,
  remainingMs: DURATION_MS,
  endAt: 0,
  lastWholeSec: 15,
  intervalId: null
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function loadStateFromDisk() {
  try {
    if (!fs.existsSync(STATE_FILE)) return;
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;

    const base = createDefaultState();
    if (['standby', 'round1', 'summary1', 'round2', 'summary2'].includes(parsed.activeScene)) {
      base.activeScene = parsed.activeScene;
    }
    base.muted = Boolean(parsed.muted);

    if (parsed.scoring && typeof parsed.scoring === 'object') {
      base.scoring = Object.assign(base.scoring, parsed.scoring);
      base.scoring.allowNegative = Boolean(parsed.scoring.allowNegative);
    }

    if (Array.isArray(parsed.teams) && parsed.teams.length === 4) {
      base.teams = parsed.teams.map((t, idx) => ({
        id: idx + 1,
        name: typeof t.name === 'string' && t.name.trim() ? t.name.trim() : `Đội ${idx + 1}`,
        scoreRound1: Number(t.scoreRound1 || 0),
        scoreRound2: Number(t.scoreRound2 || 0),
        keywordLocked: Boolean(t.keywordLocked)
      }));
    }

    if (parsed.round1 && typeof parsed.round1 === 'object') {
      base.round1.currentIndex = Math.max(0, Math.min(GAME_DATA.round1.length - 1, Number(parsed.round1.currentIndex || 0)));
      base.round1.questionVisible = parsed.round1.questionVisible !== false;
      base.round1.selectedOption = typeof parsed.round1.selectedOption === 'number' ? parsed.round1.selectedOption : null;
      base.round1.answerRevealed = Boolean(parsed.round1.answerRevealed);
      base.round1.judgedCurrentBuzz = Boolean(parsed.round1.judgedCurrentBuzz);
      base.round1.results = parsed.round1.results && typeof parsed.round1.results === 'object' ? parsed.round1.results : {};
    }

    if (parsed.round2 && typeof parsed.round2 === 'object') {
      base.round2.activeRowId = typeof parsed.round2.activeRowId === 'number' ? parsed.round2.activeRowId : null;
      base.round2.showQuestion = Boolean(parsed.round2.showQuestion);
      base.round2.revealedRows = parsed.round2.revealedRows && typeof parsed.round2.revealedRows === 'object' ? parsed.round2.revealedRows : {};
      base.round2.wrongRows = parsed.round2.wrongRows && typeof parsed.round2.wrongRows === 'object' ? parsed.round2.wrongRows : {};
      base.round2.keywordRevealed = Boolean(parsed.round2.keywordRevealed);
    }

    if (parsed.buzzer && typeof parsed.buzzer === 'object') {
      base.buzzer.open = Boolean(parsed.buzzer.open);
      base.buzzer.keywordOpen = Boolean(parsed.buzzer.keywordOpen);
      base.buzzer.activeBuzz = parsed.buzzer.activeBuzz || null;
      base.buzzer.queue = Array.isArray(parsed.buzzer.queue) ? parsed.buzzer.queue : [];
      base.buzzer.lockedTeamIds = Array.isArray(parsed.buzzer.lockedTeamIds) ? parsed.buzzer.lockedTeamIds : [];
      base.buzzer.lastOutcome = parsed.buzzer.lastOutcome || null;
    }

    base.actionSeq = Number(parsed.actionSeq || 0);
    state = base;
    console.log('[STATE] Restored previous match state from state.json');
  } catch (err) {
    console.warn('[STATE] Could not load state.json, starting fresh:', err.message);
  }
}

function saveStateToDisk() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('[STATE] Failed writing state.json:', err.message);
  }
}

function pushUndo(label) {
  undoStack.push({ label: label || 'Thao tác', snapshot: deepClone(state) });
  if (undoStack.length > MAX_UNDO) {
    undoStack.shift();
  }
}

function getTeam(teamId) {
  return state.teams.find((t) => t.id === Number(teamId)) || null;
}

function applyTeamDelta(teamId, roundKey, rawDelta) {
  const team = getTeam(teamId);
  if (!team) return 0;
  const delta = Math.round(Number(rawDelta) || 0);
  const currentTotal = team.scoreRound1 + team.scoreRound2;
  let effective = delta;

  if (!state.scoring.allowNegative && currentTotal + delta < 0) {
    effective = -currentTotal;
  }

  team[roundKey] += effective;
  return effective;
}

function getPresenceSummary() {
  const onlineByTeam = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let stageCount = 0;
  let controlCount = 0;

  socketRoles.forEach((entry) => {
    if (entry.role === 'stage') stageCount++;
    else if (entry.role === 'control') controlCount++;
    else if (entry.role === 'buzzer' && entry.teamId >= 1 && entry.teamId <= 4) {
      onlineByTeam[entry.teamId]++;
    }
  });

  return { onlineByTeam, stageCount, controlCount, stageAudioUnlocked };
}

function buildPublicState() {
  const presence = getPresenceSummary();
  return Object.assign({}, state, {
    teams: state.teams.map((t) => Object.assign({}, t, {
      totalScore: t.scoreRound1 + t.scoreRound2,
      onlineCount: presence.onlineByTeam[t.id] || 0
    })),
    presence,
    undoCount: undoStack.length,
    undoLastLabel: undoStack.length > 0 ? undoStack[undoStack.length - 1].label : null,
    timer: {
      scope: timer.scope,
      running: timer.running,
      expired: timer.expired,
      visible: timer.visible,
      remainingMs: timer.remainingMs,
      remainingSec: Math.max(0, Math.ceil(timer.remainingMs / 1000))
    }
  });
}

function markAction(type, detail) {
  state.actionSeq = (state.actionSeq || 0) + 1;
  state.lastAction = { type, detail: detail === undefined ? null : detail, seq: state.actionSeq };
}

// ==========================================================================
// EXPRESS + SOCKET.IO SETUP
// ==========================================================================

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 8000,
  pingTimeout: 6000
});

app.use(express.static(PUBLIC_DIR, {
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-store');
  }
}));

app.get('/', (_req, res) => res.redirect('/control'));
app.get('/stage', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'stage.html')));
app.get('/control', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'control.html')));
app.get('/buzzer', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'buzzer.html')));
app.get('/split', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'split.html')));

app.get('/api/network', async (_req, res) => {
  try {
    const interfaces = getLanInterfaces();
    const recommendedIp = interfaces[0].address;
    const qr = await generateQrForIp(recommendedIp);
    res.json({
      port: PORT,
      interfaces,
      recommendedIp,
      buzzerUrl: qr.url,
      qrDataUrl: qr.qrDataUrl
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/qr', async (req, res) => {
  try {
    const qr = await generateQrForIp(req.query.ip);
    res.json(qr);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function broadcastState(sfxCue) {
  saveStateToDisk();
  io.emit('state:sync', buildPublicState());
  if (sfxCue) {
    io.emit('sfx:play', { cue: sfxCue });
  }
}

function broadcastPresenceOnly() {
  io.emit('state:sync', buildPublicState());
}

// ==========================================================================
// SERVER-AUTHORITATIVE 15-SECOND COUNTDOWN ENGINE
// ==========================================================================

function stopTimerInterval() {
  if (timer.intervalId) {
    clearInterval(timer.intervalId);
    timer.intervalId = null;
  }
}

function emitTimerTick(sfxCue) {
  io.emit('timer:tick', {
    scope: timer.scope,
    running: timer.running,
    expired: timer.expired,
    visible: timer.visible,
    remainingMs: timer.remainingMs,
    remainingSec: Math.max(0, Math.ceil(timer.remainingMs / 1000)),
    sfxCue: sfxCue || null
  });
}

function startServerTimer(scope) {
  const targetScope = scope || (state.activeScene === 'round2' ? 'round2' : 'round1');
  if (timer.scope !== targetScope || timer.remainingMs <= 0) {
    timer.scope = targetScope;
    timer.remainingMs = DURATION_MS;
    timer.expired = false;
  }
  if (timer.running) return;

  timer.running = true;
  timer.expired = false;
  timer.visible = true;
  timer.endAt = Date.now() + timer.remainingMs;
  timer.lastWholeSec = Math.ceil(timer.remainingMs / 1000);

  emitTimerTick(timer.lastWholeSec <= 3 ? 'tickUrgent' : 'tick');

  stopTimerInterval();
  timer.intervalId = setInterval(() => {
    const left = Math.max(0, timer.endAt - Date.now());
    timer.remainingMs = left;
    const whole = Math.ceil(left / 1000);

    if (left <= 0) {
      stopTimerInterval();
      timer.running = false;
      timer.expired = true;
      timer.remainingMs = 0;
      timer.lastWholeSec = 0;
      emitTimerTick('timeout');
      return;
    }

    if (whole !== timer.lastWholeSec) {
      timer.lastWholeSec = whole;
      emitTimerTick(whole <= 3 ? 'tickUrgent' : 'tick');
    } else {
      emitTimerTick(null);
    }
  }, 100);
}

function pauseServerTimer(silent) {
  if (!timer.running) return;
  stopTimerInterval();
  timer.remainingMs = Math.max(0, timer.endAt - Date.now());
  timer.running = false;
  if (!silent) emitTimerTick(null);
}

function resetServerTimer(scope, visible) {
  stopTimerInterval();
  timer.scope = scope || (state.activeScene === 'round2' ? 'round2' : 'round1');
  timer.running = false;
  timer.expired = false;
  timer.remainingMs = DURATION_MS;
  timer.endAt = 0;
  timer.lastWholeSec = 15;
  timer.visible = Boolean(visible);
  emitTimerTick(null);
}

function clearTurnBuzzer(keepKeywordOpen) {
  activeBuzzWinNs = null;
  state.buzzer.open = false;
  if (!keepKeywordOpen) state.buzzer.keywordOpen = false;
  state.buzzer.activeBuzz = null;
  state.buzzer.queue = [];
  state.buzzer.lockedTeamIds = [];
  state.buzzer.lastOutcome = null;
}

// ==========================================================================
// SOCKET.IO EVENT HANDLERS
// ==========================================================================

io.on('connection', (socket) => {
  // Send immediate snapshot on connect
  socket.emit('state:sync', buildPublicState());

  socket.on('client:register', (payload) => {
    const role = payload && payload.role;
    if (role === 'stage' || role === 'control') {
      socketRoles.set(socket.id, { role });
      broadcastPresenceOnly();
    } else if (role === 'buzzer') {
      const teamId = Number(payload.teamId);
      if (teamId >= 1 && teamId <= 4) {
        socketRoles.set(socket.id, { role: 'buzzer', teamId });
        broadcastPresenceOnly();
      } else {
        socketRoles.set(socket.id, { role: 'buzzer', teamId: null });
      }
    }
  });

  socket.on('stage:audioUnlocked', () => {
    stageAudioUnlocked = true;
    broadcastPresenceOnly();
  });

  socket.on('disconnect', () => {
    if (socketRoles.has(socket.id)) {
      const info = socketRoles.get(socket.id);
      socketRoles.delete(socket.id);
      if (info && info.role === 'stage' && getPresenceSummary().stageCount === 0) {
        stageAudioUnlocked = false;
      }
      broadcastPresenceOnly();
    }
  });

  // ------------------------------------------------------------------------
  // BUZZER PRESS (MILLISECOND PRECISION WITH process.hrtime.bigint())
  // ------------------------------------------------------------------------
  socket.on('buzzer:press', (payload) => {
    const nowNs = process.hrtime.bigint();
    const teamId = Number(payload && payload.teamId);
    const reqKind = payload && payload.kind === 'keyword' ? 'keyword' : 'main';
    const team = getTeam(teamId);
    if (!team) return;

    if (reqKind === 'keyword') {
      if (state.activeScene !== 'round2') return;
      if (!state.buzzer.keywordOpen) return;
      if (team.keywordLocked) return;
    } else {
      if (state.activeScene !== 'round1' && state.activeScene !== 'round2') return;
      if (state.buzzer.lockedTeamIds.includes(teamId)) return;
      // Allow queueing runners-up even right after buzzer closes if within 5s of win
      const withinRunnerWindow = activeBuzzWinNs !== null && Number((nowNs - activeBuzzWinNs) / 1000000n) <= 5000;
      if (!state.buzzer.open && !withinRunnerWindow) return;
    }

    const resolvedKind = reqKind === 'keyword'
      ? 'r2_keyword'
      : (state.activeScene === 'round1' ? 'r1' : 'r2_row');

    // Case 1: First eligible buzz -> LOCK IMMEDIATELY!
    if (!state.buzzer.activeBuzz) {
      activeBuzzWinNs = nowNs;
      state.buzzer.open = false;
      state.buzzer.activeBuzz = {
        teamId: team.id,
        teamName: team.name,
        kind: resolvedKind,
        ts: Date.now()
      };
      state.buzzer.queue = [{
        teamId: team.id,
        teamName: team.name,
        kind: resolvedKind,
        deltaMs: 0
      }];
      state.buzzer.lastOutcome = null;
      if (resolvedKind === 'r1') {
        state.round1.judgedCurrentBuzz = false;
      }

      // Freeze 15s countdown dramatically when a team wins the buzzer
      pauseServerTimer(false);
      markAction('BUZZ_WON', { teamId: team.id, kind: resolvedKind });
      broadcastState(resolvedKind === 'r2_keyword' ? 'keywordBuzz' : 'buzz');
      return;
    }

    // Case 2: Subsequent buzz -> record exact millisecond delta in runner-up queue
    const alreadyInQueue = state.buzzer.queue.some((q) => q.teamId === team.id);
    if (!alreadyInQueue && activeBuzzWinNs !== null) {
      const deltaMs = Math.max(1, Number((nowNs - activeBuzzWinNs) / 1000000n));
      if (deltaMs <= 6000) {
        state.buzzer.queue.push({
          teamId: team.id,
          teamName: team.name,
          kind: resolvedKind,
          deltaMs
        });
        broadcastState(null);
      }
    }
  });

  // ------------------------------------------------------------------------
  // MC / CONTROL EVENTS
  // ------------------------------------------------------------------------

  socket.on('control:scene', (payload) => {
    const nextScene = payload && payload.scene;
    if (!['standby', 'round1', 'summary1', 'round2', 'summary2'].includes(nextScene)) return;
    if (state.activeScene === nextScene) return;

    pauseServerTimer(true);
    state.activeScene = nextScene;

    if (nextScene === 'round1') {
      clearTurnBuzzer(false);
      resetServerTimer('round1', state.round1.questionVisible && !state.round1.answerRevealed);
    } else if (nextScene === 'round2') {
      clearTurnBuzzer(true);
      resetServerTimer('round2', state.round2.showQuestion && !state.round2.keywordRevealed);
    } else {
      clearTurnBuzzer(false);
      resetServerTimer('round1', false);
    }

    markAction('SCENE_SWITCH', nextScene);
    const sfx = nextScene === 'summary2'
      ? 'keywordVictory'
      : (nextScene === 'summary1' ? 'summary' : 'sceneSwitch');
    broadcastState(sfx);
  });

  socket.on('control:mute', (payload) => {
    state.muted = Boolean(payload && payload.muted);
    broadcastState(null);
  });

  socket.on('control:sfx', (payload) => {
    if (payload && payload.cue) {
      io.emit('sfx:play', { cue: payload.cue });
    }
  });

  socket.on('control:timer', (payload) => {
    const act = payload && payload.action;
    const scope = (payload && payload.scope) || (state.activeScene === 'round2' ? 'round2' : 'round1');
    if (act === 'start') startServerTimer(scope);
    else if (act === 'pause') pauseServerTimer(false);
    else if (act === 'toggle') {
      if (timer.running) pauseServerTimer(false);
      else startServerTimer(scope);
    } else if (act === 'reset') {
      const vis = scope === 'round1'
        ? (state.activeScene === 'round1' && state.round1.questionVisible)
        : (state.activeScene === 'round2' && state.round2.showQuestion && !state.round2.keywordRevealed);
      resetServerTimer(scope, vis);
    }
  });

  // Team Name & Manual Score Adjustments
  socket.on('control:team:rename', (payload) => {
    const team = getTeam(payload && payload.teamId);
    if (!team) return;
    const nextName = String(payload.name || '').trim() || `Đội ${team.id}`;
    team.name = nextName.slice(0, 28);
    if (state.buzzer.activeBuzz && state.buzzer.activeBuzz.teamId === team.id) {
      state.buzzer.activeBuzz.teamName = team.name;
    }
    state.buzzer.queue.forEach((q) => {
      if (q.teamId === team.id) q.teamName = team.name;
    });
    broadcastState(null);
  });

  socket.on('control:team:adjustScore', (payload) => {
    const team = getTeam(payload && payload.teamId);
    if (!team) return;
    const delta = Math.round(Number(payload.delta) || 0);
    if (delta === 0) return;

    const roundKey = payload.round === 'round2' || (payload.round !== 'round1' && (state.activeScene === 'round2' || state.activeScene === 'summary2'))
      ? 'scoreRound2'
      : 'scoreRound1';

    pushUndo(`Chỉnh điểm ${team.name} (${delta > 0 ? '+' : ''}${delta})`);
    applyTeamDelta(team.id, roundKey, delta);
    broadcastState(null);
  });

  socket.on('control:scoring:update', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    ['r1Correct', 'r1Wrong', 'r2RowCorrect', 'r2RowWrong', 'r2KeywordCorrect', 'r2KeywordWrong'].forEach((k) => {
      if (typeof payload[k] === 'number' && !isNaN(payload[k])) {
        state.scoring[k] = Math.max(-500, Math.min(500, Math.round(payload[k])));
      }
    });
    if (typeof payload.allowNegative === 'boolean') {
      state.scoring.allowNegative = payload.allowNegative;
    }
    broadcastState(null);
  });

  // Buzzer Controls
  socket.on('control:buzzer:toggle', (payload) => {
    const nextOpen = typeof (payload && payload.open) === 'boolean' ? payload.open : !state.buzzer.open;
    if (nextOpen) {
      activeBuzzWinNs = null;
      state.buzzer.activeBuzz = null;
      state.buzzer.queue = [];
      state.buzzer.lastOutcome = null;
      state.buzzer.open = true;
    } else {
      state.buzzer.open = false;
    }
    broadcastState(null);
  });

  socket.on('control:buzzer:reopenRemaining', () => {
    activeBuzzWinNs = null;
    state.buzzer.activeBuzz = null;
    state.buzzer.queue = [];
    state.buzzer.open = true;
    state.round1.judgedCurrentBuzz = false;
    markAction('BUZZER_REOPEN', null);
    broadcastState('openQuestion');
  });

  socket.on('control:buzzer:clearLocks', () => {
    activeBuzzWinNs = null;
    state.buzzer.activeBuzz = null;
    state.buzzer.queue = [];
    state.buzzer.lockedTeamIds = [];
    state.buzzer.lastOutcome = null;
    broadcastState(null);
  });

  socket.on('control:buzzer:toggleKeyword', (payload) => {
    const nextKw = typeof (payload && payload.open) === 'boolean' ? payload.open : !state.buzzer.keywordOpen;
    state.buzzer.keywordOpen = nextKw;
    broadcastState(null);
  });

  socket.on('control:buzzer:unlockKeywordTeam', (payload) => {
    const team = getTeam(payload && payload.teamId);
    if (!team) return;
    team.keywordLocked = false;
    broadcastState(null);
  });

  // 1-Click Judge (✅ ĐÚNG / ❌ SAI)
  socket.on('control:judge', (payload) => {
    const verdict = payload && payload.verdict;
    if (verdict !== 'correct' && verdict !== 'wrong') return;
    const buzz = state.buzzer.activeBuzz;
    if (!buzz) return;

    const team = getTeam(buzz.teamId);
    if (!team) return;

    pushUndo(`Chấm ${verdict === 'correct' ? 'ĐÚNG' : 'SAI'} cho ${team.name}`);
    pauseServerTimer(true);

    let rawDelta = 0;
    let roundKey = 'scoreRound1';

    if (buzz.kind === 'r1') {
      roundKey = 'scoreRound1';
      rawDelta = verdict === 'correct' ? state.scoring.r1Correct : state.scoring.r1Wrong;
      state.round1.judgedCurrentBuzz = true;
      const q = GAME_DATA.round1[state.round1.currentIndex];
      if (q && verdict === 'correct') {
        state.round1.results[q.id] = { teamId: team.id, picked: state.round1.selectedOption, correct: true };
      }
    } else if (buzz.kind === 'r2_row') {
      roundKey = 'scoreRound2';
      rawDelta = verdict === 'correct' ? state.scoring.r2RowCorrect : state.scoring.r2RowWrong;
    } else if (buzz.kind === 'r2_keyword') {
      roundKey = 'scoreRound2';
      rawDelta = verdict === 'correct' ? state.scoring.r2KeywordCorrect : state.scoring.r2KeywordWrong;
    }

    const appliedDelta = applyTeamDelta(team.id, roundKey, rawDelta);

    state.buzzer.lastOutcome = {
      teamId: team.id,
      teamName: team.name,
      kind: buzz.kind,
      verdict,
      delta: appliedDelta,
      ts: Date.now()
    };

    if (verdict === 'correct') {
      state.buzzer.open = false;
      if (buzz.kind === 'r2_keyword') {
        state.buzzer.keywordOpen = false;
      }
      // Keep activeBuzz briefly cleared or keep lastOutcome highlighted
      activeBuzzWinNs = null;
      state.buzzer.activeBuzz = null;
      markAction('JUDGE_CORRECT', { teamId: team.id, delta: appliedDelta, kind: buzz.kind });
      broadcastState(buzz.kind === 'r2_keyword' ? 'keywordVictory' : 'correct');
    } else {
      if (buzz.kind === 'r2_keyword') {
        team.keywordLocked = true;
      } else if (!state.buzzer.lockedTeamIds.includes(team.id)) {
        state.buzzer.lockedTeamIds.push(team.id);
      }
      activeBuzzWinNs = null;
      state.buzzer.activeBuzz = null;
      state.buzzer.open = false;
      markAction('JUDGE_WRONG', { teamId: team.id, delta: appliedDelta, kind: buzz.kind });
      broadcastState('wrong');
    }
  });

  // Undo (up to 10 steps)
  socket.on('control:undo', () => {
    if (undoStack.length === 0) return;
    const entry = undoStack.pop();
    pauseServerTimer(true);
    activeBuzzWinNs = null;
    state = entry.snapshot;
    markAction('UNDO', entry.label);
    broadcastState('hide');
  });

  // Full Match Reset (wipes state.json cleanly)
  socket.on('control:match:reset', () => {
    pauseServerTimer(true);
    activeBuzzWinNs = null;
    undoStack = [];
    state = createDefaultState();
    resetServerTimer('round1', false);
    try {
      if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
    } catch (_err) {}
    markAction('MATCH_RESET', null);
    broadcastState('hide');
  });

  // ------------------------------------------------------------------------
  // ROUND 1 ACTIONS (20 QUESTIONS, 3 STAGES)
  // ------------------------------------------------------------------------

  socket.on('control:r1:select', (payload) => {
    const idx = Math.max(0, Math.min(GAME_DATA.round1.length - 1, Number(payload && payload.index)));
    state.activeScene = 'round1';
    state.round1.currentIndex = idx;
    state.round1.questionVisible = true;
    clearTurnBuzzer(false);

    const q = GAME_DATA.round1[idx];
    const existing = state.round1.results[q.id];
    if (existing) {
      state.round1.selectedOption = typeof existing.picked === 'number' ? existing.picked : null;
      state.round1.answerRevealed = true;
      state.round1.judgedCurrentBuzz = true;
      resetServerTimer('round1', false);
    } else {
      state.round1.selectedOption = null;
      state.round1.answerRevealed = false;
      state.round1.judgedCurrentBuzz = false;
      resetServerTimer('round1', true);
    }

    markAction('R1_SHOW_Q', q.id);
    broadcastState('openQuestion');
  });

  socket.on('control:r1:visibility', (payload) => {
    const visible = Boolean(payload && payload.visible);
    state.round1.questionVisible = visible;
    if (!visible) {
      pauseServerTimer(true);
      timer.visible = false;
      state.buzzer.open = false;
      emitTimerTick(null);
      markAction('R1_HIDE_Q', null);
      broadcastState('hide');
    } else {
      timer.scope = 'round1';
      timer.visible = !state.round1.answerRevealed;
      emitTimerTick(null);
      markAction('R1_SHOW_Q', GAME_DATA.round1[state.round1.currentIndex].id);
      broadcastState('openQuestion');
    }
  });

  socket.on('control:r1:pick', (payload) => {
    if (state.round1.answerRevealed) return;
    const opt = payload && payload.option;
    state.round1.selectedOption = (typeof opt === 'number' && opt >= 0 && opt <= 3) ? opt : null;
    markAction('R1_PICK', state.round1.selectedOption);
    broadcastState(state.round1.selectedOption !== null ? 'selectOption' : null);
  });

  socket.on('control:r1:reveal', () => {
    const q = GAME_DATA.round1[state.round1.currentIndex];
    if (!q) return;

    pushUndo(`Chốt đáp án Câu ${q.id}`);
    pauseServerTimer(true);

    let sfx = 'correct';
    const buzz = state.buzzer.activeBuzz;
    const picked = state.round1.selectedOption;

    // Auto-evaluate active buzzer team against correctIndex if not yet manually judged!
    if (buzz && buzz.kind === 'r1' && !state.round1.judgedCurrentBuzz && picked !== null) {
      const team = getTeam(buzz.teamId);
      if (team) {
        const isCorrect = picked === q.correctIndex;
        const rawDelta = isCorrect ? state.scoring.r1Correct : state.scoring.r1Wrong;
        const applied = applyTeamDelta(team.id, 'scoreRound1', rawDelta);
        state.round1.judgedCurrentBuzz = true;
        state.buzzer.lastOutcome = {
          teamId: team.id,
          teamName: team.name,
          kind: 'r1',
          verdict: isCorrect ? 'correct' : 'wrong',
          delta: applied,
          ts: Date.now()
        };
        if (!isCorrect && !state.buzzer.lockedTeamIds.includes(team.id)) {
          state.buzzer.lockedTeamIds.push(team.id);
        }
        sfx = isCorrect ? 'correct' : 'wrong';
      }
    } else if (picked !== null && picked !== q.correctIndex) {
      sfx = 'wrong';
    }

    state.round1.questionVisible = true;
    state.round1.answerRevealed = true;
    state.round1.results[q.id] = {
      teamId: buzz ? buzz.teamId : null,
      picked,
      correct: picked === q.correctIndex
    };

    activeBuzzWinNs = null;
    state.buzzer.activeBuzz = null;
    state.buzzer.open = false;

    markAction('R1_REVEAL', { qId: q.id, sfx });
    broadcastState(sfx);
  });

  socket.on('control:r1:reset', () => {
    pushUndo('Reset Đợt 1');
    clearTurnBuzzer(false);
    state.round1 = {
      currentIndex: 0,
      questionVisible: true,
      selectedOption: null,
      answerRevealed: false,
      judgedCurrentBuzz: false,
      results: {}
    };
    resetServerTimer('round1', true);
    markAction('R1_RESET', null);
    broadcastState('hide');
  });

  // ------------------------------------------------------------------------
  // ROUND 2 ACTIONS (7 HORIZONTAL ROWS -> VERTICAL KEYWORD "TÁI SINH")
  // ------------------------------------------------------------------------

  socket.on('control:r2:selectRow', (payload) => {
    const rowId = Number(payload && payload.rowId);
    if (rowId < 1 || rowId > GAME_DATA.round2.rows.length) return;
    state.activeScene = 'round2';
    state.round2.activeRowId = rowId;
    state.round2.showQuestion = true;
    state.round2.keywordRevealed = false;
    clearTurnBuzzer(true);
    resetServerTimer('round2', true);
    markAction('R2_SELECT_ROW', rowId);
    broadcastState('openQuestion');
  });

  socket.on('control:r2:revealRow', (payload) => {
    const rowId = Number(payload && payload.rowId);
    if (rowId < 1 || rowId > GAME_DATA.round2.rows.length) return;
    pushUndo(`Mở đáp án Hàng ${rowId}`);
    pauseServerTimer(true);
    state.round2.activeRowId = rowId;
    state.round2.revealedRows[rowId] = true;
    delete state.round2.wrongRows[rowId];
    state.buzzer.open = false;
    markAction('R2_REVEAL_ROW', rowId);
    broadcastState(null); // stage plays staggered flip audio per letter + solved chord!
  });

  socket.on('control:r2:markWrong', (payload) => {
    const rowId = Number(payload && payload.rowId);
    if (rowId < 1 || rowId > GAME_DATA.round2.rows.length) return;
    pushUndo(`Đánh dấu sai Hàng ${rowId}`);
    pauseServerTimer(true);
    state.round2.activeRowId = rowId;
    delete state.round2.revealedRows[rowId];
    state.round2.wrongRows[rowId] = true;
    state.buzzer.open = false;
    markAction('R2_MARK_WRONG', rowId);
    broadcastState('wrong');
  });

  socket.on('control:r2:hideRow', (payload) => {
    const rowId = Number(payload && payload.rowId);
    if (rowId < 1 || rowId > GAME_DATA.round2.rows.length) return;
    pushUndo(`Ẩn lại Hàng ${rowId}`);
    delete state.round2.revealedRows[rowId];
    delete state.round2.wrongRows[rowId];
    markAction('R2_HIDE_ROW', rowId);
    broadcastState('hide');
  });

  socket.on('control:r2:hideQuestion', () => {
    pauseServerTimer(true);
    timer.visible = false;
    emitTimerTick(null);
    state.round2.showQuestion = false;
    state.round2.keywordRevealed = false;
    state.buzzer.open = false;
    markAction('R2_HIDE_Q', null);
    broadcastState('hide');
  });

  socket.on('control:r2:pulseColumn', () => {
    io.emit('r2:pulseColumn');
  });

  socket.on('control:r2:revealKeyword', () => {
    pushUndo('Mở từ khóa TÁI SINH');
    pauseServerTimer(true);
    timer.visible = false;
    emitTimerTick(null);
    state.round2.keywordRevealed = true;
    state.round2.showQuestion = false;
    state.buzzer.open = false;
    state.buzzer.keywordOpen = false;
    markAction('R2_REVEAL_KEYWORD', null);
    broadcastState(null); // stage plays 7 staggered gold flips + grand victory fanfare!
  });

  socket.on('control:r2:revealAll', () => {
    pushUndo('Mở toàn bộ đáp án Đợt 2');
    pauseServerTimer(true);
    timer.visible = false;
    emitTimerTick(null);
    GAME_DATA.round2.rows.forEach((r) => {
      state.round2.revealedRows[r.id] = true;
      delete state.round2.wrongRows[r.id];
    });
    state.round2.keywordRevealed = true;
    state.round2.showQuestion = false;
    state.buzzer.open = false;
    state.buzzer.keywordOpen = false;
    markAction('R2_REVEAL_ALL', null);
    broadcastState('keywordVictory');
  });

  socket.on('control:r2:reset', () => {
    pushUndo('Reset Đợt 2');
    clearTurnBuzzer(false);
    state.teams.forEach((t) => { t.keywordLocked = false; });
    state.round2 = {
      activeRowId: null,
      showQuestion: false,
      revealedRows: {},
      wrongRows: {},
      keywordRevealed: false
    };
    resetServerTimer('round2', false);
    markAction('R2_RESET', null);
    broadcastState('hide');
  });
});

// ==========================================================================
// START SERVER ON 0.0.0.0:3000
// ==========================================================================

loadStateFromDisk();

server.listen(PORT, '0.0.0.0', () => {
  const ifaces = getLanInterfaces();
  const primary = ifaces[0].address;
  console.log('');
  console.log('======================================================================');
  console.log('  RENAISSANCE OLYMPIA LAN SERVER — READY (100% OFFLINE WI-FI / LAN)');
  console.log('======================================================================');
  console.log(`  Ban Dao Dien (/control):  http://127.0.0.1:${PORT}/control`);
  console.log(`  San Khau 16:9 (/stage):   http://127.0.0.1:${PORT}/stage`);
  console.log(`  Coi Bao 4 Doi (/buzzer):  http://${primary}:${PORT}/buzzer`);
  console.log('  Cac dia chi IPv4 LAN phat hien:');
  ifaces.forEach((i) => {
    console.log(`    - [${i.kindLabel}] ${i.iface}: http://${i.address}:${PORT}/buzzer`);
  });
  console.log('======================================================================');
  console.log('');
});
