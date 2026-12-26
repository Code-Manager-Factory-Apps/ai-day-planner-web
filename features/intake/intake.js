import {
  TASK_TYPES,
  IMPORTANCE_LEVELS,
  TYPE_META,
  IMPORTANCE_META,
  ENERGY_PRESETS,
  uid
} from '../../shared/types.js';
import { fmtDur, toMin, clamp } from '../../shared/time.js';
import { parseBulkDump } from '../scheduler/parser.js';

const QUICK_DURATIONS = [15, 30, 45, 60, 90, 120];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createInitialDraft() {
  return {
    title: '',
    minutes: 30,
    importance: 'should',
    type: 'light',
    deadline: '',
    doToday: false,
    fixed: false,
    fixedStart: '09:00',
    notes: ''
  };
}

export function mountIntake(container, { store, onScheduleChange, onNotify } = {}) {
  if (!container) {
    return { render() {}, openTaskEditor() {}, destroy() {} };
  }

  let draft = createInitialDraft();
  let bulkOpen = false;
  let bulkText = '';
  let prefsOpen = false;
  let taskFilter = 'all'; // 'all' | 'pending' | 'done'
  let editingTaskId = null;
  let editorBackdrop = null;
  let destroyed = false;

  container.innerHTML = `
    <div class="intake-stack">
      <section class="card" aria-label="Add task">
        <div class="card-header">
          <div>
            <strong>Brain Dump</strong>
            <span class="badge" data-role="task-count">0</span>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-bulk" aria-expanded="false">
              Bulk paste
            </button>
          </div>
        </div>
        <div class="card-body">
          <div class="is-hidden" data-role="bulk-drawer" style="margin-bottom:12px;padding:10px;border:1px dashed var(--accent-border);border-radius:var(--radius-md);background:var(--accent-soft);">
            <div class="field">
              <label class="field-label" for="intake-bulk-text">Paste a messy list (one task per line)</label>
              <textarea id="intake-bulk-text" rows="4" placeholder="Write Q2 proposal 90m #deep must by 14:00&#10;Team standup @10:00 15m&#10;Pick up prescription 30m #errand&#10;Inbox triage 20m #light could"></textarea>
            </div>
            <div data-role="bulk-preview" style="margin-top:8px;font-size:0.8rem;color:var(--ink-secondary);"></div>
            <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" data-action="bulk-add">Add parsed tasks</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="bulk-clear">Clear</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-bulk">Close</button>
            </div>
          </div>

          <form data-role="add-form" novalidate style="display:flex;flex-direction:column;gap:10px;">
            <div class="field">
              <label class="field-label" for="intake-title">Task name</label>
              <input id="intake-title" name="title" type="text" maxlength="200" placeholder="What needs doing? e.g. Draft project brief" autocomplete="off" />
            </div>

            <div class="field">
              <span class="field-label">Duration</span>
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                <div data-role="dur-chips" style="display:flex;flex-wrap:wrap;gap:5px;"></div>
                <input id="intake-minutes" name="minutes" type="number" min="5" max="720" step="5" value="30" aria-label="Custom minutes" style="width:76px;padding:5px 8px;" />
                <span class="muted" style="font-size:0.78rem;">min</span>
              </div>
            </div>

            <div class="field-row">
              <div class="field">
                <span class="field-label">Importance</span>
                <div data-role="imp-chips" style="display:flex;flex-wrap:wrap;gap:5px;"></div>
              </div>
              <div class="field">
                <span class="field-label">Type</span>
                <div data-role="type-chips" style="display:flex;flex-wrap:wrap;gap:5px;"></div>
              </div>
            </div>

            <div class="field-row" style="align-items:end;">
              <div class="field">
                <label class="field-label" for="intake-deadline">Deadline (optional)</label>
                <input id="intake-deadline" name="deadline" type="time" />
              </div>
              <div class="field">
                <label class="field-label" for="intake-fixed-start">Fixed time</label>
                <div style="display:flex;align-items:center;gap:6px;">
                  <input id="intake-fixed" name="fixed" type="checkbox" aria-label="Fixed appointment time" style="width:auto;" />
                  <input id="intake-fixed-start" name="fixedStart" type="time" value="09:00" disabled aria-label="Fixed start time" />
                </div>
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.84rem;cursor:pointer;">
                <input id="intake-dotoday" name="doToday" type="checkbox" style="width:auto;" />
                <span>Do today (prioritize)</span>
              </label>
              <button type="submit" class="btn btn-primary btn-sm">+ Add task</button>
            </div>

            <div class="field">
              <input id="intake-notes" name="notes" type="text" maxlength="400" placeholder="Optional notes (location, link, context…)" autocomplete="off" />
            </div>
          </form>
        </div>
      </section>

      <section class="card" aria-label="Task list">
        <div class="card-header" style="flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>Tasks</strong>
            <span class="muted" data-role="task-summary" style="font-size:0.78rem;"></span>
          </div>
          <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;" data-role="task-controls">
            <button type="button" class="chip" data-filter="all">All</button>
            <button type="button" class="chip" data-filter="pending">Pending</button>
            <button type="button" class="chip" data-filter="done">Done</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="reset-sample" title="Load sample day">Sample</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="clear-tasks" title="Clear all tasks">Clear</button>
          </div>
        </div>
        <div class="card-body">
          <div class="task-list" data-role="task-list"></div>
        </div>
      </section>

      <section class="card" aria-label="Day window and preferences">
        <div class="card-header">
          <div style="display:flex;flex-direction:column;gap:2px;">
            <strong>Day Window &amp; Preferences</strong>
            <span class="muted" data-role="prefs-summary" style="font-size:0.76rem;"></span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-prefs" aria-expanded="false">
            Configure
          </button>
        </div>
        <div class="card-body is-hidden" data-role="prefs-body"></div>
      </section>
    </div>
  `;

  const els = {
    taskCount: container.querySelector('[data-role="task-count"]'),
    taskSummary: container.querySelector('[data-role="task-summary"]'),
    bulkDrawer: container.querySelector('[data-role="bulk-drawer"]'),
    bulkText: container.querySelector('#intake-bulk-text'),
    bulkPreview: container.querySelector('[data-role="bulk-preview"]'),
    addForm: container.querySelector('[data-role="add-form"]'),
    titleInput: container.querySelector('#intake-title'),
    minutesInput: container.querySelector('#intake-minutes'),
    durChips: container.querySelector('[data-role="dur-chips"]'),
    impChips: container.querySelector('[data-role="imp-chips"]'),
    typeChips: container.querySelector('[data-role="type-chips"]'),
    deadlineInput: container.querySelector('#intake-deadline'),
    fixedInput: container.querySelector('#intake-fixed'),
    fixedStartInput: container.querySelector('#intake-fixed-start'),
    doTodayInput: container.querySelector('#intake-dotoday'),
    notesInput: container.querySelector('#intake-notes'),
    taskControls: container.querySelector('[data-role="task-controls"]'),
    taskList: container.querySelector('[data-role="task-list"]'),
    prefsSummary: container.querySelector('[data-role="prefs-summary"]'),
    prefsBody: container.querySelector('[data-role="prefs-body"]'),
    toggleBulkBtn: container.querySelector('[data-action="toggle-bulk"]'),
    togglePrefsBtn: container.querySelector('[data-action="toggle-prefs"]')
  };

  function renderDraftControls() {
    els.durChips.innerHTML = QUICK_DURATIONS.map(d => {
      const active = Number(draft.minutes) === d;
      return `<button type="button" class="chip ${active ? 'type-deep' : ''}" data-dur="${d}" style="cursor:pointer;border:1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'};">${fmtDur(d)}</button>`;
    }).join('');

    els.impChips.innerHTML = IMPORTANCE_LEVELS.map(level => {
      const meta = IMPORTANCE_META[level];
      const active = draft.importance === level;
      return `<button type="button" class="chip ${active ? meta.cls : ''}" data-imp="${level}" style="cursor:pointer;border:1px solid ${active ? 'currentColor' : 'var(--border-subtle)'};">${escapeHtml(meta.label)}</button>`;
    }).join('');

    els.typeChips.innerHTML = TASK_TYPES.map(t => {
      const meta = TYPE_META[t];
      const active = draft.type === t;
      return `<button type="button" class="chip ${active ? meta.cls : ''}" data-type="${t}" style="cursor:pointer;border:1px solid ${active ? 'currentColor' : 'var(--border-subtle)'};">${escapeHtml(meta.short)}</button>`;
    }).join('');

    if (document.activeElement !== els.minutesInput) {
      els.minutesInput.value = String(draft.minutes);
    }
    els.fixedInput.checked = Boolean(draft.fixed);
    els.fixedStartInput.disabled = !draft.fixed;
    if (document.activeElement !== els.fixedStartInput) {
      els.fixedStartInput.value = draft.fixedStart || '09:00';
    }
    els.doTodayInput.checked = Boolean(draft.doToday);
  }

  function renderBulkPreview() {
    const parsed = parseBulkDump(bulkText);
    if (!bulkText.trim()) {
      els.bulkPreview.innerHTML = '<span>Supports: <code>45m</code>, <code>1.5h</code>, <code>@10:30</code>, <code>by 14:00</code>, <code>must/should/could</code>, <code>#deep #light #errand #call</code></span>';
      return;
    }
    if (!parsed.length) {
      els.bulkPreview.innerHTML = '<span style="color:var(--warn);">No tasks detected yet. Put one task per line.</span>';
      return;
    }
    const itemsHtml = parsed.slice(0, 6).map(t => {
      const typeCls = TYPE_META[t.type]?.cls || 'type-light';
      return `<span class="chip ${typeCls}">${escapeHtml(t.title)} · ${fmtDur(t.minutes)}${t.fixed ? ` @${escapeHtml(t.fixedStart)}` : ''}</span>`;
    }).join('');
    const more = parsed.length > 6 ? `<span class="muted">+${parsed.length - 6} more</span>` : '';
    els.bulkPreview.innerHTML = `<div style="margin-bottom:4px;"><strong>${parsed.length}</strong> task${parsed.length === 1 ? '' : 's'} ready:</div><div style="display:flex;flex-wrap:wrap;gap:4px;">${itemsHtml}${more}</div>`;
  }

  function renderTaskList(state) {
    const tasks = state.tasks || [];
    const doneCount = tasks.filter(t => t.done).length;
    const pendingCount = tasks.length - doneCount;

    els.taskCount.textContent = String(tasks.length);
    els.taskSummary.textContent = tasks.length
      ? `${pendingCount} pending · ${doneCount} done`
      : 'No tasks yet';

    els.taskControls.querySelectorAll('[data-filter]').forEach(btn => {
      const active = btn.dataset.filter === taskFilter;
      btn.classList.toggle('type-deep', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const filtered = tasks.filter(t => {
      if (taskFilter === 'pending') return !t.done;
      if (taskFilter === 'done') return t.done;
      return true;
    });

    if (!filtered.length) {
      els.taskList.innerHTML = `
        <div class="muted" style="padding:14px 4px;text-align:center;font-size:0.86rem;">
          ${tasks.length ? 'No tasks match this filter.' : 'Your brain dump is empty. Add a task above or paste a list.'}
        </div>
      `;
      return;
    }

    els.taskList.innerHTML = filtered.map(task => {
      const typeMeta = TYPE_META[task.type] || TYPE_META.light;
      const impMeta = IMPORTANCE_META[task.importance] || IMPORTANCE_META.should;
      const badges = [
        `<span class="chip ${typeMeta.cls}">${escapeHtml(typeMeta.short)}</span>`,
        `<span class="chip ${impMeta.cls}">${escapeHtml(impMeta.label)}</span>`,
        `<span class="chip">${fmtDur(task.minutes)}</span>`
      ];
      if (task.fixed && task.fixedStart) {
        badges.push(`<span class="chip type-fixed">Fixed ${escapeHtml(task.fixedStart)}</span>`);
      } else if (task.locked && task.lockedStart) {
        badges.push(`<span class="chip type-fixed">Locked ${escapeHtml(task.lockedStart)}</span>`);
      }
      if (task.deadline) {
        badges.push(`<span class="chip imp-must">Due ${escapeHtml(task.deadline)}</span>`);
      }
      if (task.doToday && task.importance !== 'must') {
        badges.push(`<span class="chip">Today</span>`);
      }

      return `
        <div class="task-item ${task.done ? 'is-done' : ''}" data-task-id="${escapeHtml(task.id)}">
          <div style="display:flex;align-items:flex-start;gap:9px;min-width:0;flex:1;">
            <input type="checkbox" data-task-action="toggle-done" ${task.done ? 'checked' : ''} aria-label="Mark ${escapeHtml(task.title)} done" style="width:auto;margin-top:3px;" />
            <div style="min-width:0;flex:1;">
              <div class="task-title" style="font-weight:600;word-break:break-word;">${escapeHtml(task.title)}</div>
              ${task.notes ? `<div class="muted" style="font-size:0.78rem;margin-top:2px;word-break:break-word;">${escapeHtml(task.notes)}</div>` : ''}
              <div class="task-meta">${badges.join('')}</div>
            </div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
            <button type="button" class="btn btn-ghost btn-sm" data-task-action="edit" title="Edit task">Edit</button>
            ${!task.fixed ? `<button type="button" class="btn btn-ghost btn-sm" data-task-action="toggle-lock" title="${task.locked ? 'Unlock time' : 'Lock at current time'}">${task.locked ? 'Unlock' : 'Lock'}</button>` : ''}
            ${task.importance !== 'must' ? `<button type="button" class="btn btn-ghost btn-sm" data-task-action="bump" title="Bump priority">↑</button>` : ''}
            <button type="button" class="btn btn-ghost btn-sm" data-task-action="delete" title="Delete task" aria-label="Delete ${escapeHtml(task.title)}">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderPrefs(state) {
    const prefs = state.prefs;
    const presetLabel = ENERGY_PRESETS[prefs.energyPreset]?.label || 'Custom';
    els.prefsSummary.textContent = `${prefs.dayStart}–${prefs.dayEnd} · ${presetLabel.split(' (')[0]} · Buffer ${prefs.bufferMin}m`;
    els.prefsBody.classList.toggle('is-hidden', !prefsOpen);
    els.togglePrefsBtn.setAttribute('aria-expanded', prefsOpen ? 'true' : 'false');
    els.togglePrefsBtn.textContent = prefsOpen ? 'Hide' : 'Configure';

    if (!prefsOpen) return;
    // Avoid clobbering an actively focused input inside prefsBody
    const active = document.activeElement;
    if (els.prefsBody.contains(active) && active.matches('input[type="text"], input[type="number"], input[type="time"]')) return;

    const presetOptions = Object.entries(ENERGY_PRESETS).map(([key, info]) =>
      `<option value="${escapeHtml(key)}" ${prefs.energyPreset === key ? 'selected' : ''}>${escapeHtml(info.label)}</option>`
    ).join('');

    const mealsHtml = (prefs.meals || []).map((meal, idx) => `
      <div class="field-row" data-meal-idx="${idx}" style="align-items:center;padding:8px;border:1px solid var(--border-subtle);border-radius:var(--radius-sm);background:var(--bg-subtle);">
        <label style="display:flex;align-items:center;gap:6px;font-size:0.82rem;min-width:110px;">
          <input type="checkbox" data-meal-field="enabled" ${meal.enabled ? 'checked' : ''} style="width:auto;" />
          <input type="text" data-meal-field="label" value="${escapeHtml(meal.label)}" maxlength="60" aria-label="Meal label" />
        </label>
        <input type="time" data-meal-field="start" value="${escapeHtml(meal.start)}" aria-label="Meal start time" />
        <div style="display:flex;align-items:center;gap:4px;">
          <input type="number" data-meal-field="minutes" min="10" max="120" step="5" value="${meal.minutes}" aria-label="Meal duration minutes" />
          <span class="muted" style="font-size:0.75rem;">m</span>
          <button type="button" class="btn btn-ghost btn-sm" data-meal-remove="${idx}" title="Remove meal">✕</button>
        </div>
      </div>
    `).join('');

    els.prefsBody.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="field">
          <label class="field-label" for="pref-day-title">Day title</label>
          <input id="pref-day-title" type="text" data-pref-title value="${escapeHtml(state.dayTitle || '')}" maxlength="120" />
        </div>

        <div class="field-row">
          <div class="field">
            <label class="field-label" for="pref-day-start">Day start</label>
            <input id="pref-day-start" type="time" data-pref="dayStart" value="${escapeHtml(prefs.dayStart)}" />
          </div>
          <div class="field">
            <label class="field-label" for="pref-day-end">Day end</label>
            <input id="pref-day-end" type="time" data-pref="dayEnd" value="${escapeHtml(prefs.dayEnd)}" />
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="pref-energy-preset">Energy peak window</label>
          <select id="pref-energy-preset" data-pref="energyPreset">${presetOptions}</select>
        </div>

        <div class="field-row">
          <div class="field">
            <label class="field-label" for="pref-energy-start">Peak start</label>
            <input id="pref-energy-start" type="time" data-pref="energyStart" value="${escapeHtml(prefs.energyStart)}" />
          </div>
          <div class="field">
            <label class="field-label" for="pref-energy-end">Peak end</label>
            <input id="pref-energy-end" type="time" data-pref="energyEnd" value="${escapeHtml(prefs.energyEnd)}" />
          </div>
        </div>

        <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;cursor:pointer;">
          <input type="checkbox" data-pref="protectFirstHour" ${prefs.protectFirstHour ? 'checked' : ''} style="width:auto;" />
          <span>Protect first hour (hold for high-priority/deep focus)</span>
        </label>

        <div class="field-row">
          <div class="field">
            <label class="field-label" for="pref-buffer">Buffer (min)</label>
            <input id="pref-buffer" type="number" min="0" max="60" step="5" data-pref="bufferMin" value="${prefs.bufferMin}" />
          </div>
          <div class="field">
            <label class="field-label" for="pref-break">Break (min)</label>
            <input id="pref-break" type="number" min="0" max="90" step="5" data-pref="breakMin" value="${prefs.breakMin}" />
          </div>
          <div class="field">
            <label class="field-label" for="pref-max-deep">Max deep blocks</label>
            <input id="pref-max-deep" type="number" min="1" max="6" step="1" data-pref="maxDeepBeforeBreak" value="${prefs.maxDeepBeforeBreak}" />
          </div>
        </div>

        <div class="field">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span class="field-label">Meal breaks</span>
            ${(prefs.meals || []).length < 4 ? `<button type="button" class="btn btn-ghost btn-sm" data-action="add-meal">+ Add meal</button>` : ''}
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${mealsHtml || '<span class="muted" style="font-size:0.8rem;">No meal breaks configured.</span>'}
          </div>
        </div>
      </div>
    `;
  }

  function closeTaskEditor() {
    editingTaskId = null;
    if (editorBackdrop) {
      editorBackdrop.remove();
      editorBackdrop = null;
    }
  }

  function openTaskEditor(taskOrId) {
    const taskId = typeof taskOrId === 'string' ? taskOrId : taskOrId?.id;
    const task = store.getState().tasks.find(t => t.id === taskId);
    if (!task) return;

    closeTaskEditor();
    editingTaskId = task.id;

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Edit task');

    const typeOpts = TASK_TYPES.map(t =>
      `<option value="${t}" ${task.type === t ? 'selected' : ''}>${escapeHtml(TYPE_META[t].label)}</option>`
    ).join('');
    const impOpts = IMPORTANCE_LEVELS.map(l =>
      `<option value="${l}" ${task.importance === l ? 'selected' : ''}>${escapeHtml(IMPORTANCE_META[l].label)}</option>`
    ).join('');

    backdrop.innerHTML = `
      <div class="modal-dialog card">
        <div class="modal-header">
          <h2 class="modal-title">Edit Task</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-editor-close aria-label="Close editor">✕</button>
        </div>
        <form class="modal-body" data-editor-form>
          <div class="field">
            <label class="field-label" for="edit-task-title">Task name</label>
            <input id="edit-task-title" name="title" type="text" maxlength="200" value="${escapeHtml(task.title)}" required />
          </div>
          <div class="field-row">
            <div class="field">
              <label class="field-label" for="edit-task-minutes">Duration (min)</label>
              <input id="edit-task-minutes" name="minutes" type="number" min="5" max="720" step="5" value="${task.minutes}" />
            </div>
            <div class="field">
              <label class="field-label" for="edit-task-imp">Importance</label>
              <select id="edit-task-imp" name="importance">${impOpts}</select>
            </div>
            <div class="field">
              <label class="field-label" for="edit-task-type">Type</label>
              <select id="edit-task-type" name="type">${typeOpts}</select>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label class="field-label" for="edit-task-deadline">Deadline</label>
              <input id="edit-task-deadline" name="deadline" type="time" value="${escapeHtml(task.deadline || '')}" />
            </div>
            <div class="field">
              <label class="field-label" for="edit-task-fixed-start">Fixed appointment</label>
              <div style="display:flex;align-items:center;gap:6px;">
                <input id="edit-task-fixed" name="fixed" type="checkbox" ${task.fixed ? 'checked' : ''} style="width:auto;" />
                <input id="edit-task-fixed-start" name="fixedStart" type="time" value="${escapeHtml(task.fixedStart || '09:00')}" ${task.fixed ? '' : 'disabled'} />
              </div>
            </div>
          </div>
          <div class="field-row" data-editor-lock-row style="${task.fixed ? 'display:none;' : ''}">
            <div class="field">
              <label class="field-label" for="edit-task-locked-start">Locked start time</label>
              <div style="display:flex;align-items:center;gap:6px;">
                <input id="edit-task-locked" name="locked" type="checkbox" ${task.locked ? 'checked' : ''} style="width:auto;" />
                <input id="edit-task-locked-start" name="lockedStart" type="time" value="${escapeHtml(task.lockedStart || '09:00')}" ${task.locked ? '' : 'disabled'} />
              </div>
            </div>
          </div>
          <div style="display:flex;gap:16px;flex-wrap:wrap;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.85rem;cursor:pointer;">
              <input name="doToday" type="checkbox" ${task.doToday ? 'checked' : ''} style="width:auto;" />
              <span>Do today</span>
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.85rem;cursor:pointer;">
              <input name="done" type="checkbox" ${task.done ? 'checked' : ''} style="width:auto;" />
              <span>Completed</span>
            </label>
          </div>
          <div class="field">
            <label class="field-label" for="edit-task-notes">Notes</label>
            <textarea id="edit-task-notes" name="notes" rows="2" maxlength="400">${escapeHtml(task.notes || '')}</textarea>
          </div>
          <div style="display:flex;justify-content:space-between;gap:8px;margin-top:4px;">
            <button type="button" class="btn btn-danger btn-sm" data-editor-delete>Delete</button>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-ghost btn-sm" data-editor-close>Cancel</button>
              <button type="submit" class="btn btn-primary btn-sm">Save changes</button>
            </div>
          </div>
        </form>
      </div>
    `;

    const form = backdrop.querySelector('[data-editor-form]');
    const fixedChk = form.elements.fixed;
    const fixedStartEl = form.elements.fixedStart;
    const lockedChk = form.elements.locked;
    const lockedStartEl = form.elements.lockedStart;
    const lockRow = backdrop.querySelector('[data-editor-lock-row]');

    fixedChk.addEventListener('change', () => {
      fixedStartEl.disabled = !fixedChk.checked;
      lockRow.style.display = fixedChk.checked ? 'none' : '';
    });
    lockedChk.addEventListener('change', () => {
      lockedStartEl.disabled = !lockedChk.checked;
    });

    backdrop.addEventListener('click', e => {
      if (e.target === backdrop || e.target.closest('[data-editor-close]')) {
        closeTaskEditor();
      } else if (e.target.closest('[data-editor-delete]')) {
        store.deleteTask(editingTaskId);
        closeTaskEditor();
        onScheduleChange?.();
        onNotify?.('Task deleted.');
      }
    });

    form.addEventListener('submit', e => {
      e.preventDefault();
      const title = form.elements.title.value.trim();
      if (!title) {
        onNotify?.('Task name cannot be empty.', 'warn');
        form.elements.title.focus();
        return;
      }
      const fixed = fixedChk.checked;
      const locked = !fixed && lockedChk.checked;
      store.updateTask(editingTaskId, {
        title,
        minutes: clamp(Number(form.elements.minutes.value) || 30, 5, 720),
        importance: form.elements.importance.value,
        type: form.elements.type.value,
        deadline: form.elements.deadline.value || null,
        doToday: form.elements.doToday.checked,
        fixed,
        fixedStart: fixed ? (fixedStartEl.value || '09:00') : null,
        locked,
        lockedStart: locked ? (lockedStartEl.value || '09:00') : null,
        done: form.elements.done.checked,
        notes: form.elements.notes.value.trim()
      });
      closeTaskEditor();
      onScheduleChange?.();
      onNotify?.('Task updated.', 'success');
    });

    document.body.appendChild(backdrop);
    editorBackdrop = backdrop;
    backdrop.querySelector('#edit-task-title')?.focus();
  }

  function handlePrefsMutation(mutator) {
    const current = store.getState().prefs;
    const next = mutator(current);
    if (!next) return;
    store.setPrefs(next);
    onScheduleChange?.();
  }

  function onContainerClick(e) {
    const durBtn = e.target.closest('[data-dur]');
    if (durBtn) {
      draft.minutes = Number(durBtn.dataset.dur);
      renderDraftControls();
      return;
    }

    const impBtn = e.target.closest('[data-imp]');
    if (impBtn) {
      draft.importance = impBtn.dataset.imp;
      if (draft.importance === 'must') draft.doToday = true;
      renderDraftControls();
      return;
    }

    const typeBtn = e.target.closest('[data-type]');
    if (typeBtn) {
      draft.type = typeBtn.dataset.type;
      renderDraftControls();
      return;
    }

    const filterBtn = e.target.closest('[data-filter]');
    if (filterBtn) {
      taskFilter = filterBtn.dataset.filter;
      renderTaskList(store.getState());
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'toggle-bulk') {
        bulkOpen = !bulkOpen;
        els.bulkDrawer.classList.toggle('is-hidden', !bulkOpen);
        els.toggleBulkBtn.setAttribute('aria-expanded', bulkOpen ? 'true' : 'false');
        if (bulkOpen) {
          renderBulkPreview();
          els.bulkText.focus();
        }
      } else if (action === 'bulk-clear') {
        bulkText = '';
        els.bulkText.value = '';
        renderBulkPreview();
      } else if (action === 'bulk-add') {
        const parsed = parseBulkDump(bulkText);
        if (!parsed.length) {
          onNotify?.('Paste at least one task line first.', 'warn');
          return;
        }
        if (typeof store.addTasks === 'function') {
          store.addTasks(parsed);
        } else {
          parsed.forEach(t => store.addTask(t));
        }
        bulkText = '';
        els.bulkText.value = '';
        bulkOpen = false;
        els.bulkDrawer.classList.add('is-hidden');
        els.toggleBulkBtn.setAttribute('aria-expanded', 'false');
        onScheduleChange?.();
        onNotify?.(`Added ${parsed.length} task${parsed.length === 1 ? '' : 's'} from quick dump.`, 'success');
      } else if (action === 'reset-sample') {
        store.resetToSample();
        onScheduleChange?.();
        onNotify?.('Loaded sample day.', 'success');
      } else if (action === 'clear-tasks') {
        if (!store.getState().tasks.length) return;
        store.clearAllTasks();
        onScheduleChange?.();
        onNotify?.('Cleared all tasks (use Undo to restore).');
      } else if (action === 'toggle-prefs') {
        prefsOpen = !prefsOpen;
        renderPrefs(store.getState());
      } else if (action === 'add-meal') {
        handlePrefsMutation(prefs => {
          const meals = [...(prefs.meals || [])];
          if (meals.length >= 4) return null;
          meals.push({
            id: uid('meal'),
            label: meals.length === 0 ? 'Lunch break' : 'Snack / Dinner',
            start: meals.length === 0 ? '12:45' : '18:30',
            minutes: 30,
            enabled: true
          });
          return { ...prefs, meals };
        });
      }
      return;
    }

    const removeMealBtn = e.target.closest('[data-meal-remove]');
    if (removeMealBtn) {
      const idx = Number(removeMealBtn.dataset.mealRemove);
      handlePrefsMutation(prefs => {
        const meals = (prefs.meals || []).filter((_, i) => i !== idx);
        return { ...prefs, meals };
      });
      return;
    }

    const taskActionBtn = e.target.closest('[data-task-action]');
    if (taskActionBtn) {
      const row = taskActionBtn.closest('[data-task-id]');
      const taskId = row?.dataset.taskId;
      if (!taskId) return;
      const act = taskActionBtn.dataset.taskAction;
      if (act === 'edit') {
        openTaskEditor(taskId);
      } else if (act === 'toggle-lock') {
        store.toggleTaskLock(taskId);
        onScheduleChange?.();
      } else if (act === 'bump') {
        store.bumpTaskPriority(taskId);
        onScheduleChange?.();
        onNotify?.('Priority bumped.');
      } else if (act === 'delete') {
        store.deleteTask(taskId);
        onScheduleChange?.();
        onNotify?.('Task deleted.');
      }
    }
  }

  function onContainerChange(e) {
    const target = e.target;

    if (target.matches('[data-task-action="toggle-done"]')) {
      const taskId = target.closest('[data-task-id]')?.dataset.taskId;
      if (taskId) {
        store.toggleTaskDone(taskId);
        onScheduleChange?.();
      }
      return;
    }

    if (target === els.fixedInput) {
      draft.fixed = target.checked;
      if (draft.fixed) draft.doToday = true;
      renderDraftControls();
      return;
    }

    if (target === els.doTodayInput) {
      draft.doToday = target.checked;
      return;
    }

    if (target.matches('[data-pref-title]')) {
      store.setDayTitle?.(target.value);
      return;
    }

    if (target.matches('[data-pref]')) {
      const key = target.dataset.pref;
      handlePrefsMutation(prefs => {
        if (key === 'protectFirstHour') {
          return { ...prefs, protectFirstHour: target.checked };
        }
        if (key === 'energyPreset') {
          const preset = ENERGY_PRESETS[target.value];
          if (!preset) return null;
          if (target.value === 'custom') {
            return { ...prefs, energyPreset: 'custom' };
          }
          return {
            ...prefs,
            energyPreset: target.value,
            energyStart: preset.start,
            energyEnd: preset.end
          };
        }
        if (key === 'energyStart' || key === 'energyEnd') {
          if (toMin(target.value) === null) return null;
          return { ...prefs, energyPreset: 'custom', [key]: target.value };
        }
        if (key === 'dayStart' || key === 'dayEnd') {
          if (toMin(target.value) === null) return null;
          return { ...prefs, [key]: target.value };
        }
        if (key === 'bufferMin' || key === 'breakMin' || key === 'maxDeepBeforeBreak') {
          return { ...prefs, [key]: Number(target.value) };
        }
        return null;
      });
      return;
    }

    if (target.matches('[data-meal-field]')) {
      const row = target.closest('[data-meal-idx]');
      if (!row) return;
      const idx = Number(row.dataset.mealIdx);
      const field = target.dataset.mealField;
      handlePrefsMutation(prefs => {
        const meals = (prefs.meals || []).map((m, i) => {
          if (i !== idx) return m;
          if (field === 'enabled') return { ...m, enabled: target.checked };
          if (field === 'minutes') return { ...m, minutes: clamp(Number(target.value) || 30, 10, 120) };
          if (field === 'start') return toMin(target.value) !== null ? { ...m, start: target.value } : m;
          if (field === 'label') return { ...m, label: target.value.trim() || 'Meal break' };
          return m;
        });
        return { ...prefs, meals };
      });
    }
  }

  function onContainerInput(e) {
    const target = e.target;
    if (target === els.bulkText) {
      bulkText = target.value;
      renderBulkPreview();
    } else if (target === els.titleInput) {
      draft.title = target.value;
    } else if (target === els.minutesInput) {
      const val = Number(target.value);
      if (Number.isFinite(val) && val >= 5) {
        draft.minutes = clamp(Math.round(val), 5, 720);
        els.durChips.querySelectorAll('[data-dur]').forEach(btn => {
          const active = Number(btn.dataset.dur) === draft.minutes;
          btn.classList.toggle('type-deep', active);
          btn.style.borderColor = active ? 'var(--accent)' : 'var(--border-subtle)';
        });
      }
    } else if (target === els.deadlineInput) {
      draft.deadline = target.value;
    } else if (target === els.fixedStartInput) {
      draft.fixedStart = target.value;
    } else if (target === els.notesInput) {
      draft.notes = target.value;
    }
  }

  function onFormSubmit(e) {
    e.preventDefault();
    const title = els.titleInput.value.trim();
    if (!title) {
      onNotify?.('Enter a task name first.', 'warn');
      els.titleInput.focus();
      return;
    }
    const minutes = clamp(Math.round(Number(els.minutesInput.value) || draft.minutes || 30), 5, 720);
    const fixed = els.fixedInput.checked;
    const fixedStart = fixed ? (els.fixedStartInput.value || '09:00') : null;
    const deadline = els.deadlineInput.value || null;
    const doToday = els.doTodayInput.checked || draft.importance === 'must' || fixed;
    const notes = els.notesInput.value.trim();

    const added = store.addTask({
      title,
      minutes,
      importance: draft.importance,
      type: draft.type,
      deadline,
      doToday,
      fixed,
      fixedStart,
      notes
    });

    draft = createInitialDraft();
    els.titleInput.value = '';
    els.deadlineInput.value = '';
    els.notesInput.value = '';
    renderDraftControls();
    onScheduleChange?.();
    onNotify?.(`Added "${added.title}".`, 'success');
    els.titleInput.focus();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && editorBackdrop) {
      closeTaskEditor();
    }
  }

  container.addEventListener('click', onContainerClick);
  container.addEventListener('change', onContainerChange);
  container.addEventListener('input', onContainerInput);
  els.addForm.addEventListener('submit', onFormSubmit);
  document.addEventListener('keydown', onKeyDown);

  function render() {
    if (destroyed) return;
    const state = store.getState();
    renderDraftControls();
    renderTaskList(state);
    renderPrefs(state);
  }

  render();

  return {
    render,
    openTaskEditor,
    destroy() {
      destroyed = true;
      closeTaskEditor();
      container.removeEventListener('click', onContainerClick);
      container.removeEventListener('change', onContainerChange);
      container.removeEventListener('input', onContainerInput);
      els.addForm.removeEventListener('submit', onFormSubmit);
      document.removeEventListener('keydown', onKeyDown);
      container.innerHTML = '';
    }
  };
}
