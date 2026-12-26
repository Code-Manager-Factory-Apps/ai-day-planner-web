import { toMin, fromMin, formatClock, fmtDur, snapMin, clamp } from '../../shared/time.js';
import { createDefaultPrefs, IMPORTANCE_META, uid } from '../../shared/types.js';

export function validateNoOverlaps(blocks = []) {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const overlaps = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.startMin < prev.endMin) {
      overlaps.push({
        aId: prev.id,
        bId: curr.id,
        aTitle: prev.title,
        bTitle: curr.title,
        overlapMin: prev.endMin - curr.startMin
      });
    }
  }
  return { ok: overlaps.length === 0, overlaps };
}

function overlapsAny(startMin, endMin, blocks) {
  for (const b of blocks) {
    if (startMin < b.endMin && b.startMin < endMin) return b;
  }
  return null;
}

function getFreeGaps(winStart, winEnd, blocks) {
  if (winEnd <= winStart) return [];
  const sorted = blocks
    .filter(b => b.endMin > winStart && b.startMin < winEnd)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const gaps = [];
  let cursor = winStart;
  for (const b of sorted) {
    if (b.startMin > cursor) {
      gaps.push({ startMin: cursor, endMin: Math.min(b.startMin, winEnd) });
    }
    cursor = Math.max(cursor, b.endMin);
  }
  if (cursor < winEnd) {
    gaps.push({ startMin: cursor, endMin: winEnd });
  }
  return gaps;
}

function findPrevBlock(blocks, minTime) {
  let best = null;
  for (const b of blocks) {
    if (b.endMin <= minTime && (!best || b.endMin > best.endMin)) {
      best = b;
    }
  }
  return best;
}

function findNextBlock(blocks, minTime) {
  let best = null;
  for (const b of blocks) {
    if (b.startMin >= minTime && (!best || b.startMin < best.startMin)) {
      best = b;
    }
  }
  return best;
}

function countConsecutiveDeepBefore(blocks, startMin) {
  const sorted = blocks
    .filter(b => b.endMin <= startMin)
    .sort((a, b) => b.endMin - a.endMin);
  let count = 0;
  for (const b of sorted) {
    if (b.kind === 'break' || b.kind === 'meal') break;
    if (b.kind === 'buffer') continue;
    if (b.type === 'deep' && !b.done) {
      count += 1;
    } else if (b.type === 'deep' && b.done) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

function overlapLength(aStart, aEnd, bStart, bEnd) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function makeTaskBlock(task, startMin, endMin, reason, opts = {}) {
  return {
    id: opts.id || `blk_${task.id}`,
    kind: task.fixed ? 'fixed' : 'task',
    taskId: task.id,
    title: task.title,
    startMin,
    endMin,
    minutes: endMin - startMin,
    type: task.fixed ? 'fixed' : task.type,
    taskType: task.type,
    importance: task.importance,
    deadline: task.deadline || null,
    fixed: Boolean(task.fixed),
    locked: Boolean(task.locked),
    done: Boolean(task.done),
    shortenedFrom: opts.shortenedFrom ?? null,
    reason
  };
}

function sortFlexibleTasks(tasks, dayStart) {
  return [...tasks].sort((a, b) => {
    const aHasDeadline = Boolean(a.deadline);
    const bHasDeadline = Boolean(b.deadline);
    const aDead = aHasDeadline ? toMin(a.deadline) : Infinity;
    const bDead = bHasDeadline ? toMin(b.deadline) : Infinity;

    // Must-do tasks with deadlines come first, ordered by earliest deadline
    const aUrgent = aHasDeadline && (a.importance === 'must' || aDead - dayStart <= 240);
    const bUrgent = bHasDeadline && (b.importance === 'must' || bDead - dayStart <= 240);
    if (aUrgent !== bUrgent) return aUrgent ? -1 : 1;
    if (aUrgent && bUrgent && aDead !== bDead) return aDead - bDead;

    // Importance rank (must > should > could)
    const aImp = IMPORTANCE_META[a.importance]?.rank ?? 2;
    const bImp = IMPORTANCE_META[b.importance]?.rank ?? 2;
    if (aImp !== bImp) return bImp - aImp;

    // Any deadline before non-deadline within same importance
    if (aHasDeadline !== bHasDeadline) return aHasDeadline ? -1 : 1;
    if (aHasDeadline && bHasDeadline && aDead !== bDead) return aDead - bDead;

    // "Do today" tasks before optional ones
    if (Boolean(a.doToday) !== Boolean(b.doToday)) return a.doToday ? -1 : 1;

    // Deep focus claims peak energy window before light/errands/calls
    const typeOrder = { deep: 0, call: 1, errand: 2, light: 3 };
    const aType = typeOrder[a.type] ?? 3;
    const bType = typeOrder[b.type] ?? 3;
    if (aType !== bType) return aType - bType;

    // Longer blocks pack more reliably before shorter ones
    return b.minutes - a.minutes;
  });
}

function buildPlacementReason(task, startMin, endMin, ctx) {
  const parts = [];
  const inProtected = ctx.protectFirstHour && startMin < ctx.protectedEnd;
  const energyOverlap = overlapLength(startMin, endMin, ctx.energyStart, ctx.energyEnd);
  const inEnergy = energyOverlap >= Math.min(20, (endMin - startMin) * 0.5);

  if (ctx.shortenedFrom) {
    parts.push(`Shortened from ${fmtDur(ctx.shortenedFrom)} to ${fmtDur(endMin - startMin)} so it fits in the remaining day`);
  }

  if (task.deadline) {
    parts.push(`placed ahead of ${task.deadline} deadline`);
  }

  if (task.type === 'deep') {
    if (inProtected && inEnergy) {
      parts.push('protected first hour + high-energy window for deep focus');
    } else if (inProtected) {
      parts.push('protected first hour for uninterrupted deep focus');
    } else if (inEnergy) {
      parts.push('matched to your high-energy window for deep work');
    } else {
      parts.push('placed in the best available uninterrupted focus slot');
    }
  } else {
    if (ctx.batchedWith) {
      parts.push(`batched near ${ctx.batchedWith} to cut context switching`);
    } else if (!inEnergy && (task.type === 'light' || task.type === 'errand' || task.type === 'call')) {
      parts.push('kept outside your peak deep-focus window');
    } else if (inEnergy && task.deadline) {
      parts.push('used peak window to meet its deadline');
    } else {
      parts.push('fitted into open schedule capacity');
    }
  }

  if (ctx.afterBreak) {
    parts.push('after a recovery break');
  }

  const text = parts.join('; ');
  return text.charAt(0).toUpperCase() + text.slice(1) + '.';
}

export function buildSchedule(rawTasks = [], rawPrefs = {}, opts = {}) {
  const prefs = createDefaultPrefs(rawPrefs);
  const tasks = Array.isArray(rawTasks) ? rawTasks : [];
  const prevBlocks = Array.isArray(opts.prevBlocks) ? opts.prevBlocks : [];

  const dayStart = toMin(prefs.dayStart) ?? 510;
  const dayEnd = Math.max(dayStart + 30, toMin(prefs.dayEnd) ?? 1080);
  const energyStart = clamp(toMin(prefs.energyStart) ?? dayStart, dayStart, dayEnd);
  const energyEnd = clamp(toMin(prefs.energyEnd) ?? Math.min(dayEnd, dayStart + 210), energyStart, dayEnd);
  const protectedEnd = prefs.protectFirstHour ? Math.min(dayEnd, dayStart + 60) : dayStart;
  const bufferMin = clamp(Number(prefs.bufferMin ?? 10), 0, 60);
  const breakMin = clamp(Number(prefs.breakMin ?? 15), 0, 90);
  const maxDeepBeforeBreak = clamp(Number(prefs.maxDeepBeforeBreak ?? 2), 1, 6);

  // Determine effective start minute for flexible scheduling.
  // If replanFromNow is requested during the day window, schedule from currentMin.
  // If the day window has already ended (e.g., planning in the evening without a simulated clock),
  // fall back gracefully so the day plan remains actionable instead of wiping to zero blocks.
  let plannedFromMin = dayStart;
  if (opts.replanFromNow && Number.isFinite(opts.fromMin)) {
    const snapped = snapMin(opts.fromMin, 5);
    if (snapped <= dayStart) {
      plannedFromMin = dayStart;
    } else if (snapped < dayEnd - 10 || opts.strictFromMin) {
      plannedFromMin = clamp(snapped, dayStart, dayEnd);
    } else {
      // After dayEnd: if there are completed blocks, plan after the latest completed block; else dayStart.
      const prevDoneEnds = prevBlocks
        .filter(b => b.done && b.endMin <= dayEnd)
        .map(b => b.endMin);
      plannedFromMin = prevDoneEnds.length ? clamp(Math.max(...prevDoneEnds), dayStart, dayEnd) : dayStart;
    }
  }

  const placed = [];
  const unscheduled = [];
  const shortened = [];
  const conflicts = [];

  const prevByTaskId = new Map();
  for (const b of prevBlocks) {
    if (b?.taskId) prevByTaskId.set(b.taskId, b);
  }

  // 1. Pin Fixed Appointments first (highest immutability)
  const fixedTasks = tasks
    .filter(t => t.fixed && toMin(t.fixedStart) !== null)
    .sort((a, b) => toMin(a.fixedStart) - toMin(b.fixedStart));

  for (const task of fixedTasks) {
    const startMin = toMin(task.fixedStart);
    const endMin = Math.min(1440, startMin + task.minutes);
    const clash = overlapsAny(startMin, endMin, placed);
    if (clash) {
      conflicts.push({
        message: `Fixed appointment "${task.title}" (${formatClock(startMin)}–${formatClock(endMin)}) overlaps "${clash.title}" (${formatClock(clash.startMin)}–${formatClock(clash.endMin)}).`,
        taskIds: [task.id, clash.taskId].filter(Boolean)
      });
      unscheduled.push({
        taskId: task.id,
        title: task.title,
        minutes: task.minutes,
        importance: task.importance,
        type: task.type,
        deadline: task.deadline || null,
        reason: `Conflicts with fixed appointment "${clash.title}" at ${formatClock(clash.startMin)}–${formatClock(clash.endMin)}.`
      });
      continue;
    }
    const outsideNote = startMin < dayStart || endMin > dayEnd
      ? ' (outside configured day window, kept pinned).'
      : '.';
    placed.push(makeTaskBlock(
      task,
      startMin,
      endMin,
      `Fixed appointment kept at ${formatClock(startMin)}–${formatClock(endMin)}${outsideNote}`
    ));
  }

  // 2. Pin Completed ("done") non-fixed tasks at their previous slot so progress is never lost
  const doneNonFixed = tasks.filter(t => !t.fixed && t.done);
  for (const task of doneNonFixed) {
    const prev = prevByTaskId.get(task.id);
    let startMin = prev ? prev.startMin : (task.locked && toMin(task.lockedStart) !== null ? toMin(task.lockedStart) : null);
    let dur = prev ? Math.max(5, prev.endMin - prev.startMin) : task.minutes;

    if (startMin === null) {
      // Find earliest free slot for a newly marked-done task
      const gaps = getFreeGaps(dayStart, dayEnd, placed);
      const fit = gaps.find(g => g.endMin - g.startMin >= dur);
      if (fit) startMin = fit.startMin;
    }

    if (startMin !== null) {
      const endMin = Math.min(1440, startMin + dur);
      if (!overlapsAny(startMin, endMin, placed)) {
        placed.push(makeTaskBlock(
          task,
          startMin,
          endMin,
          'Completed — kept on timeline as a record of finished work.'
        ));
        continue;
      }
    }
    // If a done task couldn't be placed on timeline due to a newer fixed clash,
    // it stays counted in doneCount without causing overlaps.
  }

  // 3. Pin Locked (non-fixed, non-done) tasks
  const lockedTasks = tasks
    .filter(t => !t.fixed && !t.done && t.locked && toMin(t.lockedStart) !== null)
    .sort((a, b) => toMin(a.lockedStart) - toMin(b.lockedStart));

  for (const task of lockedTasks) {
    const startMin = toMin(task.lockedStart);
    const endMin = Math.min(1440, startMin + task.minutes);
    const clash = overlapsAny(startMin, endMin, placed);
    if (clash) {
      conflicts.push({
        message: `Locked task "${task.title}" (${formatClock(startMin)}–${formatClock(endMin)}) overlaps "${clash.title}".`,
        taskIds: [task.id, clash.taskId].filter(Boolean)
      });
      unscheduled.push({
        taskId: task.id,
        title: task.title,
        minutes: task.minutes,
        importance: task.importance,
        type: task.type,
        deadline: task.deadline || null,
        reason: `Locked time ${formatClock(startMin)} overlaps "${clash.title}". Unlock or move it to schedule.`
      });
      continue;
    }
    placed.push(makeTaskBlock(
      task,
      startMin,
      endMin,
      `Locked in place at ${formatClock(startMin)}–${formatClock(endMin)} per your manual pin.`
    ));
  }

  // 4. Pin Enabled Meal Breaks (with gentle ±60m shift if a fixed appointment occupies exact meal time)
  const enabledMeals = (prefs.meals || []).filter(m => m && m.enabled);
  for (const meal of enabledMeals) {
    const targetStart = toMin(meal.start);
    if (targetStart === null) continue;
    const dur = clamp(Number(meal.minutes) || 45, 10, 120);
    if (targetStart + dur <= dayStart || targetStart >= dayEnd) continue;

    let chosenStart = null;
    let shifted = false;
    const clampedTarget = clamp(targetStart, dayStart, Math.max(dayStart, dayEnd - dur));

    if (!overlapsAny(clampedTarget, clampedTarget + dur, placed)) {
      chosenStart = clampedTarget;
    } else {
      // Search nearby within ±60m in 5m increments
      for (let delta = 5; delta <= 60; delta += 5) {
        const later = clampedTarget + delta;
        if (later + dur <= dayEnd && !overlapsAny(later, later + dur, placed)) {
          chosenStart = later;
          shifted = true;
          break;
        }
        const earlier = clampedTarget - delta;
        if (earlier >= dayStart && !overlapsAny(earlier, earlier + dur, placed)) {
          chosenStart = earlier;
          shifted = true;
          break;
        }
      }
    }

    if (chosenStart !== null) {
      placed.push({
        id: `meal_${meal.id}`,
        kind: 'meal',
        taskId: null,
        title: meal.label || 'Meal break',
        startMin: chosenStart,
        endMin: chosenStart + dur,
        minutes: dur,
        type: 'meal',
        taskType: 'meal',
        importance: null,
        deadline: null,
        fixed: false,
        locked: false,
        done: false,
        shortenedFrom: null,
        reason: shifted
          ? `Protected meal break shifted slightly from ${meal.start} to avoid a pinned commitment.`
          : `Protected meal break scheduled per your day preferences.`
      });
    }
  }

  // 5. Place Remaining Flexible Tasks
  const flexibleTasks = sortFlexibleTasks(
    tasks.filter(t => !t.fixed && !t.done && !(t.locked && toMin(t.lockedStart) !== null)),
    dayStart
  );

  function evaluateCandidatePlacement(task, dur, winStart, winEnd, allowProtectedViolation = false) {
    const gaps = getFreeGaps(winStart, winEnd, placed);
    let best = null;

    for (const gap of gaps) {
      const prevBlk = findPrevBlock(placed, gap.startMin);
      const nextBlk = findNextBlock(placed, gap.endMin);

      // Buffer needed after a preceding task/fixed block
      const prevIsWork = prevBlk && (prevBlk.kind === 'task' || prevBlk.kind === 'fixed');
      const existingLeadGap = prevBlk ? gap.startMin - prevBlk.endMin : bufferMin;
      const leadBufNeeded = prevIsWork && bufferMin > 0 && existingLeadGap < bufferMin
        ? bufferMin - existingLeadGap
        : 0;

      // Buffer preferred before a following task/fixed block
      const nextIsWork = nextBlk && (nextBlk.kind === 'task' || nextBlk.kind === 'fixed');
      const existingTrailGap = nextBlk ? nextBlk.startMin - gap.endMin : bufferMin;
      const trailBufPreferred = nextIsWork && bufferMin > 0 && existingTrailGap < bufferMin
        ? bufferMin - existingTrailGap
        : 0;

      // Candidate start points inside this gap
      const baseStart = snapMin(gap.startMin + leadBufNeeded, 5);
      const candidateStarts = new Set([baseStart]);

      if (energyStart > baseStart && energyStart < gap.endMin) {
        candidateStarts.add(snapMin(energyStart, 5));
      }
      if (protectedEnd > baseStart && protectedEnd < gap.endMin) {
        candidateStarts.add(snapMin(protectedEnd, 5));
      }
      // Also allow starting right at gap.startMin if lead buffer makes the task barely not fit
      if (leadBufNeeded > 0 && gap.endMin - gap.startMin >= dur && gap.endMin - baseStart < dur) {
        candidateStarts.add(gap.startMin);
      }

      for (const rawStart of candidateStarts) {
        // Check recovery break rule before placing a deep task
        let needBreak = false;
        let breakStart = null;
        let taskStart = rawStart;

        if (task.type === 'deep' && breakMin > 0) {
          const consecDeep = countConsecutiveDeepBefore(placed, taskStart);
          if (consecDeep >= maxDeepBeforeBreak) {
            needBreak = true;
            breakStart = Math.max(gap.startMin, rawStart - leadBufNeeded);
            taskStart = snapMin(breakStart + breakMin, 5);
          }
        }

        const taskEnd = taskStart + dur;
        if (taskStart < gap.startMin || taskEnd > gap.endMin) continue;

        // Enforce protectFirstHour: non-deep flexible tasks stay out of [dayStart, protectedEnd]
        // unless they have a hard deadline inside the protected first hour.
        const inProtected = prefs.protectFirstHour && taskStart < protectedEnd;
        if (inProtected && task.type !== 'deep' && !allowProtectedViolation) {
          const hasEarlyDeadline = task.deadline && toMin(task.deadline) <= protectedEnd + 15;
          if (!hasEarlyDeadline) continue;
        }

        // Compute score
        let score = 0;
        const energyOv = overlapLength(taskStart, taskEnd, energyStart, energyEnd);
        const energyRatio = energyOv / Math.max(1, dur);

        if (task.type === 'deep') {
          score += energyRatio * 120;
          if (inProtected) score += 45;
        } else {
          // Keep light/errands/calls outside peak energy when possible
          score += (1 - energyRatio) * 55;
        }

        // Batching bonus for light/errand/call tasks next to same taskType
        let batchedWith = null;
        if (task.type !== 'deep') {
          const nearPrev = findPrevBlock(placed, taskStart);
          const nearNext = findNextBlock(placed, taskEnd);
          const prevSame = nearPrev && nearPrev.taskType === task.type && (taskStart - nearPrev.endMin) <= bufferMin + 5;
          const nextSame = nearNext && nearNext.taskType === task.type && (nearNext.startMin - taskEnd) <= bufferMin + 5;
          if (prevSame) {
            score += 40;
            batchedWith = `"${nearPrev.title}"`;
          } else if (nextSame) {
            score += 30;
            batchedWith = `"${nearNext.title}"`;
          }
        }

        // Prefer preserving trailing buffer before next pinned work block
        const leavesTrailBuf = !nextIsWork || (gap.endMin - taskEnd >= trailBufPreferred);
        if (leavesTrailBuf) score += 18;

        // Prefer preserving leading buffer
        const hasLeadBuf = !prevIsWork || (taskStart - gap.startMin >= leadBufNeeded);
        if (hasLeadBuf) score += 15;

        // Deadline urgency: earlier completion gives safer margin
        if (task.deadline) {
          const slack = toMin(task.deadline) - taskEnd;
          score += Math.min(30, slack * 0.15);
        }

        // Slight preference for earlier placement to keep timeline cohesive
        score -= (taskStart - dayStart) * 0.05;

        // Penalize leaving awkward tiny gap (5-10m) before start when not aligned to energy/protected boundary
        const preSlack = taskStart - (needBreak ? breakStart + breakMin : gap.startMin + leadBufNeeded);
        if (preSlack > 0 && preSlack < 20) score -= 12;

        if (!best || score > best.score) {
          best = {
            score,
            startMin: taskStart,
            endMin: taskEnd,
            needBreak,
            breakStart,
            insertLeadBuffer: prevIsWork && !needBreak && bufferMin > 0 && (taskStart - gap.startMin) >= Math.min(5, bufferMin),
            leadBufferStart: gap.startMin,
            leadBufferEnd: Math.min(taskStart, gap.startMin + bufferMin),
            batchedWith
          };
        }
      }
    }

    return best;
  }

  for (const task of flexibleTasks) {
    const deadlineMin = task.deadline ? toMin(task.deadline) : null;
    const winStart = plannedFromMin;
    const winEnd = deadlineMin !== null ? Math.min(dayEnd, deadlineMin) : dayEnd;

    let chosen = evaluateCandidatePlacement(task, task.minutes, winStart, winEnd, false);

    // If full duration fit, place break/buffer + task
    if (chosen) {
      if (chosen.needBreak && chosen.breakStart !== null) {
        const bEnd = Math.min(chosen.startMin, chosen.breakStart + breakMin);
        if (bEnd > chosen.breakStart && !overlapsAny(chosen.breakStart, bEnd, placed)) {
          placed.push({
            id: uid('brk'),
            kind: 'break',
            taskId: null,
            title: 'Recovery break',
            startMin: chosen.breakStart,
            endMin: bEnd,
            minutes: bEnd - chosen.breakStart,
            type: 'break',
            taskType: 'break',
            importance: null,
            deadline: null,
            fixed: false,
            locked: false,
            done: false,
            shortenedFrom: null,
            reason: `Inserted after ${maxDeepBeforeBreak} deep-focus ${maxDeepBeforeBreak === 1 ? 'block' : 'blocks'} to protect focus quality.`
          });
        }
      } else if (chosen.insertLeadBuffer && chosen.leadBufferEnd > chosen.leadBufferStart) {
        if (!overlapsAny(chosen.leadBufferStart, chosen.leadBufferEnd, placed)) {
          placed.push({
            id: uid('buf'),
            kind: 'buffer',
            taskId: null,
            title: 'Transition buffer',
            startMin: chosen.leadBufferStart,
            endMin: chosen.leadBufferEnd,
            minutes: chosen.leadBufferEnd - chosen.leadBufferStart,
            type: 'buffer',
            taskType: 'buffer',
            importance: null,
            deadline: null,
            fixed: false,
            locked: false,
            done: false,
            shortenedFrom: null,
            reason: `${fmtDur(chosen.leadBufferEnd - chosen.leadBufferStart)} breathing room between blocks.`
          });
        }
      }

      const reason = buildPlacementReason(task, chosen.startMin, chosen.endMin, {
        protectFirstHour: prefs.protectFirstHour,
        protectedEnd,
        energyStart,
        energyEnd,
        batchedWith: chosen.batchedWith,
        afterBreak: chosen.needBreak,
        shortenedFrom: null
      });

      placed.push(makeTaskBlock(task, chosen.startMin, chosen.endMin, reason));
      continue;
    }

    // Full duration didn't fit — check if honest shortening is sensible
    // Only shorten tasks >= 30m down to at least 50% (min 15m) if a clean gap exists
    const minViable = task.minutes >= 30 ? Math.max(15, snapMin(Math.ceil(task.minutes * 0.5), 5)) : Infinity;
    let shortenedFit = null;
    if (Number.isFinite(minViable) && winEnd > winStart) {
      for (let tryDur = snapMin(task.minutes - 5, 5); tryDur >= minViable; tryDur -= 5) {
        const candidate = evaluateCandidatePlacement(task, tryDur, winStart, winEnd, false);
        if (candidate) {
          shortenedFit = { ...candidate, dur: tryDur };
          break;
        }
      }
    }

    if (shortenedFit) {
      if (shortenedFit.needBreak && shortenedFit.breakStart !== null) {
        const bEnd = Math.min(shortenedFit.startMin, shortenedFit.breakStart + breakMin);
        if (bEnd > shortenedFit.breakStart && !overlapsAny(shortenedFit.breakStart, bEnd, placed)) {
          placed.push({
            id: uid('brk'),
            kind: 'break',
            taskId: null,
            title: 'Recovery break',
            startMin: shortenedFit.breakStart,
            endMin: bEnd,
            minutes: bEnd - shortenedFit.breakStart,
            type: 'break',
            taskType: 'break',
            importance: null,
            deadline: null,
            fixed: false,
            locked: false,
            done: false,
            shortenedFrom: null,
            reason: `Inserted after ${maxDeepBeforeBreak} deep-focus ${maxDeepBeforeBreak === 1 ? 'block' : 'blocks'} to protect focus quality.`
          });
        }
      } else if (shortenedFit.insertLeadBuffer && shortenedFit.leadBufferEnd > shortenedFit.leadBufferStart) {
        if (!overlapsAny(shortenedFit.leadBufferStart, shortenedFit.leadBufferEnd, placed)) {
          placed.push({
            id: uid('buf'),
            kind: 'buffer',
            taskId: null,
            title: 'Transition buffer',
            startMin: shortenedFit.leadBufferStart,
            endMin: shortenedFit.leadBufferEnd,
            minutes: shortenedFit.leadBufferEnd - shortenedFit.leadBufferStart,
            type: 'buffer',
            taskType: 'buffer',
            importance: null,
            deadline: null,
            fixed: false,
            locked: false,
            done: false,
            shortenedFrom: null,
            reason: `${fmtDur(shortenedFit.leadBufferEnd - shortenedFit.leadBufferStart)} breathing room between blocks.`
          });
        }
      }

      const reason = buildPlacementReason(task, shortenedFit.startMin, shortenedFit.endMin, {
        protectFirstHour: prefs.protectFirstHour,
        protectedEnd,
        energyStart,
        energyEnd,
        batchedWith: shortenedFit.batchedWith,
        afterBreak: shortenedFit.needBreak,
        shortenedFrom: task.minutes
      });

      placed.push(makeTaskBlock(task, shortenedFit.startMin, shortenedFit.endMin, reason, {
        shortenedFrom: task.minutes
      }));
      shortened.push({
        taskId: task.id,
        title: task.title,
        originalMinutes: task.minutes,
        scheduledMinutes: shortenedFit.dur,
        reason: deadlineMin !== null
          ? `Shortened from ${fmtDur(task.minutes)} to ${fmtDur(shortenedFit.dur)} to fit before the ${task.deadline} deadline.`
          : `Shortened from ${fmtDur(task.minutes)} to ${fmtDur(shortenedFit.dur)} to fit remaining capacity before ${prefs.dayEnd}.`
      });
      continue;
    }

    // Honestly report as unscheduled with exact reason
    const gaps = getFreeGaps(winStart, winEnd, placed);
    const largestGap = gaps.reduce((mx, g) => Math.max(mx, g.endMin - g.startMin), 0);
    let omitReason;
    if (deadlineMin !== null && deadlineMin <= winStart) {
      omitReason = `Deadline (${task.deadline}) has already passed relative to ${formatClock(winStart)}.`;
    } else if (deadlineMin !== null) {
      omitReason = `Could not fit ${fmtDur(task.minutes)} before the ${task.deadline} deadline (largest free gap: ${fmtDur(largestGap)}).`;
    } else if (prefs.protectFirstHour && task.type !== 'deep' && largestGap < task.minutes) {
      omitReason = `Day window is full after protecting the first hour — needed ${fmtDur(task.minutes)}, largest open gap was ${fmtDur(largestGap)}.`;
    } else {
      omitReason = `Not enough room left before ${prefs.dayEnd} — needed ${fmtDur(task.minutes)}, largest open gap was ${fmtDur(largestGap)}.`;
    }

    unscheduled.push({
      taskId: task.id,
      title: task.title,
      minutes: task.minutes,
      importance: task.importance,
      type: task.type,
      deadline: task.deadline || null,
      reason: omitReason
    });
  }

  // 6. Post-pass: insert trailing transition buffers between adjacent work blocks if space permits
  placed.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  if (bufferMin > 0) {
    const extraBuffers = [];
    for (let i = 0; i < placed.length - 1; i += 1) {
      const curr = placed[i];
      const next = placed[i + 1];
      const bothWork = (curr.kind === 'task' || curr.kind === 'fixed')
        && (next.kind === 'task' || next.kind === 'fixed');
      const gap = next.startMin - curr.endMin;
      if (bothWork && gap >= Math.min(5, bufferMin)) {
        const bDur = Math.min(bufferMin, gap);
        extraBuffers.push({
          id: uid('buf'),
          kind: 'buffer',
          taskId: null,
          title: 'Transition buffer',
          startMin: curr.endMin,
          endMin: curr.endMin + bDur,
          minutes: bDur,
          type: 'buffer',
          taskType: 'buffer',
          importance: null,
          deadline: null,
          fixed: false,
          locked: false,
          done: false,
          shortenedFrom: null,
          reason: `${fmtDur(bDur)} breathing room between blocks.`
        });
      }
    }
    placed.push(...extraBuffers);
    placed.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  }

  // Final overlap guarantee
  const validation = validateNoOverlaps(placed);
  if (!validation.ok) {
    // Defensive guard: should never trigger, but never ship overlapping blocks
    const clean = [];
    for (const blk of placed) {
      if (!overlapsAny(blk.startMin, blk.endMin, clean)) {
        clean.push(blk);
      }
    }
    placed.length = 0;
    placed.push(...clean);
  }

  // Compute honest stats
  const dayWindowMin = Math.max(30, dayEnd - dayStart);
  const requestedTaskMin = tasks.reduce((sum, t) => sum + (Number(t.minutes) || 0), 0);
  const scheduledTaskMin = placed
    .filter(b => b.kind === 'task' || b.kind === 'fixed')
    .reduce((sum, b) => sum + b.minutes, 0);
  const breakAndMealMin = placed
    .filter(b => b.kind === 'meal' || b.kind === 'break')
    .reduce((sum, b) => sum + b.minutes, 0);
  const totalBufferMin = placed
    .filter(b => b.kind === 'buffer')
    .reduce((sum, b) => sum + b.minutes, 0);

  const remainingMin = dayEnd - plannedFromMin;
  const occupiedInWindow = placed.reduce(
    (sum, b) => sum + overlapLength(b.startMin, b.endMin, plannedFromMin, dayEnd),
    0
  );
  const freeMin = Math.max(0, remainingMin - occupiedInWindow);
  const overflowMin = unscheduled.reduce((sum, u) => sum + u.minutes, 0)
    + shortened.reduce((sum, s) => sum + Math.max(0, s.originalMinutes - s.scheduledMinutes), 0);
  const doneCount = tasks.filter(t => t.done).length;
  const totalTaskCount = tasks.length;
  const utilizationPct = remainingMin ? clamp(Math.round((occupiedInWindow / remainingMin) * 100), 0, 100) : 0;

  return {
    blocks: placed,
    unscheduled,
    shortened,
    conflicts,
    stats: {
      dayWindowMin,
      requestedTaskMin,
      scheduledTaskMin,
      breakAndMealMin,
      bufferMin: totalBufferMin,
      freeMin,
      overflowMin,
      doneCount,
      totalTaskCount,
      utilizationPct
    },
    plannedFromMin,
    generatedAt: new Date().toISOString()
  };
}

export function rebalanceFromTime(tasks, prefs, currentMin, prevBlocks = []) {
  return buildSchedule(tasks, prefs, {
    fromMin: currentMin,
    replanFromNow: true,
    prevBlocks
  });
}
