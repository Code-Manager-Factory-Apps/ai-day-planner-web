import { createTask } from '../../shared/types.js';
import { fromMin, clamp } from '../../shared/time.js';

function parseClockToken(hourStr, minStr, meridiem) {
  let h = Number(hourStr);
  const m = minStr ? Number(minStr) : 0;
  if (!Number.isInteger(h) || !Number.isInteger(m) || m < 0 || m > 59) return null;
  const mer = (meridiem || '').toLowerCase();
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  if (h < 0 || h > 23) return null;
  return fromMin(h * 60 + m);
}

export function parseQuickLine(rawLine) {
  if (typeof rawLine !== 'string') return null;
  let text = rawLine
    .replace(/^\s*(?:[-*•]|\d+[.)]|\[[ xX]?\])\s*/, '')
    .trim();
  if (!text) return null;

  let minutes = 30;
  let importance = 'should';
  let type = 'light';
  let fixed = false;
  let fixedStart = null;
  let deadline = null;
  let doToday = false;

  // Duration: e.g. "1h 30m", "1.5h", "45m", "45 min", "90 mins"
  const comboDur = /\b(\d+)\s*h(?:ours?|rs?)?\s*(\d+)\s*m(?:in(?:s|utes?)?)?\b/i.exec(text);
  if (comboDur) {
    minutes = clamp(Number(comboDur[1]) * 60 + Number(comboDur[2]), 5, 720);
    text = text.replace(comboDur[0], ' ');
  } else {
    const hrDur = /\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i.exec(text);
    const minDur = /\b(\d+)\s*(?:m|min|mins|minute|minutes)\b/i.exec(text);
    if (hrDur) {
      minutes = clamp(Math.round(Number(hrDur[1]) * 60), 5, 720);
      text = text.replace(hrDur[0], ' ');
    } else if (minDur) {
      minutes = clamp(Number(minDur[1]), 5, 720);
      text = text.replace(minDur[0], ' ');
    }
  }

  // Deadline: "by 14:30", "due 3pm", "before 12:00"
  const deadMatch = /\b(?:by|due|before)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(text);
  if (deadMatch) {
    deadline = parseClockToken(deadMatch[1], deadMatch[2], deadMatch[3]);
    text = text.replace(deadMatch[0], ' ');
  }

  // Fixed appointment time: "@10:30", "at 15:00", "fixed 11:00"
  const fixedMatch = /(?:@|\b(?:at|fixed)\s+)(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(text);
  if (fixedMatch) {
    const parsed = parseClockToken(fixedMatch[1], fixedMatch[2], fixedMatch[3]);
    if (parsed) {
      fixed = true;
      fixedStart = parsed;
      importance = 'must';
      doToday = true;
      text = text.replace(fixedMatch[0], ' ');
    }
  }

  // Importance keywords
  if (/\b(?:must|urgent|critical|high|p1)\b|!/i.test(text)) {
    importance = 'must';
    doToday = true;
    text = text.replace(/\b(?:must|urgent|critical|p1)\b|!/gi, ' ');
  } else if (/\b(?:could|optional|low|later|p3)\b/i.test(text)) {
    importance = 'could';
    text = text.replace(/\b(?:could|optional|low|p3)\b/gi, ' ');
  } else if (/\b(?:should|medium|p2)\b/i.test(text)) {
    importance = 'should';
    text = text.replace(/\b(?:should|medium|p2)\b/gi, ' ');
  }

  // Explicit "today"
  if (/\bdo\s+today\b|\btoday\b/i.test(text)) {
    doToday = true;
    text = text.replace(/\bdo\s+today\b|\b#today\b/gi, ' ');
  }

  // Type hints (keep descriptive words if they're part of the title unless tagged with # or standalone)
  const lower = text.toLowerCase();
  if (/#deep\b|\bdeep\s*focus\b|\bdeep\s*work\b|\b(write|draft|refactor|design|architect|build|proposal|analysis|report|code|research)\b/.test(lower)) {
    type = 'deep';
  } else if (/#call\b|\b(call|phone|meeting|sync|review|standup|stand-up|1:1|interview|demo|check-in)\b/.test(lower)) {
    type = 'call';
  } else if (/#errand\b|\b(errand|grocer|market|pharmacy|dentist|doctor|post\s*office|parcel|pickup|pick\s*up|drop\s*off|bank|laundry|clinic|store)\b/.test(lower)) {
    type = 'errand';
  } else if (/#light\b|\b(email|inbox|triage|admin|tidy|organize|invoices?|bookmarks?|reply|slack)\b/.test(lower)) {
    type = 'light';
  }

  // Strip explicit hashtags or bracket tags used as metadata
  text = text
    .replace(/#(deep|light|errand|call|fixed|must|should|could)\b/gi, ' ')
    .replace(/\bfixed\b/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[-,:;]+|[-,:;]+$/g, '')
    .trim();

  if (!text) return null;

  return createTask({
    title: text,
    minutes,
    importance,
    type,
    deadline,
    doToday: doToday || importance === 'must' || Boolean(deadline),
    fixed,
    fixedStart
  });
}

export function parseBulkDump(rawText) {
  if (typeof rawText !== 'string') return [];
  const lines = rawText.split(/\r?\n/);
  const tasks = [];
  for (const line of lines) {
    const task = parseQuickLine(line);
    if (task) tasks.push(task);
  }
  return tasks;
}
