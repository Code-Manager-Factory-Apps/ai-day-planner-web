import { formatDateLabel, fmtDur } from '../../shared/time.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSavedTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function mountHistory(container, { store, onApplyAndPlan, onNotify } = {}) {
  if (!container) {
    return { render() {}, destroy() {} };
  }

  let destroyed = false;

  container.innerHTML = `
    <div class="intake-stack">
      <section class="card" aria-label="Save current day">
        <div class="card-header">
          <strong>Save Current Day</strong>
        </div>
        <div class="card-body">
          <form data-role="save-history-form" style="display:flex;flex-direction:column;gap:8px;">
            <div class="field">
              <label class="field-label" for="history-snapshot-title">Snapshot label</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input id="history-snapshot-title" name="title" type="text" maxlength="120" placeholder="e.g. Tuesday Deep Work" style="flex:1;min-width:160px;" />
                <button type="submit" class="btn btn-primary btn-sm">Save to history</button>
              </div>
            </div>
          </form>
        </div>
      </section>

      <section class="card" aria-label="Saved days history">
        <div class="card-header">
          <div>
            <strong>Saved Days</strong>
            <span class="badge" data-role="history-count">0</span>
          </div>
        </div>
        <div class="card-body">
          <div class="task-list" data-role="history-list"></div>
        </div>
      </section>

      <section class="card" aria-label="Day templates">
        <div class="card-header">
          <div>
            <strong>Day Templates</strong>
            <span class="badge" data-role="template-count">0</span>
          </div>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
          <form data-role="save-template-form" style="display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--border-subtle);border-radius:var(--radius-md);background:var(--bg-subtle);">
            <span class="field-label">Save current day as a reusable template</span>
            <div class="field-row">
              <input name="name" type="text" maxlength="80" placeholder="Template name (e.g. Focus Friday)" aria-label="Template name" />
              <input name="description" type="text" maxlength="180" placeholder="Short description (optional)" aria-label="Template description" />
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-ghost btn-sm">+ Save as template</button>
            </div>
          </form>

          <div class="task-list" data-role="template-list"></div>
        </div>
      </section>
    </div>
  `;

  const els = {
    saveHistoryForm: container.querySelector('[data-role="save-history-form"]'),
    historyTitleInput: container.querySelector('#history-snapshot-title'),
    historyCount: container.querySelector('[data-role="history-count"]'),
    historyList: container.querySelector('[data-role="history-list"]'),
    saveTemplateForm: container.querySelector('[data-role="save-template-form"]'),
    templateCount: container.querySelector('[data-role="template-count"]'),
    templateList: container.querySelector('[data-role="template-list"]')
  };

  function renderHistoryList(state) {
    const history = state.history || [];
    els.historyCount.textContent = String(history.length);

    if (document.activeElement !== els.historyTitleInput && !els.historyTitleInput.value) {
      els.historyTitleInput.placeholder = state.dayTitle || 'e.g. Tuesday Deep Work';
    }

    if (!history.length) {
      els.historyList.innerHTML = `
        <div class="muted" style="padding:10px 4px;text-align:center;font-size:0.85rem;">
          No saved days yet. Save a snapshot above to reopen any day intact later.
        </div>
      `;
      return;
    }

    els.historyList.innerHTML = history.map(entry => {
      const tasks = entry.tasks || [];
      const totalMin = tasks.reduce((sum, t) => sum + (Number(t.minutes) || 0), 0);
      const doneCount = tasks.filter(t => t.done).length;
      const savedTime = formatSavedTimestamp(entry.savedAt);
      const windowLabel = entry.prefs ? `${entry.prefs.dayStart}–${entry.prefs.dayEnd}` : '';

      return `
        <div class="task-item" data-history-id="${escapeHtml(entry.id)}">
          <div style="min-width:0;flex:1;">
            <div class="task-title" style="font-weight:600;word-break:break-word;">${escapeHtml(entry.dayTitle || 'Saved Day')}</div>
            <div class="muted" style="font-size:0.78rem;margin-top:2px;">
              ${escapeHtml(formatDateLabel(entry.dateKey))}${savedTime ? ` · Saved ${escapeHtml(savedTime)}` : ''}
            </div>
            <div class="task-meta">
              <span class="chip">${tasks.length} task${tasks.length === 1 ? '' : 's'}</span>
              <span class="chip">${fmtDur(totalMin)}</span>
              ${doneCount ? `<span class="chip type-light">${doneCount} done</span>` : ''}
              ${windowLabel ? `<span class="chip">${escapeHtml(windowLabel)}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
            <button type="button" class="btn btn-primary btn-sm" data-history-action="load">Reopen</button>
            <button type="button" class="btn btn-ghost btn-sm" data-history-action="delete" title="Delete saved day" aria-label="Delete ${escapeHtml(entry.dayTitle || 'saved day')}">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderTemplateList() {
    const templates = typeof store.getAllTemplates === 'function'
      ? store.getAllTemplates()
      : (store.getState().templates || []);

    els.templateCount.textContent = String(templates.length);

    if (!templates.length) {
      els.templateList.innerHTML = `
        <div class="muted" style="padding:10px 4px;text-align:center;font-size:0.85rem;">
          No templates available yet.
        </div>
      `;
      return;
    }

    els.templateList.innerHTML = templates.map(tpl => {
      const tasks = tpl.tasks || [];
      const windowLabel = tpl.prefs ? `${tpl.prefs.dayStart}–${tpl.prefs.dayEnd}` : '';
      const previewTitles = tasks.slice(0, 3).map(t => t.title).filter(Boolean).join(' · ');
      const extraCount = tasks.length > 3 ? ` (+${tasks.length - 3} more)` : '';

      return `
        <div class="task-item" data-template-id="${escapeHtml(tpl.id)}">
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong class="task-title">${escapeHtml(tpl.name)}</strong>
              <span class="badge ${tpl.builtin ? '' : 'type-deep'}">${tpl.builtin ? 'Built-in' : 'Custom'}</span>
            </div>
            ${tpl.description ? `<div class="muted" style="font-size:0.8rem;margin-top:2px;">${escapeHtml(tpl.description)}</div>` : ''}
            ${previewTitles ? `<div class="muted" style="font-size:0.75rem;margin-top:4px;word-break:break-word;">${escapeHtml(previewTitles + extraCount)}</div>` : ''}
            <div class="task-meta">
              <span class="chip">${tasks.length} task${tasks.length === 1 ? '' : 's'}</span>
              ${windowLabel ? `<span class="chip">${escapeHtml(windowLabel)}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
            <button type="button" class="btn btn-primary btn-sm" data-template-action="apply">Apply</button>
            ${!tpl.builtin ? `<button type="button" class="btn btn-ghost btn-sm" data-template-action="delete" title="Delete custom template" aria-label="Delete ${escapeHtml(tpl.name)}">✕</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function onSaveHistorySubmit(e) {
    e.preventDefault();
    const customTitle = els.historyTitleInput.value.trim();
    const entry = store.saveCurrentDayToHistory(customTitle || store.getState().dayTitle);
    els.historyTitleInput.value = '';
    onNotify?.(`Saved "${entry.dayTitle}" to history.`, 'success');
  }

  function onSaveTemplateSubmit(e) {
    e.preventDefault();
    const state = store.getState();
    if (!state.tasks.length) {
      onNotify?.('Add at least one task before saving a template.', 'warn');
      return;
    }
    const name = els.saveTemplateForm.elements.name.value.trim();
    const desc = els.saveTemplateForm.elements.description.value.trim();
    if (!name) {
      onNotify?.('Enter a template name first.', 'warn');
      els.saveTemplateForm.elements.name.focus();
      return;
    }
    const tpl = store.saveCurrentAsTemplate(name, desc);
    els.saveTemplateForm.reset();
    onNotify?.(`Saved template "${tpl.name}".`, 'success');
  }

  function onContainerClick(e) {
    const histBtn = e.target.closest('[data-history-action]');
    if (histBtn) {
      const id = histBtn.closest('[data-history-id]')?.dataset.historyId;
      if (!id) return;
      const action = histBtn.dataset.historyAction;
      if (action === 'load') {
        const ok = store.loadHistoryDay(id);
        if (ok) {
          onApplyAndPlan?.();
          onNotify?.('Saved day reopened intact.', 'success');
        }
      } else if (action === 'delete') {
        store.deleteHistoryDay(id);
        onNotify?.('Saved day deleted.');
      }
      return;
    }

    const tplBtn = e.target.closest('[data-template-action]');
    if (tplBtn) {
      const id = tplBtn.closest('[data-template-id]')?.dataset.templateId;
      if (!id) return;
      const action = tplBtn.dataset.templateAction;
      if (action === 'apply') {
        const ok = store.applyTemplate(id);
        if (ok) {
          onApplyAndPlan?.();
          onNotify?.('Template applied and scheduled.', 'success');
        }
      } else if (action === 'delete') {
        store.deleteTemplate(id);
        onNotify?.('Custom template deleted.');
      }
    }
  }

  els.saveHistoryForm.addEventListener('submit', onSaveHistorySubmit);
  els.saveTemplateForm.addEventListener('submit', onSaveTemplateSubmit);
  container.addEventListener('click', onContainerClick);

  function render() {
    if (destroyed) return;
    const state = store.getState();
    renderHistoryList(state);
    renderTemplateList();
  }

  render();

  return {
    render,
    destroy() {
      destroyed = true;
      els.saveHistoryForm.removeEventListener('submit', onSaveHistorySubmit);
      els.saveTemplateForm.removeEventListener('submit', onSaveTemplateSubmit);
      container.removeEventListener('click', onContainerClick);
      container.innerHTML = '';
    }
  };
}
