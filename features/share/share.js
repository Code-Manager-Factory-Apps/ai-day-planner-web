import { qrToSvg } from './qr.js';
import { TASK_TYPES, IMPORTANCE_LEVELS, createTask, createDefaultPrefs } from '../../shared/types.js';
import { toMin, clamp } from '../../shared/time.js';
import { buildSchedule } from '../scheduler/engine.js';

const CHANNEL_NAME = 'daycraft-p2p-v1';
const STORAGE_RELAY_KEY = 'daycraft.v1.p2p';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_ROOM_MEMBERS = 30;
const MAX_PAYLOAD_BYTES = 150_000;
const MAX_TASKS = 100;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

export function normalizeRoomCode(raw) {
  const clean = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 4 || clean.length > 10) return '';
  if (clean.length === 6) return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  return clean;
}

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64) {
  const norm = String(b64 ?? '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 ? '='.repeat(4 - (norm.length % 4)) : '';
  const bin = atob(norm + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function validateIncomingPlan(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Incoming plan must be a JSON object.' };
  }
  try {
    const serialized = JSON.stringify(raw);
    if (serialized.length > MAX_PAYLOAD_BYTES) {
      return { ok: false, error: 'Incoming plan exceeds maximum allowed size.' };
    }
  } catch {
    return { ok: false, error: 'Incoming plan is not serializable.' };
  }

  if (!Array.isArray(raw.tasks)) {
    return { ok: false, error: 'Incoming plan is missing a valid tasks array.' };
  }
  if (raw.tasks.length > MAX_TASKS) {
    return { ok: false, error: `Incoming plan exceeds the ${MAX_TASKS}-task limit.` };
  }

  const validTasks = [];
  for (let i = 0; i < raw.tasks.length; i += 1) {
    const item = raw.tasks[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: `Task #${i + 1} is invalid.` };
    }
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title || title.length > 200) {
      return { ok: false, error: `Task #${i + 1} has a missing or overly long title.` };
    }
    const minutes = Number(item.minutes);
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 720) {
      return { ok: false, error: `Task "${title}" has an invalid duration.` };
    }
    if (item.importance !== undefined && !IMPORTANCE_LEVELS.includes(item.importance)) {
      return { ok: false, error: `Task "${title}" has an invalid importance level.` };
    }
    if (item.type !== undefined && !TASK_TYPES.includes(item.type)) {
      return { ok: false, error: `Task "${title}" has an invalid task type.` };
    }
    if (item.deadline != null && toMin(item.deadline) === null) {
      return { ok: false, error: `Task "${title}" has an invalid deadline.` };
    }
    if (item.fixed && toMin(item.fixedStart) === null) {
      return { ok: false, error: `Fixed task "${title}" has an invalid fixed time.` };
    }
    if (item.locked && toMin(item.lockedStart) === null) {
      return { ok: false, error: `Locked task "${title}" has an invalid locked time.` };
    }
    validTasks.push(createTask(item));
  }

  if (!raw.prefs || typeof raw.prefs !== 'object' || Array.isArray(raw.prefs)) {
    return { ok: false, error: 'Incoming plan is missing valid day preferences.' };
  }
  const dStart = toMin(raw.prefs.dayStart);
  const dEnd = toMin(raw.prefs.dayEnd);
  if (dStart === null || dEnd === null || dEnd <= dStart + 25) {
    return { ok: false, error: 'Incoming day window start/end times are invalid.' };
  }
  const validPrefs = createDefaultPrefs({
    ...raw.prefs,
    bufferMin: clamp(Number(raw.prefs.bufferMin ?? 10), 0, 60),
    breakMin: clamp(Number(raw.prefs.breakMin ?? 15), 0, 90),
    maxDeepBeforeBreak: clamp(Number(raw.prefs.maxDeepBeforeBreak ?? 2), 1, 6)
  });

  const dateKey = typeof raw.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateKey)
    ? raw.dateKey
    : undefined;
  const dayTitle = typeof raw.dayTitle === 'string' && raw.dayTitle.trim()
    ? raw.dayTitle.trim().slice(0, 120)
    : 'Shared Day Plan';

  const schedule = buildSchedule(validTasks, validPrefs);

  return {
    ok: true,
    plan: {
      dateKey,
      dayTitle,
      tasks: validTasks,
      prefs: validPrefs,
      schedule
    }
  };
}

function serializeCompactPlan(state) {
  return {
    v: 1,
    dateKey: state.dateKey,
    dayTitle: state.dayTitle,
    prefs: state.prefs,
    tasks: state.tasks.map(t => ({
      id: t.id,
      title: t.title,
      minutes: t.minutes,
      importance: t.importance,
      type: t.type,
      deadline: t.deadline,
      doToday: t.doToday,
      fixed: t.fixed,
      fixedStart: t.fixedStart,
      locked: t.locked,
      lockedStart: t.lockedStart,
      done: t.done,
      notes: t.notes
    }))
  };
}

export function createShareController({ store, onNotify, onPlanReceived } = {}) {
  const modal = document.getElementById('modal-share');
  const body = document.getElementById('modal-share-body');

  // Keep revocations across reloads and room switches in this device session.
  const revocations = new Map();
  function revokedPeers() {
    const key = 'daycraft.v1.revoked.' + getSelf().roomCode;
    if (!revocations.has(key)) {
      let ids = [];
      try {
        const saved = JSON.parse(sessionStorage.getItem(key));
        if (Array.isArray(saved)) ids = saved;
      } catch { /* Use memory when storage is disabled. */ }
      revocations.set(key, new Set(ids));
    }
    return revocations.get(key);
  }

  function revoke(id) {
    const ids = revokedPeers();
    ids.add(id);
    try {
      sessionStorage.setItem('daycraft.v1.revoked.' + getSelf().roomCode, JSON.stringify([...ids]));
    } catch { /* Keep enforcing revocation in memory. */ }
  }

  const seenMessages = new Set();
  function clearRelay() {
    try {
      localStorage.removeItem(STORAGE_RELAY_KEY);
    } catch { /* Storage may be disabled. */ }
  }
  clearRelay(); // Discard any payload left by earlier versions.
  let channel = null;
  let applyingRemote = false;
  let lastBroadcastDigest = '';
  let broadcastTimer = null;
  let rtcPeer = null;
  let rtcChannel = null;
  let rtcStatus = '';
  let rtcLocalSdp = '';
  let rtcDrawerOpen = false;
  let unsubStore = null;

  function getSelf() {
    const st = store.getState();
    return {
      deviceId: st.room.deviceId,
      name: st.room.deviceName || 'This device',
      roomCode: st.room.code || ''
    };
  }

  function memberCount(state = store.getState()) {
    return 1 + (state.pairedDevices?.length || 0);
  }

  function sendEnvelope(envelope) {
    const payload = { ...envelope, sentAt: Date.now(), nonce: Math.random().toString(36).slice(2, 8) };
    let posted = false;
    if (channel) {
      try {
        channel.postMessage(payload);
        posted = true;
      } catch {
        // Ignore closed channel errors
      }
    }
    if (!posted) {
      try {
        localStorage.setItem(STORAGE_RELAY_KEY, JSON.stringify(payload));
      } catch {
        // Storage fallback unavailable.
      } finally {
        clearRelay();
      }
    }
    if (rtcChannel && rtcChannel.readyState === 'open') {
      try {
        rtcChannel.send(JSON.stringify(payload));
      } catch {
        // Ignore datachannel send errors
      }
    }
  }

  function buildInviteUrl(state = store.getState(), includePayload = true) {
    const code = state.room?.code;
    if (!code) return '';
    const base = `${window.location.origin}${window.location.pathname}`;
    if (!includePayload) return `${base}#room=${encodeURIComponent(code)}`;
    try {
      const compact = JSON.stringify(serializeCompactPlan(state));
      const encoded = toBase64Url(compact);
      if (encoded.length <= 2200) {
        return `${base}#room=${encodeURIComponent(code)}&p=${encoded}`;
      }
    } catch {
      // Fallback to code-only URL if payload encoding fails
    }
    return `${base}#room=${encodeURIComponent(code)}`;
  }

  function applyRemotePlan(rawPlan, fromName) {
    const check = validateIncomingPlan(rawPlan);
    if (!check.ok) {
      onNotify?.(`Rejected invalid shared plan: ${check.error}`, 'error');
      return false;
    }
    applyingRemote = true;
    try {
      store.applySharedPlan(check.plan);
      lastBroadcastDigest = JSON.stringify(serializeCompactPlan(store.getState()));
      onPlanReceived?.(check.plan);
      if (fromName) onNotify?.(`Synced plan from ${fromName}.`, 'success');
      return true;
    } finally {
      applyingRemote = false;
    }
  }

  function handleEnvelope(msg) {
    if (!msg || typeof msg !== 'object') return;
    const self = getSelf();
    if (!msg.roomCode || msg.fromDeviceId === self.deviceId) return;
    if (!self.roomCode || normalizeRoomCode(msg.roomCode) !== normalizeRoomCode(self.roomCode)) return;
    if (msg.targetDeviceId && msg.targetDeviceId !== self.deviceId) return;

    if (msg.nonce) {
      const key = JSON.stringify([self.roomCode, msg.fromDeviceId, msg.nonce]);
      if (seenMessages.has(key)) return;
      seenMessages.add(key);
      if (seenMessages.size > 512) seenMessages.delete(seenMessages.values().next().value);
    }

    // Enforce revocation immediately on both devices
    if (msg.type === 'unpair') {
      if (msg.fromDeviceId) revoke(msg.fromDeviceId);
      const removed = store.removePairedDevice(msg.fromDeviceId);
      if (msg.targetDeviceId === self.deviceId) {
        // We were unpaired from this peer; if no other peers remain, exit the room
        if (store.getState().pairedDevices.length === 0) {
          store.setRoomMeta({ code: '', role: 'peer' });
        }
        onNotify?.(`Unpaired by ${msg.fromName || 'a peer'}. Sync stopped.`, 'warn');
        renderModal();
      } else if (removed) {
        onNotify?.(`${msg.fromName || 'A peer'} unpaired.`, 'info');
        renderModal();
      }
      return;
    }

    if (msg.type === 'leave') {
      if (store.removePairedDevice(msg.fromDeviceId)) {
        onNotify?.(`${msg.fromName || 'A peer'} left the room.`, 'info');
        renderModal();
      }
      return;
    }

    if (revokedPeers().has(msg.fromDeviceId)) {
      return;
    }

    if (msg.type === 'room-full') {
      store.setRoomMeta({ code: '', role: 'peer' });
      store.clearPairedDevices();
      onNotify?.(`Room is full (maximum ${MAX_ROOM_MEMBERS} people).`, 'error');
      renderModal();
      return;
    }

    const state = store.getState();
    const knownPeer = state.pairedDevices.some(p => p.deviceId === msg.fromDeviceId);

    if (msg.type === 'join') {
      if (!knownPeer && memberCount(state) >= MAX_ROOM_MEMBERS) {
        sendEnvelope({
          type: 'room-full',
          roomCode: self.roomCode,
          fromDeviceId: self.deviceId,
          fromName: self.name,
          targetDeviceId: msg.fromDeviceId,
          maxMembers: MAX_ROOM_MEMBERS
        });
        return;
      }
      const added = store.upsertPairedDevice({
        deviceId: msg.fromDeviceId,
        name: msg.fromName || 'Peer device',
        status: 'connected'
      });
      if (!added) return;

      // Welcome the new peer with our current plan & known peers (symmetric membership)
      sendEnvelope({
        type: 'welcome',
        roomCode: self.roomCode,
        fromDeviceId: self.deviceId,
        fromName: self.name,
        targetDeviceId: msg.fromDeviceId,
        plan: serializeCompactPlan(store.getState()),
        peers: store.getState().pairedDevices
      });
      if (!knownPeer) {
        onNotify?.(`${msg.fromName || 'A peer'} paired with your room.`, 'success');
      }
      renderModal();
      return;
    }

    if (msg.type === 'welcome') {
      if (!knownPeer && memberCount(state) >= MAX_ROOM_MEMBERS) return;
      store.upsertPairedDevice({
        deviceId: msg.fromDeviceId,
        name: msg.fromName || 'Peer device',
        status: 'connected'
      });
      if (Array.isArray(msg.peers)) {
        for (const peer of msg.peers) {
          if (peer?.deviceId && peer.deviceId !== self.deviceId && !revokedPeers().has(peer.deviceId)) {
            if (memberCount(store.getState()) < MAX_ROOM_MEMBERS) {
              store.upsertPairedDevice({ deviceId: peer.deviceId, name: peer.name, status: 'connected' });
            }
          }
        }
      }
      if (msg.plan) {
        applyRemotePlan(msg.plan, msg.fromName || 'paired peer');
      }
      renderModal();
      return;
    }

    if (msg.type === 'plan-sync') {
      if (!knownPeer) {
        if (memberCount(state) >= MAX_ROOM_MEMBERS) return;
        store.upsertPairedDevice({
          deviceId: msg.fromDeviceId,
          name: msg.fromName || 'Peer device',
          status: 'connected'
        });
      }
      if (msg.plan) {
        applyRemotePlan(msg.plan, msg.fromName || 'paired peer');
      }
      renderModal();
    }
  }

  function startRoom() {
    const code = generateRoomCode();
    store.clearPairedDevices();
    store.setRoomMeta({ code, role: 'peer' });
    lastBroadcastDigest = JSON.stringify(serializeCompactPlan(store.getState()));
    onNotify?.(`Room ${code} created. Share the code or QR to pair.`, 'success');
    renderModal();
  }

  function joinRoom(rawCode, inlinePlan = null) {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      onNotify?.('Enter a valid 6-character room code (e.g. K7M-4NP).', 'error');
      return false;
    }
    store.clearPairedDevices();
    store.setRoomMeta({ code, role: 'peer' });

    if (inlinePlan) {
      applyRemotePlan(inlinePlan, `room ${code}`);
    }

    const self = getSelf();
    sendEnvelope({
      type: 'join',
      roomCode: code,
      fromDeviceId: self.deviceId,
      fromName: self.name
    });
    onNotify?.(`Joined room ${code}. Waiting for peers to sync…`, 'info');
    renderModal();
    return true;
  }

  function unpairPeer(deviceId) {
    clearRelay();
    const state = store.getState();
    const peer = state.pairedDevices.find(d => d.deviceId === deviceId);
    const self = getSelf();
    revoke(deviceId);
    store.removePairedDevice(deviceId);
    if (self.roomCode) {
      sendEnvelope({
        type: 'unpair',
        roomCode: self.roomCode,
        fromDeviceId: self.deviceId,
        fromName: self.name,
        targetDeviceId: deviceId
      });
    }
    onNotify?.(`Unpaired ${peer?.name || 'device'} on both sides.`, 'info');
    renderModal();
  }

  function leaveRoom() {
    clearRelay();
    const state = store.getState();
    const self = getSelf();
    if (self.roomCode) {
      for (const peer of state.pairedDevices) {
        revoke(peer.deviceId);
        sendEnvelope({
          type: 'unpair',
          roomCode: self.roomCode,
          fromDeviceId: self.deviceId,
          fromName: self.name,
          targetDeviceId: peer.deviceId
        });
      }
      sendEnvelope({
        type: 'leave',
        roomCode: self.roomCode,
        fromDeviceId: self.deviceId,
        fromName: self.name
      });
    }
    store.clearPairedDevices();
    store.setRoomMeta({ code: '', role: 'peer' });
    if (window.location.hash.includes('room=')) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    onNotify?.('Left shared room and unpaired all devices.', 'info');
    renderModal();
  }

  function broadcastPlan(force = false) {
    if (applyingRemote) return;
    const state = store.getState();
    const self = getSelf();
    if (!self.roomCode) return;
    const plan = serializeCompactPlan(state);
    const digest = JSON.stringify(plan);
    if (!force && digest === lastBroadcastDigest) return;
    lastBroadcastDigest = digest;
    for (const peer of state.pairedDevices) {
      if (revokedPeers().has(peer.deviceId)) continue;
      sendEnvelope({
        type: 'plan-sync',
        roomCode: self.roomCode,
        fromDeviceId: self.deviceId,
        fromName: self.name,
        targetDeviceId: peer.deviceId,
        plan
      });
    }
  }

  function handleUrlHash() {
    const hash = window.location.hash || '';
    if (!hash.includes('room=')) return false;
    const params = new URLSearchParams(hash.slice(1));
    const roomParam = params.get('room');
    const payloadParam = params.get('p');
    const code = normalizeRoomCode(roomParam);
    if (!code) return false;

    let decodedPlan = null;
    if (payloadParam) {
      try {
        const jsonStr = fromBase64Url(payloadParam);
        const parsed = JSON.parse(jsonStr);
        const check = validateIncomingPlan(parsed);
        if (check.ok) {
          decodedPlan = parsed;
        } else {
          onNotify?.(`Ignored invalid plan in invite link: ${check.error}`, 'error');
        }
      } catch {
        onNotify?.('Invite link payload could not be decoded.', 'error');
      }
    }

    // Consume the invite once so reload cannot reapply an old plan or rejoin.
    history.replaceState(null, '', window.location.pathname + window.location.search);
    if (store.getState().room?.code !== code || decodedPlan) {
      joinRoom(code, decodedPlan);
      return true;
    }
    return false;
  }

  // Optional serverless local-only WebRTC Offer/Answer (no external STUN/TURN servers)
  function setupRtcChannel(dc, answerer = false) {
    rtcChannel = dc;
    dc.onopen = () => {
      rtcStatus = 'Direct peer data channel open.';
      const self = getSelf();
      if (answerer) sendEnvelope({ type: 'join', roomCode: self.roomCode, fromDeviceId: self.deviceId, fromName: self.name });
      renderModal();
    };
    dc.onmessage = ev => {
      try {
        handleEnvelope(JSON.parse(ev.data));
      } catch {
        // Ignore invalid frame
      }
    };
    dc.onclose = () => {
      rtcStatus = 'Direct peer channel closed.';
      renderModal();
    };
  }

  function localSignal() {
    const { type, sdp } = rtcPeer.localDescription;
    return JSON.stringify({ type, sdp, roomCode: getSelf().roomCode });
  }

  async function createManualRtcOffer() {
    if (typeof RTCPeerConnection === 'undefined') {
      rtcStatus = 'WebRTC is unavailable in this browser.';
      renderModal();
      return;
    }
    if (!store.getState().room?.code) startRoom();
    rtcPeer?.close?.();
    rtcPeer = new RTCPeerConnection({ iceServers: [] });
    setupRtcChannel(rtcPeer.createDataChannel('daycraft'));
    rtcStatus = 'Generating local serverless offer…';
    renderModal();
    const offer = await rtcPeer.createOffer();
    await rtcPeer.setLocalDescription(offer);
    await new Promise(resolve => {
      if (rtcPeer.iceGatheringState === 'complete') return resolve();
      const t = setTimeout(resolve, 1200);
      rtcPeer.onicegatheringstatechange = () => {
        if (rtcPeer.iceGatheringState === 'complete') {
          clearTimeout(t);
          resolve();
        }
      };
    });
    rtcLocalSdp = localSignal();
    rtcStatus = 'Copy this offer to your peer, then paste their answer below.';
    renderModal();
  }

  async function acceptManualRtcSignal(rawSignal) {
    if (typeof RTCPeerConnection === 'undefined') return;
    let desc;
    try {
      desc = JSON.parse(rawSignal);
      if (!desc || (desc.type !== 'offer' && desc.type !== 'answer') || typeof desc.sdp !== 'string') {
        throw new Error('Invalid SDP');
      }
    } catch {
      onNotify?.('Invalid WebRTC signal JSON.', 'error');
      return;
    }
    const code = normalizeRoomCode(desc.roomCode);
    const currentCode = getSelf().roomCode;
    if (!code || (currentCode && currentCode !== code) || (desc.type === 'answer' && !currentCode)) {
      onNotify?.('Use a new signal from the same room or leave your current room first.', 'error');
      return;
    }
    if (desc.type === 'offer') {
      rtcPeer?.close?.();
      rtcPeer = new RTCPeerConnection({ iceServers: [] });
      rtcPeer.ondatachannel = ev => setupRtcChannel(ev.channel, true);
      await rtcPeer.setRemoteDescription(desc);
      if (!currentCode) {
        store.clearPairedDevices();
        store.setRoomMeta({ code, role: 'peer' });
      }
      const answer = await rtcPeer.createAnswer();
      await rtcPeer.setLocalDescription(answer);
      await new Promise(resolve => {
        if (rtcPeer.iceGatheringState === 'complete') return resolve();
        const t = setTimeout(resolve, 1200);
        rtcPeer.onicegatheringstatechange = () => {
          if (rtcPeer.iceGatheringState === 'complete') {
            clearTimeout(t);
            resolve();
          }
        };
      });
      rtcLocalSdp = localSignal();
      rtcStatus = 'Answer generated — send it back to the first peer.';
      renderModal();
    } else if (desc.type === 'answer' && rtcPeer) {
      await rtcPeer.setRemoteDescription(desc);
      rtcStatus = 'Answer accepted — connecting peer channel…';
      renderModal();
    }
  }

  function renderModal() {
    if (!body) return;
    const state = store.getState();
    const roomCode = state.room?.code || '';
    const deviceName = state.room?.deviceName || 'This device';
    const peers = state.pairedDevices || [];
    const totalMembers = memberCount(state);
    const inviteUrl = roomCode ? buildInviteUrl(state, true) : '';

    let qrMarkup = '';
    if (inviteUrl) {
      try {
        qrMarkup = qrToSvg(inviteUrl, { size: 176, ecLevel: 'M' });
      } catch {
        const shortUrl = buildInviteUrl(state, false);
        qrMarkup = qrToSvg(shortUrl, { size: 176, ecLevel: 'M' });
      }
    }

    body.innerHTML = `
      <div class="share-intro">
        <p class="muted" style="margin:0;">Share this day plan directly with flatmates or friends (up to ${MAX_ROOM_MEMBERS} people). Zero servers, zero accounts, and any paired peer can edit or unpair.</p>
      </div>

      <div class="field">
        <label class="field-label" for="share-device-name">Your device name</label>
        <div class="share-inline-row">
          <input id="share-device-name" type="text" maxlength="40" value="${escapeHtml(deviceName)}" placeholder="e.g. Alex's Phone" />
          <button type="button" class="btn btn-sm" data-share-action="save-name">Save</button>
        </div>
      </div>

      ${roomCode ? `
        <div class="share-room-card card">
          <div class="card-body share-room-grid">
            <div class="share-qr-box">${qrMarkup}</div>
            <div class="share-room-details">
              <div class="field-label">Active Room Code</div>
              <div class="share-code-display" data-testid="room-code">${escapeHtml(roomCode)}</div>
              <div class="share-capacity-pill">
                <span class="chip">${totalMembers} / ${MAX_ROOM_MEMBERS} people</span>
                <span class="chip">${peers.length} paired</span>
              </div>
              <div class="share-btn-row">
                <button type="button" class="btn btn-primary btn-sm" data-share-action="copy-code">Copy Code</button>
                <button type="button" class="btn btn-sm" data-share-action="copy-link">Copy Invite Link</button>
                <button type="button" class="btn btn-sm" data-share-action="sync-now">Sync Now</button>
                <button type="button" class="btn btn-danger btn-sm" data-share-action="leave-room">Leave &amp; Unpair All</button>
              </div>
            </div>
          </div>
        </div>
      ` : `
        <div class="share-start-box card">
          <div class="card-body">
            <p style="margin:0 0 10px;"><strong>Start a private peer room</strong> to generate a short code and QR invite.</p>
            <button type="button" class="btn btn-primary" data-share-action="start-room">Create Share Room &amp; QR</button>
          </div>
        </div>
      `}

      <div class="card">
        <div class="card-body">
          <form id="share-join-form" class="field">
            <label class="field-label" for="share-join-input">Join another room (code or invite link)</label>
            <div class="share-inline-row">
              <input id="share-join-input" type="text" placeholder="Enter code e.g. K7M-4NP or paste link" autocomplete="off" />
              <button type="submit" class="btn btn-primary btn-sm">Join Room</button>
            </div>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <strong>Paired Devices (${peers.length})</strong>
          <span class="muted" style="font-size:0.78rem;">Equal edit &amp; unpair rights</span>
        </div>
        <div class="card-body">
          ${peers.length ? `
            <ul class="paired-list">
              ${peers.map(p => `
                <li class="paired-item">
                  <div>
                    <div class="paired-name">${escapeHtml(p.name)}</div>
                    <div class="muted" style="font-size:0.76rem;">Status: ${escapeHtml(p.status || 'connected')}</div>
                  </div>
                  <button type="button" class="btn btn-danger btn-sm" data-share-unpair="${escapeHtml(p.deviceId)}">Unpair</button>
                </li>
              `).join('')}
            </ul>
          ` : `
            <p class="muted" style="margin:0; font-size:0.84rem;">No paired devices yet. Open this app in another window or scan the QR code and enter the room code to pair.</p>
          `}
        </div>
      </div>

      <details class="card share-webrtc-drawer" ${rtcDrawerOpen ? 'open' : ''}>
        <summary class="card-header" style="cursor:pointer;">
          <strong>Manual Cross-Device Direct Link (Local WebRTC)</strong>
          <span class="muted" style="font-size:0.76rem;">No server</span>
        </summary>
        <div class="card-body intake-stack">
          <p class="muted" style="margin:0; font-size:0.8rem;">Optional copy-paste Offer/Answer exchange using local candidates only (zero external servers).</p>
          <div class="share-btn-row">
            <button type="button" class="btn btn-sm" data-share-action="rtc-offer">Create Local Offer</button>
          </div>
          ${rtcStatus ? `<div class="muted" style="font-size:0.8rem;">${escapeHtml(rtcStatus)}</div>` : ''}
          ${rtcLocalSdp ? `
            <div class="field">
              <label class="field-label">Your local signal (copy to peer)</label>
              <textarea rows="3" readonly>${escapeHtml(rtcLocalSdp)}</textarea>
            </div>
          ` : ''}
          <div class="field">
            <label class="field-label" for="share-rtc-remote">Paste peer offer or answer</label>
            <textarea id="share-rtc-remote" rows="3" placeholder="Paste peer JSON signal here…"></textarea>
            <div>
              <button type="button" class="btn btn-sm" data-share-action="rtc-accept">Accept Signal</button>
            </div>
          </div>
        </div>
      </details>
    `;
  }

  function handleModalClick(event) {
    const unpairBtn = event.target.closest('[data-share-unpair]');
    if (unpairBtn) {
      unpairPeer(unpairBtn.dataset.shareUnpair);
      return;
    }

    const actionBtn = event.target.closest('[data-share-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.shareAction;
    const state = store.getState();

    if (action === 'save-name') {
      const input = body.querySelector('#share-device-name');
      const nextName = input?.value?.trim().slice(0, 40);
      if (nextName) {
        store.setRoomMeta({ deviceName: nextName });
        onNotify?.(`Device renamed to "${nextName}".`, 'success');
        renderModal();
      }
    } else if (action === 'start-room') {
      startRoom();
    } else if (action === 'copy-code') {
      const code = state.room?.code || '';
      navigator.clipboard?.writeText(code)
        .then(() => onNotify?.(`Room code ${code} copied.`, 'success'))
        .catch(() => onNotify?.(`Room code: ${code}`, 'info'));
    } else if (action === 'copy-link') {
      const url = buildInviteUrl(state, true);
      navigator.clipboard?.writeText(url)
        .then(() => onNotify?.('Invite link copied to clipboard.', 'success'))
        .catch(() => onNotify?.('Could not access clipboard.', 'error'));
    } else if (action === 'sync-now') {
      broadcastPlan(true);
      onNotify?.('Broadcasted latest plan to paired peers.', 'success');
    } else if (action === 'leave-room') {
      leaveRoom();
    } else if (action === 'rtc-offer') {
      rtcDrawerOpen = true;
      createManualRtcOffer().catch(() => {
        rtcStatus = 'Failed to create local WebRTC offer.';
        renderModal();
      });
    } else if (action === 'rtc-accept') {
      rtcDrawerOpen = true;
      const remoteInput = body.querySelector('#share-rtc-remote');
      if (remoteInput?.value?.trim()) {
        acceptManualRtcSignal(remoteInput.value.trim()).catch(() => {
          onNotify?.('Failed to accept WebRTC signal.', 'error');
        });
      }
    }
  }

  function handleModalSubmit(event) {
    const form = event.target.closest('#share-join-form');
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector('#share-join-input');
    const raw = input?.value?.trim() || '';
    if (!raw) return;

    // Support pasting full invite URL with #room=...&p=...
    if (raw.includes('room=')) {
      const hashIdx = raw.indexOf('#');
      const queryPart = hashIdx >= 0 ? raw.slice(hashIdx + 1) : raw;
      const params = new URLSearchParams(queryPart);
      const code = params.get('room');
      const payload = params.get('p');
      let decoded = null;
      if (payload) {
        try {
          decoded = JSON.parse(fromBase64Url(payload));
        } catch {
          onNotify?.('Invite link payload is malformed.', 'error');
          return;
        }
      }
      joinRoom(code, decoded);
      return;
    }

    joinRoom(raw, null);
  }

  function handleStorageEvent(event) {
    if (event.key !== STORAGE_RELAY_KEY || !event.newValue) return;
    try {
      handleEnvelope(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed storage relay
    }
  }

  // Init transport listeners
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = ev => handleEnvelope(ev.data);
    } catch {
      channel = null;
    }
  }
  window.addEventListener('storage', handleStorageEvent);
  body?.addEventListener('click', handleModalClick);
  body?.addEventListener('submit', handleModalSubmit);

  // Auto-broadcast local task/pref edits to paired room peers
  unsubStore = store.subscribe(nextState => {
    if (!applyingRemote && nextState.room?.code) {
      clearTimeout(broadcastTimer);
      broadcastTimer = setTimeout(() => broadcastPlan(false), 180);
    }
  });

  function openModal() {
    renderModal();
    if (!modal) return;
    modal.classList.remove('is-hidden');
    modal.setAttribute('aria-hidden', 'false');
    const first = modal.querySelector('button, input');
    first?.focus?.();
  }

  function closeModal() {
    if (!modal) return;
    modal.classList.add('is-hidden');
    modal.setAttribute('aria-hidden', 'true');
  }

  function getStatus() {
    const state = store.getState();
    return {
      roomCode: state.room?.code || '',
      pairedCount: state.pairedDevices?.length || 0,
      memberCount: memberCount(state),
      maxMembers: MAX_ROOM_MEMBERS
    };
  }

  function destroy() {
    clearTimeout(broadcastTimer);
    unsubStore?.();
    channel?.close?.();
    rtcChannel?.close?.();
    rtcPeer?.close?.();
    window.removeEventListener('storage', handleStorageEvent);
    body?.removeEventListener('click', handleModalClick);
    body?.removeEventListener('submit', handleModalSubmit);
  }

  return {
    openModal,
    closeModal,
    handleUrlHash,
    broadcastPlan,
    getStatus,
    destroy
  };
}
