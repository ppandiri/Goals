export const STORAGE_KEY = 'weekly.tracker.v1';
export const MAX_ITEMS = 100;
export const MAX_COUNT = 9999;
export const TITLES = 90;
export const TYPES = ['task', 'minimum', 'maximum', 'goal', 'checklist', 'since', 'timer'];
// Long-term goals: a vision, a target date, milestones, an optional running number, and periodic reviews.
export const GOAL_TEXT = 500;
export const GOAL_MILESTONES = 20;
export const REVIEWS = { monthly: 30, quarterly: 91, none: 0 };
export const CHECKIN_STATUSES = ['on-track', 'at-risk', 'stalled'];
export const CHECKIN_LABELS = { 'on-track': 'On track', 'at-risk': 'At risk', stalled: 'Stalled' };

function fromKey(key) {
  return new Date(key + 'T12:00:00');
}

export function dateKey(date = new Date()) {
  return [String(date.getFullYear()).padStart(4, '0'), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-');
}

export function shiftDay(key, days) {
  const date = fromKey(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

export function monday(key) {
  return shiftDay(key, -((fromKey(key).getDay() + 6) % 7));
}

export function displayDate(key, options) {
  return fromKey(key).toLocaleDateString(undefined, options);
}

export function weekLabel(key) {
  const end = shiftDay(key, 6);
  const startLabel = displayDate(key, { month: 'short', day: 'numeric' });
  const endOptions = key.slice(0, 7) === end.slice(0, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' };
  return startLabel + ' – ' + displayDate(end, endOptions);
}

export function newState(now = new Date()) {
  const today = dateKey(now);
  return {
    version: 1, week: monday(today), items: [], removedDaily: [], history: [],
    banner: null, settings: { cloud: true, coachOpen: false }
  };
}

// Items that sit outside the weekly score. Goals run for months, so a week neither resets nor grades them.
export function standalone(item) {
  return item.type === 'since' || item.type === 'checklist' || item.type === 'timer' || item.type === 'goal';
}

export function daysBetween(from, to) {
  // Compare calendar dates at UTC midnight to avoid daylight-saving offsets.
  return (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000;
}

export function daysSince(start, today = dateKey()) {
  return Math.max(0, daysBetween(start, today));
}

export function makeItem(values, today = dateKey()) {
  const common = { id: crypto.randomUUID(), title: values.title.trim(), type: values.type, created: today };
  if (values.type === 'timer') {
    const minutes = Number(values.minutes ?? 60);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('Choose 1 to 1440 minutes.');
    return { ...common, timerMode: values.timerMode === "maximum" ? "maximum" : "minimum", duration: minutes * 60000, remaining: minutes * 60000, endsAt: null, finished: null, due: today };
  }
  if (values.type === 'checklist') return { ...common, checked: false };
  if (values.type === 'since') {
    const start = values.start || today;
    if (!validDate(start) || start > today) throw new Error('Choose today or an earlier date.');
    return { ...common, start };
  }
  if (values.type === 'task') return { ...common, recurring: Boolean(values.recurring), checked: false };
  if (values.type === 'goal') {
    const horizon = values.horizon || endOfYear(today);
    if (!validDate(horizon) || horizon < today) throw new Error('Choose a target date today or later.');
    return {
      ...common, vision: String(values.vision || '').trim().slice(0, GOAL_TEXT), horizon, started: today,
      milestones: milestoneList(values.milestones), metric: metricFrom(values),
      review: values.review in REVIEWS ? values.review : 'monthly', checkins: []
    };
  }
  return { ...common, target: values.target, count: 0 };
}

export function endOfYear(today = dateKey()) {
  return today.slice(0, 4) + '-12-31';
}

// Keep the progress already recorded against a milestone whose wording did not change.
export function milestoneList(lines, existing = []) {
  const old = [...existing];
  const titles = (lines || []).map(line => String(line).trim()).filter(Boolean);
  if (titles.length > GOAL_MILESTONES) throw new Error('Keep a goal to ' + GOAL_MILESTONES + ' milestones or fewer.');
  if (titles.some(title => title.length > TITLES)) throw new Error('Keep each milestone under ' + (TITLES + 1) + ' characters.');
  return titles.map(title => {
    const index = old.findIndex(step => step.title === title);
    return index < 0 ? { title, done: false, doneOn: null } : old.splice(index, 1)[0];
  });
}

function metricFrom(values, count = 0) {
  const target = Number(values.metricTarget);
  if (!validCount(target, 1)) return null;
  return { unit: String(values.unit || '').trim().slice(0, 24), target, count: validCount(count) ? count : 0 };
}

export function goalFraction(item) {
  const parts = [];
  if (item.milestones?.length) parts.push(item.milestones.filter(step => step.done).length / item.milestones.length);
  if (item.metric) parts.push(Math.min(1, item.metric.count / item.metric.target));
  return parts.length ? parts.reduce((sum, part) => sum + part, 0) / parts.length : 0;
}

export function goalComplete(item) {
  return Boolean(item.milestones?.length || item.metric) && goalFraction(item) >= 1;
}

const PACE = {
  complete: 'Complete', overdue: 'Past target date', ahead: 'Ahead of pace',
  behind: 'Behind pace', 'on-pace': 'On pace', open: 'No milestones yet'
};

// Progress compares how much of the goal is done against how much of its time has gone.
export function goalProgress(item, today = dateKey()) {
  const fraction = goalFraction(item);
  const measured = Boolean(item.milestones?.length || item.metric);
  const span = Math.max(1, daysBetween(item.started, item.horizon));
  const elapsed = Math.min(1, Math.max(0, daysBetween(item.started, today) / span));
  const daysLeft = daysBetween(today, item.horizon);
  const status = !measured ? 'open'
    : fraction >= 1 ? 'complete'
    : daysLeft < 0 ? 'overdue'
    : fraction - elapsed >= 0.08 ? 'ahead'
    : fraction - elapsed <= -0.12 ? 'behind' : 'on-pace';
  return {
    fraction, elapsed, daysLeft, status, label: PACE[status],
    done: (item.milestones || []).filter(step => step.done).length, total: item.milestones?.length || 0
  };
}

export function timeLeft(days) {
  const whole = Math.round(Math.abs(days));
  if (days < 0) return whole + (whole === 1 ? ' day over' : ' days over');
  if (whole === 0) return 'Target date today';
  if (whole < 45) return whole + (whole === 1 ? ' day left' : ' days left');
  const months = Math.round(whole / 30.4);
  return months + (months === 1 ? ' month left' : ' months left');
}

export function nextCheckin(item) {
  if (!REVIEWS[item.review]) return null;
  return shiftDay(item.checkins?.at(-1)?.day || item.started, REVIEWS[item.review]);
}

export function checkinDue(item, today = dateKey()) {
  const next = nextCheckin(item);
  return next && next <= today ? next : null;
}

export function addCheckin(state, id, status, note, today = dateKey()) {
  const item = state.items.find(candidate => candidate.id === id);
  if (!item || item.type !== 'goal') throw new Error('This goal is no longer available.');
  if (!CHECKIN_STATUSES.includes(status)) throw new Error('Choose how this goal is going.');
  const entries = (item.checkins || []).filter(entry => entry.day !== today);
  entries.push({ day: today, status, note: String(note || '').trim().slice(0, GOAL_TEXT) });
  entries.sort((first, second) => first.day.localeCompare(second.day));
  item.checkins = entries.slice(-200);
}

export function toggleMilestone(item, title, done, today = dateKey()) {
  const milestone = (item.milestones || []).find(step => step.title === title);
  if (!milestone) return;
  milestone.done = done;
  milestone.doneOn = done ? today : null;
}

// A goal reaches Today when a review is due or its target date is close and work remains.
export function goalDue(item, day) {
  if (paused(item, day)) return false;
  return Boolean(checkinDue(item, day)) || (!goalComplete(item) && daysBetween(day, item.horizon) <= 14);
}

export function meets(item) {
  if (item.type === 'task') return item.checked;
  if (item.type === 'goal') return goalComplete(item);
  return item.type === 'maximum' ? item.count <= item.target : item.count >= item.target;
}

export function weeklyScore(state, end = dateKey()) {
  const tasks = [];
  const habits = [];
  const dailyGoals = [...state.removedDaily];
  for (const item of state.items) {
    if (item.type === 'timer' && item.due && monday(item.due) === state.week) {
      const cutoff = Math.min(Date.now(), new Date(shiftDay(end, 1) + 'T00:00:00').getTime() - 1);
      const left = millisecondsLeft(item, cutoff);
      tasks.push({ id: item.id, title: item.title, checked: item.timerMode === 'maximum' ? left >= 0 :
        Boolean(item.finished && item.finished <= end) || left <= 0 });
    }
    if (standalone(item)) continue;
    if (item.type === 'task') tasks.push({ id: item.id, title: item.title, checked: item.checked });
    else {
      const { id, title, type, target, count } = item;
      habits.push({ id, title, type, target, count, met: meets(item) });
    }
  }
  const met = tasks.filter(item => item.checked).length + habits.filter(item => item.met).length
    + dailyGoals.filter(item => item.met).length;
  const total = tasks.length + habits.length + dailyGoals.length;
  return { met, total, percentage: total ? Math.round(met / total * 100) : null, tasks, habits, dailyGoals };
}

export function removeItem(state, item) {
  state.items = state.items.filter(candidate => candidate.id !== item.id);
}

function closeWeek(state, end, simulated) {
  const entry = {
    week: state.week, simulated, archivedAt: new Date().toISOString(), ...weeklyScore(state, end)
  };
  // One simulation per calendar week, separate from the official history.
  state.history = state.history.filter(record => record.week !== entry.week || record.simulated !== simulated);
  state.history.push(entry);
  state.history.sort((first, second) => first.week.localeCompare(second.week));
  if (entry.percentage !== null) state.banner = { percentage: entry.percentage, simulated, week: state.week };

  state.items = state.items.filter(item => item.type !== 'task' || item.recurring || !item.checked);
  for (const item of state.items) {
    if (standalone(item)) continue;
    if (item.type === 'task') {
      item.checked = false;
      for (const step of item.steps || []) step.done = false;
    }
    else item.count = 0;
  }
  if (!simulated) state.removedDaily = [];
}

export function advance(state, today = dateKey()) {
  let changed = false;
  for (const item of state.items) {
    if (item.type === 'timer' && item.timerMode !== 'maximum' && !item.finished && item.endsAt !== null && item.endsAt <= Date.now()) {
      item.finished = dateKey(new Date(item.endsAt));
      changed = true;
    }
  }
  const week = monday(today);
  if (week > state.week) {
    closeWeek(state, shiftDay(state.week, 6), false);
    state.week = week;
    changed = true;
  }
  return changed;
}

export function simulateWeek(state, today = dateKey()) {
  closeWeek(state, today, true);
}

function requireValid(condition) {
  if (!condition) throw new Error('This file is not a valid Weekly backup.');
}

export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(fromKey(value)) === value;
}

function validWeek(value) {
  return validDate(value) && monday(value) === value;
}

export function validCount(value, minimum = 0) {
  return Number.isInteger(value) && value >= minimum && value <= MAX_COUNT;
}

export function validTitle(value) {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= TITLES;
}

export function validIdentity(item) {
  return item && typeof item.id === 'string' && /^[\w-]{1,64}$/.test(item.id) && validTitle(item.title);
}

function validDaily(entry) {
  return validIdentity(entry) && validDate(entry.day) && validCount(entry.target, 1)
    && validCount(entry.count) && entry.met === (entry.count >= entry.target);
}

// Goals used to be a tally that reset on a cadence. Carry old ones over as long-term goals.
function migrateGoal(item, today = dateKey()) {
  if (!('cadence' in item) && !('period' in item)) return;
  const started = validDate(item.started) ? item.started : validDate(item.created) ? item.created : today;
  const horizon = [endOfYear(today > started ? today : started), shiftDay(today, 90)].sort().at(-1);
  const target = validCount(item.target, 1) ? item.target : 0;
  item.vision = '';
  item.started = started;
  item.horizon = horizon < started ? started : horizon;
  item.milestones = [];
  item.metric = target
    ? { unit: typeof item.unit === 'string' ? item.unit.slice(0, 24) : '', target, count: validCount(item.count) ? item.count : 0 }
    : null;
  item.review = 'monthly';
  item.checkins = [];
  for (const key of ['cadence', 'unit', 'target', 'count', 'period', 'results', 'schedules', 'activity']) delete item[key];
}

export function readBackup(raw) {
  const state = JSON.parse(raw);
  requireValid(state && state.version === 1 && validWeek(state.week));
  const archived = state.archived ?? [];
  requireValid(Array.isArray(archived) && archived.every(item => item && validDate(item.archivedOn)));
  requireValid(Array.isArray(state.items) && state.items.length <= MAX_ITEMS
    && new Set(state.items.map(item => item?.id)).size === state.items.length);
  const allItems = [...state.items, ...archived];
  requireValid(new Set(allItems.map(item => item?.id)).size === allItems.length);
  for (const item of allItems) {
    requireValid(!item.created || validDate(item.created));
    requireValid(!item.pauses || (Array.isArray(item.pauses) && item.pauses.every(pause => pause && validDate(pause.from) && validDate(pause.until) && pause.until >= pause.from)));
    requireValid(validIdentity(item) && TYPES.includes(item.type));
    requireValid(item.pinned === undefined || typeof item.pinned === 'boolean');
    requireValid(!item.due || validDate(item.due));
    requireValid(!item.activity || (typeof item.activity === 'string' && item.activity.length <= 60));
    requireValid(!item.steps || (Array.isArray(item.steps) && item.steps.every(step => step && validTitle(step.title) && typeof step.done === 'boolean')));
    requireValid(!item.notes || (Array.isArray(item.notes) && item.notes.every(note => note && validDate(note.day) && typeof note.text === 'string' && note.text.length <= 1000)));
    requireValid(!item.previousStarts || (Array.isArray(item.previousStarts) && item.previousStarts.every((day, index, dates) => validDate(day) && day < item.start && (!index || day > dates[index - 1]))));
    requireValid(!item.schedules || (Array.isArray(item.schedules) && item.schedules.every(rule => rule && validDate(rule.from) && ['daily','alternate','weekdays'].includes(rule.mode) && Array.isArray(rule.days) && rule.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6))));
    requireValid(!item.reminder || (typeof item.reminder.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.reminder.time) && Number.isInteger(item.reminder.weekday) && item.reminder.weekday >= -1 && item.reminder.weekday <= 6));
    if (item.type === 'timer') {
      item.timerMode ??= 'minimum';
      requireValid(['minimum', 'maximum'].includes(item.timerMode));
      requireValid(Number.isInteger(item.duration) && item.duration >= 60000 && item.duration <= 86400000
        && Number.isSafeInteger(item.remaining) && item.remaining >= -8640000000000000 && item.remaining <= item.duration
        && (item.endsAt === null || (Number.isSafeInteger(item.endsAt) && validDate(dateKey(new Date(item.endsAt)))))
        && (item.finished === null || validDate(item.finished)));
      continue;
    }
    if (item.type === 'since') {
      requireValid(validDate(item.start));
      continue;
    }
    if (item.type === 'checklist') {
      requireValid(typeof item.checked === 'boolean');
      continue;
    }
    if (item.type === 'task') {
      requireValid(typeof item.checked === 'boolean' && typeof item.recurring === 'boolean');
      continue;
    }
    if (item.type === 'goal') {
      migrateGoal(item);
      requireValid(typeof item.vision === 'string' && item.vision.length <= GOAL_TEXT
        && validDate(item.started) && validDate(item.horizon) && item.horizon >= item.started
        && item.review in REVIEWS
        && Array.isArray(item.milestones) && item.milestones.length <= GOAL_MILESTONES
        && item.milestones.every(step => step && validTitle(step.title) && typeof step.done === 'boolean'
          && (!step.doneOn || validDate(step.doneOn)))
        && (item.metric === null || (item.metric && typeof item.metric.unit === 'string'
          && item.metric.unit.length <= 24 && validCount(item.metric.target, 1) && validCount(item.metric.count)))
        && Array.isArray(item.checkins) && item.checkins.length <= 200);
      let previous = '';
      for (const entry of item.checkins) {
        requireValid(entry && validDate(entry.day) && entry.day >= previous && CHECKIN_STATUSES.includes(entry.status)
          && typeof entry.note === 'string' && entry.note.length <= GOAL_TEXT);
        previous = entry.day;
      }
      continue;
    }
    requireValid(validCount(item.target, item.type === 'maximum' ? 0 : 1) && validCount(item.count));
  }
  requireValid(Array.isArray(state.removedDaily) && state.removedDaily.every(validDaily));
  requireValid(Array.isArray(state.history));
  const weeks = new Set();
  for (const entry of state.history) {
    requireValid(entry && validWeek(entry.week) && typeof entry.simulated === 'boolean'
      && typeof entry.archivedAt === 'string' && Number.isFinite(Date.parse(entry.archivedAt))
      && Array.isArray(entry.tasks) && Array.isArray(entry.habits) && Array.isArray(entry.dailyGoals)
      && entry.tasks.every(item => validIdentity(item) && typeof item.checked === 'boolean')
      && entry.habits.every(item => validIdentity(item) && ['minimum', 'maximum', 'goal'].includes(item.type)
        && validCount(item.target, item.type === 'maximum' ? 0 : 1) && validCount(item.count) && item.met === meets(item))
      && entry.dailyGoals.every(validDaily));
    const key = entry.week + '/' + entry.simulated;
    requireValid(!weeks.has(key));
    weeks.add(key);
    const met = entry.tasks.filter(task => task.checked).length + entry.habits.filter(habit => habit.met).length
      + entry.dailyGoals.filter(goal => goal.met).length;
    const total = entry.tasks.length + entry.habits.length + entry.dailyGoals.length;
    requireValid(entry.met === met && entry.total === total && entry.percentage === (total ? Math.round(met / total * 100) : null));
  }
  requireValid(state.settings && typeof state.settings.cloud === 'boolean' && typeof state.settings.coachOpen === 'boolean');
  requireValid(state.banner === null || (state.banner && validWeek(state.banner.week)
    && typeof state.banner.simulated === 'boolean' && Number.isInteger(state.banner.percentage)
    && state.banner.percentage >= 0 && state.banner.percentage <= 100));
  state.history.sort((first, second) => first.week.localeCompare(second.week));
  return state;
}

export function scheduled(item, day) {
  if (paused(item, day)) return false;
  const rule = (item.schedules || []).filter(entry => entry.from <= day).at(-1);
  if (!rule || rule.mode === 'daily') return true;
  if (rule.mode === 'alternate') return daysSince(rule.from, day) % 2 === 0;
  return rule.days.includes(fromKey(day).getDay());
}

export function restartOn(item, day, today = dateKey()) {
  if (!validDate(day) || day > today) throw new Error('Choose today or a past date.');
  const starts = [...new Set([...(item.previousStarts || []), item.start, day])].sort();
  item.start = starts.pop();
  item.previousStarts = starts;
}

export function streakBest(item, today = dateKey()) {
  const dates = [...(item.previousStarts || []), item.start, today];
  return Math.max(...dates.slice(1).map((end, index) => daysSince(dates[index], end)));
}

export function todayItems(state, day) {
  return state.items.filter(item => !paused(item, day) && (item.pinned || (item.type === 'timer' && item.endsAt !== null) ||
    (item.type === 'goal' && goalDue(item, day)) ||
    (item.due && item.due <= day && (!(item.checked || item.finished) || item.due === day))));
}

function refreshScore(entry) {
  entry.total = entry.tasks.length + entry.habits.length + entry.dailyGoals.length;
  entry.met = entry.tasks.filter(task => task.checked).length
    + [...entry.habits, ...entry.dailyGoals].filter(record => record.met).length;
  entry.percentage = entry.total ? Math.round(entry.met / entry.total * 100) : null;
}

function recordAmount(state, item, day, amount, today) {
  if (paused(item, day)) throw new Error('This item was paused on that date.');
  const week = monday(day);
  let snapshot = state.history.find(entry => entry.week === week && !entry.simulated);
  if (!snapshot && week < state.week) {
    snapshot = { week, simulated: false, archivedAt: new Date().toISOString(), tasks: [], habits: [], dailyGoals: [] };
    refreshScore(snapshot);
    state.history.push(snapshot);
    state.history.sort((a, b) => a.week.localeCompare(b.week));
  }
  let record = item;
  if (week !== monday(today) && snapshot) {
    record = snapshot.habits.find(entry => entry.id === item.id);
    if (!record) {
      record = { id: item.id, title: item.title, type: item.type, count: 0, target: item.target };
      snapshot.habits.push(record);
    }
  }
  if (!validCount(record.count + amount)) throw new Error('That change would put a tally outside its allowed range.');
  record.count += amount;
  if (record !== item) {
    record.met = meets(record);
    refreshScore(snapshot);
    if (state.banner?.week === snapshot.week && !state.banner.simulated) state.banner.percentage = snapshot.percentage;
  }
}

// Work on a draft so one invalid target cannot partially record an activity.
export function logActivity(state, id, day, amount, note = '', today = dateKey()) {
  if (!validDate(day) || day > today || !Number.isInteger(amount) || Math.abs(amount) > MAX_COUNT) {
    throw new Error('Choose a valid date and whole-number amount.');
  }
  const draft = structuredClone(state);
  const item = draft.items.find(candidate => candidate.id === id);
  if (!item) throw new Error('This item is no longer available.');
  if (amount && item.type === 'goal') {
    if (!item.metric) throw new Error('This goal tracks milestones, not a number. Check off a milestone instead.');
    if (paused(item, day)) throw new Error('This goal was paused on that date.');
    if (!validCount(item.metric.count + amount)) throw new Error('That change would put the total outside its allowed range.');
    item.metric.count += amount;
  } else if (amount && ['minimum', 'maximum'].includes(item.type)) {
    recordAmount(draft, item, day, amount, today);
  } else if (amount && item.type === 'since') restartOn(item, day, today);
  if (note.trim()) (item.notes ||= []).push({ day, text: note.trim().slice(0, 1000) });
  Object.assign(state, draft);
}

export function paused(item, day) {
  return (item.pauses || []).some(range => range.from <= day && day < range.until);
}

export function pauseUntil(item, today, until) {
  item.pauses = (item.pauses || []).filter(range => range.from < today).map(range =>
    ({ from: range.from, until: range.until > today ? today : range.until }));
  if (until && until > today) item.pauses.push({ from: today, until });
}

export function millisecondsLeft(item, now = Date.now()) {
  return item.endsAt === null ? item.remaining : Math.min(item.duration, item.endsAt - now);
}

export function configureTimer(item, mode, minutes, now = Date.now()) {
  const duration = minutes * 60000;
  if (duration === item.duration && mode === item.timerMode) return;
  if (!['minimum', 'maximum'].includes(mode) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('Invalid time target.');
  const elapsed = item.duration - millisecondsLeft(item, now);
  item.timerMode = mode;
  item.duration = duration;
  item.remaining = duration - elapsed;
  if (item.endsAt !== null) item.endsAt = now + item.remaining;
  item.finished = mode === 'minimum' && item.remaining <= 0 ? dateKey(new Date(now)) : null;
}

export function controlTimer(item, action, now = Date.now()) {
  if (item.type !== 'timer') return;
  if (action === 'start' && item.endsAt === null) item.endsAt = now + item.remaining;
  if (action === 'pause' && item.endsAt !== null) {
    item.remaining = millisecondsLeft(item, now);
    if (item.timerMode !== 'maximum' && item.remaining <= 0 && !item.finished) item.finished = dateKey(new Date(item.endsAt));
    item.endsAt = null;
  }
  if (action === 'reset') {
    item.remaining = item.duration;
    item.endsAt = null;
    item.finished = null;
  }
}

export function archiveItem(state, item, day) {
  if (item.type === 'timer') controlTimer(item, 'pause');
  item.archivedOn = day;
  (state.archived ||= []).push(item);
  removeItem(state, item, day);
}

export function restoreItem(state, id, day) {
  const item = state.archived?.find(candidate => candidate.id === id);
  if (!item || state.items.length >= MAX_ITEMS) return false;
  if (item.type === 'goal') {
    if (item.archivedOn < day) (item.pauses ||= []).push({ from: item.archivedOn, until: day });
  } else if (monday(item.archivedOn) < monday(day)) {
    if (item.type === 'minimum' || item.type === 'maximum') item.count = 0;
    if (item.type === 'task' && item.recurring) {
      item.checked = false;
      for (const step of item.steps || []) step.done = false;
    }
  }
  delete item.archivedOn;
  state.archived = state.archived.filter(candidate => candidate.id !== id);
  state.items.push(item);
  return true;
}
