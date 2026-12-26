import { clamp, toMin, fromMin } from './time.js';

export const TASK_TYPES = ['deep', 'light', 'errand', 'call'];
export const IMPORTANCE_LEVELS = ['must', 'should', 'could'];

export const TYPE_META = {
  deep: { label: 'Deep Focus', short: 'Deep', cls: 'type-deep' },
  light: { label: 'Light Work', short: 'Light', cls: 'type-light' },
  errand: { label: 'Errand', short: 'Errand', cls: 'type-errand' },
  call: { label: 'Call / Meeting', short: 'Call', cls: 'type-call' },
  fixed: { label: 'Fixed Appointment', short: 'Fixed', cls: 'type-fixed' },
  meal: { label: 'Meal Break', short: 'Meal', cls: 'type-meal' },
  break: { label: 'Recovery Break', short: 'Break', cls: 'type-break' },
  buffer: { label: 'Buffer', short: 'Buffer', cls: 'type-buffer' }
};

export const IMPORTANCE_META = {
  must: { label: 'Must', rank: 3, cls: 'imp-must' },
  should: { label: 'Should', rank: 2, cls: 'imp-should' },
  could: { label: 'Could', rank: 1, cls: 'imp-could' }
};

export const ENERGY_PRESETS = {
  morning: { label: 'Morning peak (08:30–12:00)', start: '08:30', end: '12:00' },
  midday: { label: 'Midday peak (10:30–14:30)', start: '10:30', end: '14:30' },
  afternoon: { label: 'Afternoon peak (13:30–17:00)', start: '13:30', end: '17:00' },
  custom: { label: 'Custom window', start: '09:00', end: '12:30' }
};

let seq = 0;
export function uid(prefix = 'id') {
  seq += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}_${rand}`;
}

export function cloneData(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function normalizeTimeOrNull(value) {
  const m = toMin(value);
  return m === null ? null : fromMin(m);
}

export function createTask(partial = {}) {
  const fixed = Boolean(partial.fixed);
  const fixedStart = fixed ? normalizeTimeOrNull(partial.fixedStart) : null;
  const locked = Boolean(partial.locked);
  const lockedStart = locked ? normalizeTimeOrNull(partial.lockedStart) : null;
  const type = TASK_TYPES.includes(partial.type) ? partial.type : 'light';
  const importance = IMPORTANCE_LEVELS.includes(partial.importance) ? partial.importance : 'should';
  const rawMinutes = Number(partial.minutes);
  const minutes = Number.isFinite(rawMinutes) ? clamp(Math.round(rawMinutes), 5, 720) : 30;
  const title = String(partial.title ?? '').trim().slice(0, 200) || 'Untitled task';

  return {
    id: typeof partial.id === 'string' && partial.id.trim() ? partial.id.trim() : uid('task'),
    title,
    minutes,
    importance,
    type,
    deadline: normalizeTimeOrNull(partial.deadline),
    doToday: partial.doToday !== undefined ? Boolean(partial.doToday) : importance === 'must',
    fixed: Boolean(fixed && fixedStart),
    fixedStart,
    locked: Boolean(locked && lockedStart),
    lockedStart,
    done: Boolean(partial.done),
    notes: String(partial.notes ?? '').trim().slice(0, 400)
  };
}

export function createDefaultPrefs(partial = {}) {
  const dayStartMin = toMin(partial.dayStart) ?? toMin('08:30');
  const rawEndMin = toMin(partial.dayEnd) ?? toMin('18:00');
  const dayEndMin = rawEndMin > dayStartMin + 30 ? rawEndMin : Math.min(1435, dayStartMin + 540);

  const energyPreset = ENERGY_PRESETS[partial.energyPreset] ? partial.energyPreset : 'morning';
  const presetObj = ENERGY_PRESETS[energyPreset];
  const energyStartMin = toMin(partial.energyStart) ?? toMin(presetObj.start);
  const rawEnergyEnd = toMin(partial.energyEnd) ?? toMin(presetObj.end);
  const energyEndMin = rawEnergyEnd > energyStartMin ? rawEnergyEnd : Math.min(dayEndMin, energyStartMin + 180);

  const defaultMeals = [
    { id: 'lunch', label: 'Lunch break', start: '12:45', minutes: 45, enabled: true }
  ];

  const meals = Array.isArray(partial.meals)
    ? partial.meals.slice(0, 4).map((meal, idx) => {
        const startM = toMin(meal?.start) ?? toMin('12:30');
        const mins = clamp(Math.round(Number(meal?.minutes) || 30), 10, 120);
        return {
          id: typeof meal?.id === 'string' && meal.id ? meal.id : `meal_${idx + 1}`,
          label: String(meal?.label ?? 'Meal break').trim().slice(0, 60) || 'Meal break',
          start: fromMin(startM),
          minutes: mins,
          enabled: meal?.enabled !== undefined ? Boolean(meal.enabled) : true
        };
      })
    : defaultMeals;

  return {
    dayStart: fromMin(dayStartMin),
    dayEnd: fromMin(dayEndMin),
    energyPreset,
    energyStart: fromMin(energyStartMin),
    energyEnd: fromMin(energyEndMin),
    protectFirstHour: partial.protectFirstHour !== undefined ? Boolean(partial.protectFirstHour) : true,
    bufferMin: clamp(Math.round(Number(partial.bufferMin ?? 10)), 0, 60),
    breakMin: clamp(Math.round(Number(partial.breakMin ?? 15)), 0, 90),
    maxDeepBeforeBreak: clamp(Math.round(Number(partial.maxDeepBeforeBreak ?? 2)), 1, 6),
    meals
  };
}
