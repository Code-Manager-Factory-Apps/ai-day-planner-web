import { createTask, createDefaultPrefs, cloneData, uid } from './types.js';
import { SAMPLE_DAY, BUILTIN_TEMPLATES } from './sample-data.js';
import { todayKey, fromMin, clamp } from './time.js';

const STORAGE_KEY = 'daycraft.v1.state';
const SESSION_ROOM_KEY = 'daycraft.v1.room';
const SESSION_DEVICE_KEY = 'daycraft.v1.deviceId';
const MAX_UNDO = 30;
const MAX_HISTORY = 40;
const MAX_PEERS = 29; // 29 paired peers + self = 30 people max per room

function getOrCreateSessionDeviceId() {
  try {
    let id = sessionStorage.getItem(SESSION_DEVICE_KEY);
    if (!id) {
      id = uid('dev');
      sessionStorage.setItem(SESSION_DEVICE_KEY, id);
    }
    return id;
  } catch {
    return uid('dev');
  }
}

function defaultDeviceName() {
  const suffix = Math.floor(100 + Math.random() * 900);
  return `Planner-${suffix}`;
}

function buildInitialState() {
  return {
    dateKey: todayKey(),
    dayTitle: SAMPLE_DAY.title,
    tasks: cloneData(SAMPLE_DAY.tasks).map(createTask),
    prefs: createDefaultPrefs(SAMPLE_DAY.prefs),
    schedule: null,
    history: [],
    templates: [],
    simTimeMin: null,
    room: {
      code: '',
      role: 'peer',
      deviceId: getOrCreateSessionDeviceId(),
      deviceName: defaultDeviceName()
    },
    pairedDevices: [],
    undoStack: []
  };
}

function loadPersistedState() {
  const base = buildInitialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = JSON.parse(raw || '{}');
    if (!parsed || typeof parsed !== 'object') return base;

    const tasks = Array.isArray(parsed.tasks) ? parsed.tasks.map(createTask) : base.tasks;
    const prefs = createDefaultPrefs(parsed.prefs || base.prefs);
    const history = Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [];
    const templates = Array.isArray(parsed.templates) ? parsed.templates.filter(t => t && !t.builtin) : [];
    const schedule = parsed.schedule && Array.isArray(parsed.schedule.blocks) ? parsed.schedule : null;
    if (schedule?.stats) schedule.stats.doneCount = tasks.filter(task => task.done).length;
    // Migrate old room data only in the session that owned it.
    let session = parsed.room?.deviceId === base.room.deviceId ? parsed : {};
    try {
      session = JSON.parse(sessionStorage.getItem(SESSION_ROOM_KEY)) || session;
    } catch { /* Keep the planner usable without session storage. */ }
    const pairedDevices = Array.isArray(session.pairedDevices)
      ? session.pairedDevices.filter(d => d && d.deviceId).slice(0, MAX_PEERS)
      : [];

    return {
      ...base,
      dateKey: typeof parsed.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dateKey)
        ? parsed.dateKey
        : todayKey(),
      dayTitle: typeof parsed.dayTitle === 'string' && parsed.dayTitle.trim()
        ? parsed.dayTitle.trim().slice(0, 120)
        : base.dayTitle,
      tasks,
      prefs,
      schedule,
      history,
      templates,
      simTimeMin: Number.isFinite(parsed.simTimeMin) ? parsed.simTimeMin : null,
      room: {
        code: typeof session.room?.code === 'string' ? session.room.code : '',
        role: session.room?.role === 'host' ? 'host' : 'peer',
        deviceId: base.room.deviceId,
        deviceName: typeof session.room?.deviceName === 'string' && session.room.deviceName.trim()
          ? session.room.deviceName.trim().slice(0, 40)
          : base.room.deviceName
      },
      pairedDevices,
      undoStack: []
    };
  } catch {
    return base;
  }
}

export function createStore() {
  let state = loadPersistedState();
  const listeners = new Set();

  function persist() {
    try {
      sessionStorage.setItem(SESSION_ROOM_KEY, JSON.stringify({
        room: state.room, pairedDevices: state.pairedDevices
      }));
    } catch { /* Planner storage is independent of the room session. */ }
    try {
      const toSave = {
        dateKey: state.dateKey,
        dayTitle: state.dayTitle,
        tasks: state.tasks,
        prefs: state.prefs,
        schedule: state.schedule,
        history: state.history,
        templates: state.templates,
        simTimeMin: state.simTimeMin
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // Ignore storage quota or private-browsing write errors
    }
  }

  function emit() {
    persist();
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (err) {
        console.error('Store listener error:', err);
      }
    }
  }

  function pushUndoSnapshot() {
    const snap = {
      dateKey: state.dateKey,
      dayTitle: state.dayTitle,
      tasks: cloneData(state.tasks),
      prefs: cloneData(state.prefs),
      schedule: cloneData(state.schedule)
    };
    const nextStack = [...state.undoStack, snap];
    if (nextStack.length > MAX_UNDO) nextStack.shift();
    state = { ...state, undoStack: nextStack };
  }

  function getAllTemplates() {
    return [...BUILTIN_TEMPLATES, ...state.templates];
  }

  return {
    getState() {
      return state;
    },

    getAllTemplates,

    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setDayTitle(title) {
      const clean = String(title ?? '').trim().slice(0, 120) || 'My Day Plan';
      state = { ...state, dayTitle: clean };
      emit();
    },

    setTasks(tasks) {
      pushUndoSnapshot();
      state = {
        ...state,
        tasks: (Array.isArray(tasks) ? tasks : []).map(createTask)
      };
      emit();
    },

    addTask(partial) {
      pushUndoSnapshot();
      const task = createTask(partial);
      state = { ...state, tasks: [...state.tasks, task] };
      emit();
      return task;
    },

    addTasks(partials = []) {
      if (!Array.isArray(partials) || !partials.length) return [];
      pushUndoSnapshot();
      const added = partials.map(createTask);
      state = { ...state, tasks: [...state.tasks, ...added] };
      emit();
      return added;
    },

    updateTask(taskId, patch) {
      const exists = state.tasks.some(t => t.id === taskId);
      if (!exists) return;
      pushUndoSnapshot();
      state = {
        ...state,
        tasks: state.tasks.map(t => (t.id === taskId ? createTask({ ...t, ...patch, id: t.id }) : t))
      };
      emit();
    },

    deleteTask(taskId) {
      if (!state.tasks.some(t => t.id === taskId)) return;
      pushUndoSnapshot();
      state = {
        ...state,
        tasks: state.tasks.filter(t => t.id !== taskId)
      };
      emit();
    },

    toggleTaskDone(taskId) {
      const target = state.tasks.find(t => t.id === taskId);
      if (!target) return;
      pushUndoSnapshot();
      const nextDone = !target.done;
      const tasks = state.tasks.map(t => t.id === taskId ? { ...t, done: nextDone } : t);
      state = {
        ...state,
        tasks,
        schedule: state.schedule
          ? {
              ...state.schedule,
              stats: { ...state.schedule.stats, doneCount: tasks.filter(t => t.done).length },
              blocks: state.schedule.blocks.map(b => (b.taskId === taskId ? { ...b, done: nextDone } : b))
            }
          : state.schedule
      };
      emit();
    },

    toggleTaskLock(taskId, explicitStartMin = null) {
      const target = state.tasks.find(t => t.id === taskId);
      if (!target || target.fixed) return;
      pushUndoSnapshot();
      const nextLocked = !target.locked;
      let lockedStart = null;
      if (nextLocked) {
        if (Number.isFinite(explicitStartMin)) {
          lockedStart = fromMin(explicitStartMin);
        } else {
          const blk = state.schedule?.blocks?.find(b => b.taskId === taskId);
          lockedStart = blk ? fromMin(blk.startMin) : (target.lockedStart || state.prefs.dayStart);
        }
      }
      state = {
        ...state,
        tasks: state.tasks.map(t => (t.id === taskId
          ? { ...t, locked: nextLocked, lockedStart }
          : t)),
        schedule: state.schedule
          ? {
              ...state.schedule,
              blocks: state.schedule.blocks.map(b => (b.taskId === taskId ? { ...b, locked: nextLocked } : b))
            }
          : state.schedule
      };
      emit();
    },

    bumpTaskPriority(taskId) {
      const target = state.tasks.find(t => t.id === taskId);
      if (!target) return;
      pushUndoSnapshot();
      const nextImp = target.importance === 'could' ? 'should' : 'must';
      state = {
        ...state,
        tasks: state.tasks.map(t => (t.id === taskId
          ? { ...t, importance: nextImp, doToday: true }
          : t))
      };
      emit();
    },

    moveOrResizeTask(taskId, { startMin, minutes } = {}) {
      const target = state.tasks.find(t => t.id === taskId);
      if (!target) return;
      pushUndoSnapshot();
      const nextMinutes = Number.isFinite(minutes) ? clamp(Math.round(minutes), 5, 720) : target.minutes;
      const patch = { minutes: nextMinutes };

      if (Number.isFinite(startMin)) {
        const hhmm = fromMin(startMin);
        if (target.fixed) {
          patch.fixed = true;
          patch.fixedStart = hhmm;
        } else {
          patch.locked = true;
          patch.lockedStart = hhmm;
        }
      }

      state = {
        ...state,
        tasks: state.tasks.map(t => (t.id === taskId ? createTask({ ...t, ...patch, id: t.id }) : t))
      };
      emit();
    },

    setPrefs(prefsPatch) {
      pushUndoSnapshot();
      state = {
        ...state,
        prefs: createDefaultPrefs({ ...state.prefs, ...prefsPatch })
      };
      emit();
    },

    setSchedule(scheduleResult) {
      state = { ...state, schedule: scheduleResult };
      emit();
    },

    saveCurrentDayToHistory(customTitle) {
      const label = String(customTitle ?? '').trim() || state.dayTitle || `Plan ${state.dateKey}`;
      const entry = {
        id: uid('hist'),
        savedAt: new Date().toISOString(),
        dateKey: state.dateKey || todayKey(),
        dayTitle: label.slice(0, 120),
        tasks: cloneData(state.tasks),
        prefs: cloneData(state.prefs),
        schedule: cloneData(state.schedule)
      };
      const nextHistory = [entry, ...state.history].slice(0, MAX_HISTORY);
      state = { ...state, history: nextHistory };
      emit();
      return entry;
    },

    loadHistoryDay(historyId) {
      const entry = state.history.find(h => h.id === historyId);
      if (!entry) return false;
      pushUndoSnapshot();
      state = {
        ...state,
        dateKey: entry.dateKey || todayKey(),
        dayTitle: entry.dayTitle || 'Saved Day',
        tasks: cloneData(entry.tasks || []).map(createTask),
        prefs: createDefaultPrefs(entry.prefs || {}),
        schedule: cloneData(entry.schedule || null)
      };
      emit();
      return true;
    },

    deleteHistoryDay(historyId) {
      state = {
        ...state,
        history: state.history.filter(h => h.id !== historyId)
      };
      emit();
    },

    applyTemplate(templateId) {
      const tpl = getAllTemplates().find(t => t.id === templateId);
      if (!tpl) return false;
      pushUndoSnapshot();
      state = {
        ...state,
        dateKey: todayKey(),
        dayTitle: tpl.name,
        prefs: createDefaultPrefs(cloneData(tpl.prefs)),
        tasks: cloneData(tpl.tasks || []).map(t => createTask({
          ...t,
          id: uid('task'),
          done: false
        })),
        schedule: null
      };
      emit();
      return true;
    },

    saveCurrentAsTemplate(name, description = '') {
      const cleanName = String(name ?? '').trim().slice(0, 80) || `${state.dayTitle} Template`;
      const tpl = {
        id: uid('tpl'),
        name: cleanName,
        description: String(description ?? '').trim().slice(0, 180) || `${state.tasks.length} tasks · ${state.prefs.dayStart}–${state.prefs.dayEnd}`,
        builtin: false,
        createdAt: new Date().toISOString(),
        prefs: cloneData(state.prefs),
        tasks: cloneData(state.tasks).map(t => ({ ...t, done: false }))
      };
      state = {
        ...state,
        templates: [tpl, ...state.templates].slice(0, 30)
      };
      emit();
      return tpl;
    },

    deleteTemplate(templateId) {
      state = {
        ...state,
        templates: state.templates.filter(t => t.id !== templateId)
      };
      emit();
    },

    resetToSample() {
      pushUndoSnapshot();
      state = {
        ...state,
        dateKey: todayKey(),
        dayTitle: SAMPLE_DAY.title,
        tasks: cloneData(SAMPLE_DAY.tasks).map(createTask),
        prefs: createDefaultPrefs(SAMPLE_DAY.prefs),
        schedule: null,
        simTimeMin: null
      };
      emit();
    },

    clearAllTasks() {
      pushUndoSnapshot();
      state = {
        ...state,
        tasks: [],
        schedule: null
      };
      emit();
    },

    setSimTime(minOrNull) {
      const val = Number.isFinite(minOrNull) ? clamp(Math.round(minOrNull), 0, 1435) : null;
      state = { ...state, simTimeMin: val };
      emit();
    },

    applySharedPlan(plan) {
      if (!plan || typeof plan !== 'object') return false;
      pushUndoSnapshot();
      state = {
        ...state,
        dateKey: typeof plan.dateKey === 'string' ? plan.dateKey : state.dateKey,
        dayTitle: typeof plan.dayTitle === 'string' && plan.dayTitle.trim()
          ? plan.dayTitle.trim().slice(0, 120)
          : state.dayTitle,
        tasks: Array.isArray(plan.tasks) ? plan.tasks.map(createTask) : state.tasks,
        prefs: plan.prefs ? createDefaultPrefs(plan.prefs) : state.prefs,
        schedule: plan.schedule || null
      };
      emit();
      return true;
    },

    setRoomMeta(metaPatch) {
      state = {
        ...state,
        room: {
          ...state.room,
          ...metaPatch,
          deviceId: state.room.deviceId || getOrCreateSessionDeviceId()
        }
      };
      emit();
    },

    upsertPairedDevice(device) {
      if (!device || !device.deviceId || device.deviceId === state.room.deviceId) return false;
      const existingIdx = state.pairedDevices.findIndex(d => d.deviceId === device.deviceId);
      if (existingIdx === -1 && state.pairedDevices.length >= MAX_PEERS) {
        return false; // 30-person limit reached (29 peers + self)
      }
      const normalized = {
        deviceId: String(device.deviceId).slice(0, 64),
        name: String(device.name || 'Peer device').trim().slice(0, 40) || 'Peer device',
        status: device.status || 'connected',
        pairedAt: device.pairedAt || new Date().toISOString(),
        lastSeenAt: new Date().toISOString()
      };
      const next = [...state.pairedDevices];
      if (existingIdx >= 0) {
        next[existingIdx] = { ...next[existingIdx], ...normalized };
      } else {
        next.push(normalized);
      }
      state = { ...state, pairedDevices: next };
      emit();
      return true;
    },

    removePairedDevice(deviceId) {
      if (!state.pairedDevices.some(d => d.deviceId === deviceId)) return false;
      state = {
        ...state,
        pairedDevices: state.pairedDevices.filter(d => d.deviceId !== deviceId)
      };
      emit();
      return true;
    },

    clearPairedDevices() {
      if (!state.pairedDevices.length) return;
      state = { ...state, pairedDevices: [] };
      emit();
    },

    undo() {
      if (!state.undoStack.length) return false;
      const prev = state.undoStack[state.undoStack.length - 1];
      const nextStack = state.undoStack.slice(0, -1);
      state = {
        ...state,
        dateKey: prev.dateKey,
        dayTitle: prev.dayTitle,
        tasks: prev.tasks,
        prefs: prev.prefs,
        schedule: prev.schedule,
        undoStack: nextStack
      };
      emit();
      return true;
    }
  };
}
