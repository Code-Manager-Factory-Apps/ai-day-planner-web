export function toMin(hhmm) {
  if (typeof hhmm === 'number' && Number.isFinite(hhmm)) {
    return clamp(Math.round(hhmm), 0, 1440);
  }
  if (typeof hhmm !== 'string') return null;
  const trimmed = hhmm.trim();
  if (!trimmed) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const h = Number(m[1]);
  const mins = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(mins)) return null;
  if (h === 24 && mins === 0) return 1440;
  if (h < 0 || h > 23 || mins < 0 || mins > 59) return null;
  return h * 60 + mins;
}

export function fromMin(min) {
  if (!Number.isFinite(min)) return '09:00';
  const clamped = clamp(Math.round(min), 0, 1439);
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatClock(min) {
  if (!Number.isFinite(min)) return '--:--';
  if (Math.round(min) === 1440) return '24:00';
  return fromMin(min);
}

export function formatRange(startMin, endMin) {
  return `${formatClock(startMin)}–${formatClock(endMin)}`;
}

export function fmtDur(min) {
  const total = Math.max(0, Math.round(Number(min) || 0));
  if (total < 60) return `${total}m`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function snapMin(min, step = 5) {
  if (!Number.isFinite(min)) return 0;
  const s = Math.max(1, Number(step) || 5);
  return Math.round(min / s) * s;
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function nowMin() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

export function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateLabel(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return 'Today';
  }
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return key;
  const formatted = date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
  return key === todayKey() ? `Today · ${formatted}` : formatted;
}
