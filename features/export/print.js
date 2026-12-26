import { formatClock, fmtDur, formatDateLabel, todayKey } from '../../shared/time.js';
import { TYPE_META, IMPORTANCE_META } from '../../shared/types.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildSheetMarkup(state) {
  const dateKey = state?.dateKey || todayKey();
  const dateLabel = formatDateLabel(dateKey);
  const title = state?.dayTitle || 'DayCraft Plan';
  const prefs = state?.prefs || {};
  const schedule = state?.schedule || { blocks: [], unscheduled: [], shortened: [], conflicts: [], stats: {} };
  const blocks = Array.isArray(schedule.blocks) ? schedule.blocks : [];
  const unscheduled = Array.isArray(schedule.unscheduled) ? schedule.unscheduled : [];
  const shortened = Array.isArray(schedule.shortened) ? schedule.shortened : [];
  const conflicts = Array.isArray(schedule.conflicts) ? schedule.conflicts : [];
  const stats = schedule.stats || {};

  const rowsHtml = blocks.length
    ? blocks.map(b => {
        const range = `${formatClock(b.startMin)} – ${formatClock(b.endMin)}`;
        const dur = fmtDur(b.minutes);
        const typeLabel = TYPE_META[b.type]?.short || b.kind;
        const badges = [];
        if (b.fixed) badges.push('Fixed');
        if (b.locked) badges.push('Locked');
        if (b.done) badges.push('Done');
        if (b.shortenedFrom) badges.push(`Shortened from ${fmtDur(b.shortenedFrom)}`);
        if (b.deadline) badges.push(`Due ${b.deadline}`);
        const impLabel = b.importance ? IMPORTANCE_META[b.importance]?.label : '';
        if (impLabel) badges.push(impLabel);

        return `
          <tr class="${b.done ? 'print-row-done' : ''}">
            <td class="print-col-time"><strong>${escapeHtml(range)}</strong><div class="print-sub">${escapeHtml(dur)}</div></td>
            <td class="print-col-task">
              <div class="print-task-title">${b.done ? '☑ ' : '☐ '}${escapeHtml(b.title)}</div>
              <div class="print-sub">${escapeHtml([typeLabel, ...badges].join(' · '))}</div>
            </td>
            <td class="print-col-reason">${escapeHtml(b.reason || '')}</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="3">No scheduled blocks yet.</td></tr>`;

  const shortenedHtml = shortened.length
    ? `
      <div class="print-section">
        <h3>Shortened to Fit</h3>
        <ul>
          ${shortened.map(s => `<li><strong>${escapeHtml(s.title)}</strong> (${escapeHtml(fmtDur(s.originalMinutes))} → ${escapeHtml(fmtDur(s.scheduledMinutes))}): ${escapeHtml(s.reason)}</li>`).join('')}
        </ul>
      </div>
    `
    : '';

  const unscheduledHtml = unscheduled.length
    ? `
      <div class="print-section">
        <h3>Left Unscheduled (Did Not Fit)</h3>
        <ul>
          ${unscheduled.map(u => `<li><strong>${escapeHtml(u.title)}</strong> (${escapeHtml(fmtDur(u.minutes))}${u.deadline ? `, due ${escapeHtml(u.deadline)}` : ''}): ${escapeHtml(u.reason)}</li>`).join('')}
        </ul>
      </div>
    `
    : '';

  const conflictsHtml = conflicts.length
    ? `
      <div class="print-section">
        <h3>Scheduling Conflicts</h3>
        <ul>
          ${conflicts.map(c => `<li>${escapeHtml(c.message)}</li>`).join('')}
        </ul>
      </div>
    `
    : '';

  return `
    <div class="print-doc">
      <div class="print-header">
        <div>
          <h2 class="print-title">${escapeHtml(title)}</h2>
          <div class="print-meta">${escapeHtml(dateLabel)} · Window ${escapeHtml(prefs.dayStart || '08:30')}–${escapeHtml(prefs.dayEnd || '18:00')} · Peak energy ${escapeHtml(prefs.energyStart || '08:30')}–${escapeHtml(prefs.energyEnd || '12:30')}</div>
        </div>
        <div class="print-stats">
          <span>Scheduled: <strong>${escapeHtml(fmtDur(stats.scheduledTaskMin || 0))}</strong></span>
          <span>Breaks/Meals: <strong>${escapeHtml(fmtDur(stats.breakAndMealMin || 0))}</strong></span>
          <span>Done: <strong>${escapeHtml(stats.doneCount || 0)}/${escapeHtml(stats.totalTaskCount || 0)}</strong></span>
        </div>
      </div>

      <table class="print-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Block</th>
            <th>Why Placed Here</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      ${shortenedHtml}
      ${unscheduledHtml}
      ${conflictsHtml}
    </div>
  `;
}

export function renderPrintSheet(container, state) {
  if (!container) return;
  container.innerHTML = buildSheetMarkup(state);
}

export function buildPlainTextPlan(state) {
  const dateKey = state?.dateKey || todayKey();
  const title = state?.dayTitle || 'DayCraft Plan';
  const prefs = state?.prefs || {};
  const schedule = state?.schedule || { blocks: [], unscheduled: [], shortened: [], conflicts: [] };
  const lines = [
    `# ${title} — ${formatDateLabel(dateKey)}`,
    `Window: ${prefs.dayStart || '08:30'}–${prefs.dayEnd || '18:00'} | Peak energy: ${prefs.energyStart || '08:30'}–${prefs.energyEnd || '12:30'}`,
    ''
  ];

  const blocks = Array.isArray(schedule.blocks) ? [...schedule.blocks] : [];
  blocks.sort((a, b) => (a.startMin ?? 0) - (b.startMin ?? 0));
  if (blocks.length) lines.push('## Schedule');
  for (const b of blocks) {
    const mark = b.done ? '[x]' : '[ ]';
    const tags = [b.fixed ? 'Fixed' : null, b.locked ? 'Locked' : null, b.shortenedFrom ? `Shortened from ${fmtDur(b.shortenedFrom)}` : null].filter(Boolean);
    const tagStr = tags.length ? ` (${tags.join(', ')})` : '';
    lines.push(`- ${formatClock(b.startMin)}–${formatClock(b.endMin)} ${mark} **${b.title}** (${fmtDur(b.minutes)})${tagStr}`);
    if (b.reason) lines.push(`  - Why: ${b.reason}`);
  }

  if (schedule.shortened?.length) {
    lines.push('', '## Shortened to Fit');
    for (const s of schedule.shortened) {
      lines.push(`- ${s.title}: ${fmtDur(s.originalMinutes)} -> ${fmtDur(s.scheduledMinutes)} (${s.reason})`);
    }
  }

  if (schedule.unscheduled?.length) {
    lines.push('', '## Left Unscheduled');
    for (const u of schedule.unscheduled) {
      const deadline = u.deadline ? `, due ${u.deadline}` : '';
      lines.push(`- **${u.title}** (${fmtDur(u.minutes)}${deadline}): ${u.reason || 'No available slot.'}`);
    }
  }

  if (schedule.conflicts?.length) {
    lines.push('', '## Scheduling Conflicts');
    for (const conflict of schedule.conflicts) lines.push(`- ${conflict.message}`);
  }

  return lines.join('\n');
}

export function printPlan(state) {
  const sheet = document.getElementById('print-sheet');
  if (sheet) renderPrintSheet(sheet, state);
  window.print();
}

export function downloadPrintableHtml(state) {
  const dateKey = state?.dateKey || todayKey();
  const title = state?.dayTitle || 'DayCraft Plan';
  const bodyMarkup = buildSheetMarkup(state);
  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)} — ${escapeHtml(dateKey)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #18181b; max-width: 820px; margin: 24px auto; padding: 0 18px; line-height: 1.45; }
  .print-header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 2px solid #18181b; padding-bottom: 10px; margin-bottom: 16px; flex-wrap: wrap; }
  .print-title { margin: 0 0 4px; font-size: 1.35rem; }
  .print-meta { font-size: 0.85rem; color: #52525b; }
  .print-stats { display: flex; gap: 12px; font-size: 0.84rem; color: #3f3f46; }
  .print-table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
  .print-table th, .print-table td { border-bottom: 1px solid #d4d4d8; padding: 8px 10px; text-align: left; vertical-align: top; }
  .print-table th { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: #52525b; }
  .print-col-time { width: 135px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85rem; white-space: nowrap; }
  .print-task-title { font-weight: 600; }
  .print-sub { font-size: 0.78rem; color: #52525b; margin-top: 2px; }
  .print-col-reason { font-size: 0.84rem; color: #3f3f46; }
  .print-row-done td { opacity: 0.65; }
  .print-section { margin-top: 14px; padding: 10px 12px; border: 1px solid #d4d4d8; border-radius: 6px; }
  .print-section h3 { margin: 0 0 6px; font-size: 0.95rem; }
  .print-section ul { margin: 0; padding-left: 18px; font-size: 0.86rem; }
  @media print { body { margin: 0; max-width: none; } }
</style>
</head>
<body>
${bodyMarkup}
</body>
</html>`;

  const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `daycraft-plan-${dateKey}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
