import { createTask, createDefaultPrefs } from './types.js';

export const SAMPLE_DAY = {
  title: 'Focused Studio Day',
  prefs: createDefaultPrefs({
    dayStart: '08:30',
    dayEnd: '18:00',
    energyPreset: 'morning',
    energyStart: '08:30',
    energyEnd: '12:30',
    protectFirstHour: true,
    bufferMin: 10,
    breakMin: 15,
    maxDeepBeforeBreak: 2,
    meals: [
      { id: 'lunch', label: 'Lunch break', start: '12:45', minutes: 45, enabled: true }
    ]
  }),
  tasks: [
    createTask({
      id: 'sample_1',
      title: 'Draft Q3 roadmap proposal',
      minutes: 75,
      importance: 'must',
      type: 'deep',
      deadline: '12:30',
      doToday: true,
      notes: 'Outline milestones and resource trade-offs before review.'
    }),
    createTask({
      id: 'sample_2',
      title: 'Product design review',
      minutes: 45,
      importance: 'must',
      type: 'call',
      fixed: true,
      fixedStart: '10:30',
      doToday: true,
      notes: 'Walk through timeline prototypes with Maya and Sam.'
    }),
    createTask({
      id: 'sample_3',
      title: 'Refactor checkout validation flow',
      minutes: 60,
      importance: 'must',
      type: 'deep',
      doToday: true,
      notes: 'Simplify address and error-state edge cases.'
    }),
    createTask({
      id: 'sample_4',
      title: 'Confirm courier pickup window',
      minutes: 20,
      importance: 'must',
      type: 'call',
      deadline: '14:30',
      doToday: true
    }),
    createTask({
      id: 'sample_5',
      title: 'Dentist check-up',
      minutes: 45,
      importance: 'must',
      type: 'errand',
      fixed: true,
      fixedStart: '15:30',
      doToday: true,
      notes: 'Elm Street clinic — leave 10m early.'
    }),
    createTask({
      id: 'sample_6',
      title: 'Clear inbox & triage support notes',
      minutes: 30,
      importance: 'should',
      type: 'light',
      doToday: true
    }),
    createTask({
      id: 'sample_7',
      title: 'Drop off return parcel & pick up coffee beans',
      minutes: 30,
      importance: 'should',
      type: 'errand',
      doToday: true
    }),
    createTask({
      id: 'sample_8',
      title: 'Review weekly onboarding metrics',
      minutes: 45,
      importance: 'should',
      type: 'deep',
      doToday: false
    }),
    createTask({
      id: 'sample_9',
      title: 'Tidy shared workspace bookmarks',
      minutes: 20,
      importance: 'could',
      type: 'light',
      doToday: false
    })
  ]
};

export const BUILTIN_TEMPLATES = [
  {
    id: 'tpl_office_focus',
    name: 'Office Focus Day',
    description: 'Protected morning deep work, midday syncs, and batched afternoon admin.',
    builtin: true,
    prefs: createDefaultPrefs({
      dayStart: '08:30',
      dayEnd: '17:30',
      energyPreset: 'morning',
      energyStart: '08:30',
      energyEnd: '12:00',
      protectFirstHour: true,
      bufferMin: 10,
      breakMin: 15,
      maxDeepBeforeBreak: 2,
      meals: [{ id: 'lunch', label: 'Lunch break', start: '12:30', minutes: 45, enabled: true }]
    }),
    tasks: [
      createTask({ id: 'of_1', title: 'Top priority deep-work deliverable', minutes: 90, importance: 'must', type: 'deep', deadline: '12:00', doToday: true }),
      createTask({ id: 'of_2', title: 'Team stand-up sync', minutes: 30, importance: 'must', type: 'call', fixed: true, fixedStart: '10:30', doToday: true }),
      createTask({ id: 'of_3', title: 'Write project status summary', minutes: 45, importance: 'must', type: 'deep', doToday: true }),
      createTask({ id: 'of_4', title: 'Client check-in call', minutes: 30, importance: 'must', type: 'call', fixed: true, fixedStart: '14:00', doToday: true }),
      createTask({ id: 'of_5', title: 'Batch email replies & Slack follow-ups', minutes: 30, importance: 'should', type: 'light', doToday: true }),
      createTask({ id: 'of_6', title: 'Prep tomorrow’s agenda & desk reset', minutes: 20, importance: 'could', type: 'light', doToday: true })
    ]
  },
  {
    id: 'tpl_errand_saturday',
    name: 'Errand Saturday',
    description: 'Relaxed start, grouped neighbourhood errands, and afternoon home reset.',
    builtin: true,
    prefs: createDefaultPrefs({
      dayStart: '09:30',
      dayEnd: '17:00',
      energyPreset: 'morning',
      energyStart: '09:30',
      energyEnd: '12:30',
      protectFirstHour: false,
      bufferMin: 15,
      breakMin: 15,
      maxDeepBeforeBreak: 2,
      meals: [{ id: 'lunch', label: 'Café lunch', start: '13:00', minutes: 60, enabled: true }]
    }),
    tasks: [
      createTask({ id: 'es_1', title: 'Farmers market & weekly groceries', minutes: 60, importance: 'must', type: 'errand', deadline: '12:00', doToday: true }),
      createTask({ id: 'es_2', title: 'Hardware store & pharmacy pickup', minutes: 40, importance: 'must', type: 'errand', doToday: true }),
      createTask({ id: 'es_3', title: 'Laundry fold & kitchen reset', minutes: 45, importance: 'should', type: 'light', doToday: true }),
      createTask({ id: 'es_4', title: 'Call parents to catch up', minutes: 30, importance: 'should', type: 'call', doToday: true }),
      createTask({ id: 'es_5', title: 'Plan Sunday meal prep menu', minutes: 25, importance: 'could', type: 'light', doToday: false })
    ]
  },
  {
    id: 'tpl_deep_maker',
    name: 'Deep Maker Sprint',
    description: 'Two heavy build blocks with mandatory recovery breaks and zero meeting clutter.',
    builtin: true,
    prefs: createDefaultPrefs({
      dayStart: '08:00',
      dayEnd: '17:00',
      energyPreset: 'morning',
      energyStart: '08:00',
      energyEnd: '13:00',
      protectFirstHour: true,
      bufferMin: 10,
      breakMin: 20,
      maxDeepBeforeBreak: 1,
      meals: [{ id: 'lunch', label: 'Screen-free lunch', start: '13:00', minutes: 45, enabled: true }]
    }),
    tasks: [
      createTask({ id: 'dm_1', title: 'Core architecture build sprint', minutes: 90, importance: 'must', type: 'deep', doToday: true }),
      createTask({ id: 'dm_2', title: 'Integration & edge-case testing', minutes: 75, importance: 'must', type: 'deep', deadline: '13:00', doToday: true }),
      createTask({ id: 'dm_3', title: 'Write release changelog & docs', minutes: 45, importance: 'should', type: 'deep', doToday: true }),
      createTask({ id: 'dm_4', title: 'Quick demo walkthrough call', minutes: 30, importance: 'should', type: 'call', fixed: true, fixedStart: '15:30', doToday: true }),
      createTask({ id: 'dm_5', title: 'Archive scratch notes & close issues', minutes: 25, importance: 'could', type: 'light', doToday: true })
    ]
  },
  {
    id: 'tpl_flatmate_shared',
    name: 'Flatmate Shared Day',
    description: 'Coordinated household errands, shared utility check-in, and group dinner prep.',
    builtin: true,
    prefs: createDefaultPrefs({
      dayStart: '09:00',
      dayEnd: '18:30',
      energyPreset: 'midday',
      energyStart: '10:00',
      energyEnd: '14:00',
      protectFirstHour: false,
      bufferMin: 10,
      breakMin: 15,
      maxDeepBeforeBreak: 2,
      meals: [{ id: 'lunch', label: 'Shared lunch break', start: '13:00', minutes: 45, enabled: true }]
    }),
    tasks: [
      createTask({ id: 'fs_1', title: 'Bulk pantry & household supplies run', minutes: 60, importance: 'must', type: 'errand', deadline: '13:00', doToday: true }),
      createTask({ id: 'fs_2', title: 'Landlord maintenance visit window', minutes: 45, importance: 'must', type: 'call', fixed: true, fixedStart: '11:00', doToday: true }),
      createTask({ id: 'fs_3', title: 'Living room & balcony deep tidy', minutes: 50, importance: 'must', type: 'light', doToday: true }),
      createTask({ id: 'fs_4', title: 'Split monthly bills & meter readings', minutes: 25, importance: 'must', type: 'light', doToday: true }),
      createTask({ id: 'fs_5', title: 'Prep ingredients for flatmate dinner', minutes: 45, importance: 'should', type: 'errand', fixed: true, fixedStart: '17:00', doToday: true }),
      createTask({ id: 'fs_6', title: 'Drop recycling & donate old books', minutes: 30, importance: 'could', type: 'errand', doToday: false })
    ]
  }
];
