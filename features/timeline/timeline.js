import { nowMin, snapMin, clamp, formatClock, fmtDur, toMin } from '../../shared/time.js';

const HOUR_PX = 76;
const STEP_PX = HOUR_PX / 60;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function typeClass(block) {
  if (block.kind === 'fixed') return 'type-fixed';
  return `type-${['deep', 'light', 'errand', 'call'].includes(block.type) ? block.type : block.kind}`;
}

export function mountTimeline(container, { store, onReplan = () => {}, onRebalance = () => {}, onEditTask = () => {}, onNotify = () => {} } = {}) {
  if (!container || !store) return { render() {}, updateNowMarker() {}, destroy() {} };
  let state = store.getState();
  let drag = null;
  let destroyed = false;
  let liveTimer = null;

  const clockValue = () => state.simTimeMin == null ? nowMin() : state.simTimeMin;
  const taskFor = id => state.tasks.find(task => task.id === id);
  const blockColor = block => {
    const key = typeClass(block).replace('type-', '');
    return `var(--type-${key}-fg, var(--accent))`;
  };

  function render() {
    state = store.getState();
    const schedule = state.schedule;
    const blocks = [...(schedule?.blocks || [])].sort((a, b) => a.startMin - b.startMin);
    const dayStart = toMin(state.prefs.dayStart) ?? 480;
    const dayEnd = Math.max(dayStart + 60, toMin(state.prefs.dayEnd) ?? 1080);
    const rangeStart = Math.min(dayStart, blocks[0]?.startMin ?? dayStart);
    const rangeEnd = Math.max(dayEnd, blocks.at(-1)?.endMin ?? dayEnd);
    const height = Math.max(HOUR_PX, (rangeEnd - rangeStart) * STEP_PX);
    const hours = [];
    for (let t = Math.ceil(rangeStart / 60) * 60; t <= rangeEnd; t += 60) {
      const top = (t - rangeStart) * STEP_PX;
      hours.push(`<div class="timeline-hour" style="position:absolute;top:${top}px;left:0;right:0;height:${HOUR_PX}px"><span class="timeline-hour-label">${escapeHtml(formatClock(t))}</span></div>`);
    }
    const now = clockValue();
    const current = blocks.find(b => now >= b.startMin && now < b.endMin);
    const blockHtml = blocks.map(block => {
      const top = (block.startMin - rangeStart) * STEP_PX;
      const blockHeight = Math.max(43, (block.endMin - block.startMin) * STEP_PX);
      const task = block.taskId ? taskFor(block.taskId) : null;
      const canEdit = Boolean(task && !task.fixed && !block.done);
      const key = typeClass(block).replace('type-', '');
      const actions = task ? `<div class="block-actions"><button class="btn btn-sm" type="button" data-action="nudge" data-id="${escapeHtml(task.id)}" data-delta="-15" aria-label="Move 15 minutes earlier">−15</button><button class="btn btn-sm" type="button" data-action="nudge" data-id="${escapeHtml(task.id)}" data-delta="15" aria-label="Move 15 minutes later">+15</button><label class="chip" title="Mark task done"><input type="checkbox" data-action="done" data-id="${escapeHtml(task.id)}" ${task.done ? 'checked' : ''}> Done</label>${!task.fixed ? `<button class="btn btn-sm" type="button" data-action="lock" data-id="${escapeHtml(task.id)}" aria-pressed="${task.locked ? 'true' : 'false'}">${task.locked ? '🔒 Locked' : 'Lock'}</button><button class="btn btn-sm" type="button" data-action="priority" data-id="${escapeHtml(task.id)}">↑ Priority</button>` : ''}<button class="btn btn-sm" type="button" data-action="edit" data-id="${escapeHtml(task.id)}">Edit</button></div>` : '';
      return `<article class="timeline-block ${key === 'fixed' ? 'type-fixed' : `type-${key}`} ${block.done ? 'is-done' : ''} ${block.locked ? 'is-locked' : ''} ${current?.id === block.id ? 'is-current' : ''}" data-block="${escapeHtml(block.id)}" data-task="${escapeHtml(block.taskId || '')}" style="top:${top}px;height:${blockHeight}px;--block-fg:${blockColor(block)};--block-bg:var(--type-${key}-bg,var(--bg-surface));--block-bd:var(--type-${key}-bd,var(--border-subtle))" ${canEdit ? 'data-draggable="true"' : ''}>
        <div class="block-header"><span class="block-title">${escapeHtml(block.title)}</span><span class="block-time">${escapeHtml(formatClock(block.startMin))}–${escapeHtml(formatClock(block.endMin))}</span></div>
        <div class="block-reason">${escapeHtml(block.reason || `${fmtDur(block.endMin - block.startMin)} ${block.kind}`)}${block.shortenedFrom ? ` · shortened from ${fmtDur(block.shortenedFrom)}` : ''}</div>${actions}${canEdit ? '<button class="resize-handle" type="button" data-resize="true" aria-label="Drag to resize this block" title="Drag to resize"></button>' : ''}
      </article>`;
    }).join('');
    const unscheduled = schedule?.unscheduled || [];
    const shortened = schedule?.shortened || [];
    const reality = unscheduled.length || shortened.length ? `<section class="honest-summary" aria-live="polite"><strong>Reality check</strong><p>${unscheduled.length ? `${unscheduled.length} ${unscheduled.length === 1 ? 'item needs' : 'items need'} a place` : 'Everything has a place'}${shortened.length ? ` · ${shortened.length} shortened` : ''}. The plan shows what fits and what still needs a decision.</p>${unscheduled.length ? `<ul class="unscheduled-list">${unscheduled.map(item => `<li><strong>${escapeHtml(item.title)}</strong> · ${fmtDur(item.minutes)} needed — ${escapeHtml(item.reason)} <span class="block-actions"><button class="btn btn-sm" data-action="priority" data-id="${escapeHtml(item.taskId)}">↑ Make must</button><button class="btn btn-sm" data-action="shorten" data-id="${escapeHtml(item.taskId)}">Try ${Math.max(5, snapMin(item.minutes * 0.6, 5))}m</button></span></li>`).join('')}</ul>` : ''}${shortened.length ? `<ul class="unscheduled-list">${shortened.map(item => `<li><strong>${escapeHtml(item.title)}</strong> · ${fmtDur(item.originalMinutes)} requested, ${fmtDur(item.scheduledMinutes)} planned <button class="btn btn-sm" data-action="extend" data-id="${escapeHtml(item.taskId)}">Extend day +1h</button></li>`).join('')}</ul>` : ''}<button class="btn btn-primary btn-sm" data-action="extend-day">Extend day by 1 hour</button></section>` : '';
    const stats = schedule?.stats;
    const sim = state.simTimeMin != null;
    container.innerHTML = `<section class="timeline-toolbar card"><div><strong>Run today</strong><div class="muted">${current ? `Now: ${escapeHtml(current.title)} · ${escapeHtml(formatClock(now))}` : `Current time · ${escapeHtml(formatClock(now))}`}</div></div><div class="block-actions"><button class="btn btn-sm" data-action="clock">${sim ? 'Switch to live clock' : 'Simulate clock'}</button>${sim ? `<button class="btn btn-sm" data-action="sim-step" data-delta="-15">−15m</button><button class="btn btn-sm" data-action="sim-step" data-delta="15">+15m</button>` : ''}<button class="btn btn-primary" data-action="replan">Re-plan rest of day</button><button class="btn" data-action="rebalance">Running late? Rebalance</button></div>${stats ? `<div class="stats-bar"><span class="stat-pill"><strong>${stats.doneCount ?? 0}</strong> done</span><span class="stat-pill"><strong>${stats.scheduledTaskMin ?? 0}m</strong> planned</span><span class="stat-pill"><strong>${stats.freeMin ?? 0}m</strong> open</span>${stats.overflowMin > 0 ? `<span class="stat-pill"><strong>${stats.overflowMin}m</strong> overflow</span>` : ''}</div>` : ''}</section>${reality}${schedule?.conflicts?.length ? `<div class="conflict-banner">${schedule.conflicts.map(c => escapeHtml(c.message)).join(' · ')}</div>` : ''}<div class="timeline-surface"><div class="timeline-grid" style="height:${height}px;min-height:${height}px">${hours.join('')}${blockHtml}<div class="now-marker" data-now-marker style="top:${(now - rangeStart) * STEP_PX}px"><span class="sr-only">Now ${escapeHtml(formatClock(now))}</span></div></div></div>`;
    container.dataset.rangeStart = String(rangeStart);
    container.dataset.rangeEnd = String(rangeEnd);
  }

  function updateNowMarker() {
    if (destroyed) return;
    const now = clockValue();
    const start = Number(container.dataset.rangeStart);
    const marker = container.querySelector('[data-now-marker]');
    if (marker && Number.isFinite(start)) marker.style.top = `${(now - start) * STEP_PX}px`;
    const current = (state.schedule?.blocks || []).find(b => now >= b.startMin && now < b.endMin);
    container.querySelectorAll('.timeline-block').forEach(el => el.classList.toggle('is-current', Boolean(current && el.dataset.block === current.id)));
    const label = container.querySelector('.timeline-toolbar .muted');
    if (label) label.textContent = current ? `Now: ${current.title} · ${formatClock(now)}` : `Current time · ${formatClock(now)}`;
  }

  function overlaps(taskId, start, end) {
    return (state.schedule?.blocks || []).some(b => b.taskId !== taskId && start < b.endMin && b.startMin < end);
  }

  function beginDrag(event, element, resizing) {
    const task = taskFor(element.dataset.task);
    const block = state.schedule?.blocks?.find(b => b.taskId === task?.id);
    if (!task || !block || task.fixed || task.done || task.locked) {
      if (task?.locked) onNotify('Unlock this block before moving or resizing it.');
      return;
    }
    event.preventDefault();
    drag = { id: task.id, block, resizing, y: event.clientY, start: block.startMin, minutes: block.endMin - block.startMin };
    element.classList.add('is-dragging');
    element.setPointerCapture?.(event.pointerId);
  }

  function finishDrag(event) {
    if (!drag) return;
    const moved = drag;
    drag = null;
    const delta = snapMin((event.clientY - moved.y) / STEP_PX, 5);
    let startMin = moved.start;
    let minutes = moved.minutes;
    if (moved.resizing) minutes = clamp(snapMin(moved.minutes + delta, 5), 5, 720);
    else startMin = clamp(snapMin(moved.start + delta, 5), toMin(state.prefs.dayStart) ?? 0, (toMin(state.prefs.dayEnd) ?? 1440) - minutes);
    const endMin = startMin + minutes;
    if (overlaps(moved.id, startMin, endMin)) onNotify('That change overlaps another block. The plan was left as it was.');
    else if (startMin !== moved.start || minutes !== moved.minutes) {
      store.moveOrResizeTask(moved.id, moved.resizing ? { minutes } : { startMin, minutes });
      onReplan();
      onNotify(moved.resizing ? 'Block duration updated.' : `Moved and locked at ${formatClock(startMin)}.`);
    }
    render();
  }

  container.addEventListener('pointerdown', event => {
    const element = event.target.closest('.timeline-block[data-draggable]');
    if (!element || (event.target.closest('button,input,label') && !event.target.closest('[data-resize]'))) return;
    beginDrag(event, element, Boolean(event.target.closest('[data-resize]')));
  });
  container.addEventListener('pointermove', event => {
    if (!drag) return;
    const el = container.querySelector(`[data-task="${CSS.escape(drag.id)}"]`);
    if (!el) return;
    const delta = snapMin((event.clientY - drag.y) / STEP_PX, 5);
    const start = drag.resizing ? drag.start : clamp(drag.start + delta, toMin(state.prefs.dayStart) ?? 0, (toMin(state.prefs.dayEnd) ?? 1440) - drag.minutes);
    const duration = drag.resizing ? clamp(drag.minutes + delta, 5, 720) : drag.minutes;
    el.style.top = `${((start - Number(container.dataset.rangeStart)) * STEP_PX)}px`;
    el.style.height = `${Math.max(43, duration * STEP_PX)}px`;
  });
  container.addEventListener('pointerup', finishDrag);
  container.addEventListener('pointercancel', () => { if (drag) { drag = null; render(); } });
  container.addEventListener('click', event => {
    const control = event.target.closest('[data-action]');
    if (!control) return;
    const { action, id } = control.dataset;
    const task = taskFor(id);
    if (action === 'replan') onReplan();
    else if (action === 'rebalance') onRebalance();
    else if (action === 'clock') store.setSimTime(state.simTimeMin == null ? nowMin() : null);
    else if (action === 'sim-step') store.setSimTime(clamp((state.simTimeMin ?? nowMin()) + Number(control.dataset.delta), 0, 1435));
    else if (action === 'nudge' && task) {
      const block = state.schedule?.blocks?.find(b => b.taskId === id);
      const startMin = clamp((block?.startMin ?? toMin(task.lockedStart) ?? toMin(state.prefs.dayStart)) + Number(control.dataset.delta), toMin(state.prefs.dayStart) ?? 0, (toMin(state.prefs.dayEnd) ?? 1440) - task.minutes);
      if (overlaps(id, startMin, startMin + task.minutes)) onNotify('There is no room to nudge this block there.');
      else { store.moveOrResizeTask(id, { startMin }); onReplan(); }
    } else if (action === 'lock' && task) store.toggleTaskLock(id);
    else if (action === 'priority' && task) store.bumpTaskPriority(id);
    else if (action === 'done' && task) store.toggleTaskDone(id);
    else if (action === 'edit' && task) onEditTask(task);
    else if (action === 'shorten' && task) {
      const block = state.schedule?.blocks?.find(b => b.taskId === id);
      const minutes = Math.max(5, snapMin(task.minutes * 0.6, 5));
      store.updateTask(id, { minutes, doToday: true });
      if (block && !block.locked) store.moveOrResizeTask(id, { startMin: block.startMin, minutes });
      onReplan();
      onNotify(`Shortened “${task.title}” to ${minutes} minutes.`);
    } else if (action === 'extend' || action === 'extend-day') {
      const end = toMin(state.prefs.dayEnd) ?? 1080;
      store.setPrefs({ dayEnd: formatClock(Math.min(1439, end + 60)) });
      onNotify('Day window extended by one hour. Re-plan to use the added time.');
    }
  });
  container.addEventListener('change', event => {
    const control = event.target.closest('[data-action="done"]');
    if (control) store.toggleTaskDone(control.dataset.id);
  });
  const unsubscribe = store.subscribe(next => { state = next; render(); });
  liveTimer = setInterval(updateNowMarker, 15000);
  render();
  return {
    render,
    updateNowMarker,
    destroy() {
      destroyed = true;
      unsubscribe();
      clearInterval(liveTimer);
      container.replaceChildren();
    }
  };
}
