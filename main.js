import { createStore } from './shared/store.js';
import { buildSchedule, rebalanceFromTime } from './features/scheduler/engine.js';
import { nowMin, todayKey, formatDateLabel } from './shared/time.js';
import { mountTimeline } from './features/timeline/timeline.js';
import { mountIntake } from './features/intake/intake.js';
import { mountHistory } from './features/history/history.js';
import { renderPrintSheet, printPlan, downloadPrintableHtml, buildPlainTextPlan } from './features/export/print.js';
import { createShareController } from './features/share/share.js';

const store = createStore();
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const elements = {};
let timeline;
let intake;
let history;
let sharing;
let unsubscribe;
let toastTimer;
let activeTab = 'timeline';
let nowTicker;

function notify(message, tone = 'info') {
  const region = elements.toastRegion;
  if (!region) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${tone}`;
  toast.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  toast.textContent = message;
  region.replaceChildren(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 3200);
}

function getNow(state = store.getState()) {
  return Number.isFinite(state.simTimeMin) ? state.simTimeMin : nowMin();
}

function updateHeader(state) {
  if (elements.headerDate) {
    const key = state.dateKey || todayKey();
    elements.headerDate.textContent = formatDateLabel(key);
  }
  if (elements.undo) elements.undo.disabled = !state.undoStack?.length;
  if (elements.shareBadge) {
    const status = sharing?.getStatus?.();
    elements.shareBadge.textContent = status?.pairedCount ? `${status.pairedCount} paired` : '0';
    elements.shareBadge.setAttribute('aria-label', status?.pairedCount ? `${status.pairedCount} paired devices` : 'No paired devices');
    elements.shareBadge.classList.toggle('is-hidden', !status?.pairedCount);
    elements.shareBadge.classList.toggle('is-active', Boolean(status?.pairedCount));
  }
}

function render(state = store.getState()) {
  updateHeader(state);
  intake?.render?.();
  history?.render?.();
  timeline?.updateNowMarker?.(getNow(state));
}

function persistAndPlan({ fromNow = false, rebalance = false } = {}) {
  const state = store.getState();
  const currentMin = getNow(state);
  const result = rebalance
    ? rebalanceFromTime(state.tasks, state.prefs, currentMin, state.schedule?.blocks || [])
    : buildSchedule(state.tasks, state.prefs, fromNow
      ? { fromMin: currentMin, replanFromNow: true, prevBlocks: state.schedule?.blocks || [] }
      : { prevBlocks: state.schedule?.blocks || [] });
  store.setSchedule(result);
  return result;
}

function onScheduleChange() {
  persistAndPlan();
}

function openModal(modal) {
  if (!modal) return;
  modal.classList.remove('is-hidden');
  modal.setAttribute('aria-hidden', 'false');
  const focusable = $('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', modal);
  focusable?.focus?.();
}

function closeModal(modal) {
  if (!modal) return;
  modal.classList.add('is-hidden');
  modal.setAttribute('aria-hidden', 'true');
}

function showExport() {
  if (!elements.exportBody || !elements.exportModal) return;
  const state = store.getState();
  renderPrintSheet(elements.printSheet, state);
  renderPrintSheet(elements.exportBody, state);
  openModal(elements.exportModal);
}

function setActiveTab(tab) {
  activeTab = tab;
  const narrow = window.matchMedia?.('(max-width: 959px)').matches;
  $('#left-col').classList.toggle('is-hidden', narrow && tab === 'timeline');
  const paneMap = { intake: elements.intakePane, history: elements.historyPane, timeline: elements.timelinePane };
  for (const [name, pane] of Object.entries(paneMap)) {
    const visible = narrow ? name === tab : name === 'timeline' || name === (tab === 'history' ? 'history' : 'intake');
    pane?.classList.toggle('is-hidden', !visible);
    pane?.classList.toggle('is-active', visible);
  }
  $$('#mobile-nav [data-tab]').forEach(button => {
    const active = button.dataset.tab === tab;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
  });
  $$('#left-tabs [data-left-tab]').forEach(button => {
    const active = button.dataset.leftTab === tab || (tab === 'timeline' && button.dataset.leftTab === 'intake');
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  });
  if (tab === 'share') sharing?.openModal?.();
}

function replan({ fromNow = false } = {}) {
  const result = persistAndPlan({ fromNow });
  notify(result.unscheduled?.length
    ? `Plan updated. ${result.unscheduled.length} ${result.unscheduled.length === 1 ? 'item' : 'items'} still need time.`
    : 'Plan updated around your current priorities.');
}

function rebalance() {
  const result = persistAndPlan({ rebalance: true });
  notify(result.unscheduled?.length
    ? `Day rebalanced. ${result.unscheduled.length} item(s) do not fit in the remaining time.`
    : 'The remaining day has been rebalanced.');
}

function bindActions() {
  elements.undo?.addEventListener('click', () => {
    if (store.getState().undoStack?.length) store.undo();
  });
  elements.replan?.addEventListener('click', () => replan({ fromNow: true }));
  elements.exportButton?.addEventListener('click', showExport);
  elements.shareButton?.addEventListener('click', () => sharing?.openModal?.());

  elements.mobileNav?.addEventListener('click', event => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;
    if (button.dataset.tab === 'share') sharing?.openModal?.();
    else setActiveTab(button.dataset.tab);
  });

  elements.leftTabs?.addEventListener('click', event => {
    const button = event.target.closest('[data-left-tab]');
    if (button) setActiveTab(button.dataset.leftTab);
  });
  elements.leftTabs?.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = $$('#left-tabs [role="tab"]');
    const current = tabs.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    event.preventDefault();
    tabs[next]?.focus();
    setActiveTab(tabs[next]?.dataset.leftTab);
  });

  document.addEventListener('click', event => {
    const close = event.target.closest('[data-close-modal]');
    if (close) closeModal(close.closest('#modal-share, #modal-export'));
    if (event.target === elements.shareModal) sharing?.closeModal?.();
    if (event.target === elements.exportModal) closeModal(elements.exportModal);

    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    switch (action) {
      case 'undo': store.undo(); break;
      case 'export-print': printPlan(store.getState()); break;
      case 'export-download': downloadPrintableHtml(store.getState()); break;
      case 'export-copy': {
        const text = buildPlainTextPlan(store.getState());
        if (!navigator.clipboard) return notify('Clipboard access is unavailable.', 'error');
        navigator.clipboard.writeText(text).then(() => notify('Plan copied to clipboard.')).catch(() => notify('Clipboard access is unavailable.', 'error'));
        break;
      }
      case 'share-close': sharing?.closeModal?.(); break;
      case 'modal-close': closeModal(event.target.closest('#modal-share, #modal-export')); break;
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (!elements.shareModal?.classList.contains('is-hidden')) sharing?.closeModal?.();
    if (!elements.exportModal?.classList.contains('is-hidden')) closeModal(elements.exportModal);
  });

  elements.shareModal?.addEventListener('click', event => {
    if (event.target === elements.shareModal) sharing?.closeModal?.();
  });
  elements.exportModal?.addEventListener('click', event => {
    if (event.target === elements.exportModal) closeModal(elements.exportModal);
  });
}

function cacheElements() {
  elements.headerDate = $('#header-date');
  elements.undo = $('#btn-undo');
  elements.replan = $('#btn-replan-top');
  elements.exportButton = $('#btn-export-top');
  elements.shareButton = $('#btn-share-top');
  elements.shareBadge = $('#share-badge');
  elements.intakePane = $('#pane-intake');
  elements.leftTabs = $('#left-tabs');
  elements.historyPane = $('#pane-history');
  elements.timelinePane = $('#pane-timeline');
  elements.mobileNav = $('#mobile-nav');
  elements.shareModal = $('#modal-share');
  elements.shareBody = $('#modal-share-body');
  elements.exportModal = $('#modal-export');
  elements.exportBody = $('#modal-export-body');
  elements.toastRegion = $('#toast-region');
  elements.printSheet = $('#print-sheet');
}

function initialize() {
  cacheElements();
  if (!$('#app')) return;

  let state = store.getState();
  if (!state.tasks?.length && !state.schedule) {
    store.resetToSample?.();
    state = store.getState();
  }
  if (!state.schedule && state.tasks?.length) persistAndPlan();

  timeline = elements.timelinePane && mountTimeline(elements.timelinePane, {
    store,
    onReplan: () => replan({ fromNow: true }),
    onRebalance: rebalance,
    onScheduleChange,
    onEditTask: task => intake?.openTaskEditor?.(task),
    onNotify: notify
  });
  intake = elements.intakePane && mountIntake(elements.intakePane, { store, onScheduleChange, onNotify: notify });
  history = elements.historyPane && mountHistory(elements.historyPane, {
    store,
    onApplyAndPlan: () => {
      if (!store.getState().schedule) persistAndPlan();
      setActiveTab('timeline');
    },
    onNotify: notify
  });
  sharing = createShareController({
    store,
    onNotify: notify,
    onPlanReceived: () => render()
  });
  bindActions();

  unsubscribe = store.subscribe(nextState => render(nextState));
  sharing.handleUrlHash?.();
  setActiveTab('timeline');
  render();
  window.addEventListener('hashchange', () => sharing?.handleUrlHash?.());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) timeline?.updateNowMarker?.(getNow());
  });
  nowTicker = window.setInterval(() => {
    if (!document.hidden) timeline?.updateNowMarker?.(getNow());
  }, 30_000);
  window.addEventListener('resize', () => setActiveTab(activeTab));
  window.addEventListener('beforeunload', () => {
    window.clearInterval(nowTicker);
    unsubscribe?.();
    timeline?.destroy?.();
    intake?.destroy?.();
    history?.destroy?.();
    sharing?.destroy?.();
  }, { once: true });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
else initialize();

