import {
  MAX_COUNT, MAX_ITEMS, TYPES, archiveItem, checkinDue, dateKey, daysBetween, daysSince, goalComplete,
  milestoneList, shiftDay, simulateWeek, standalone, validCount, validDate, validIdentity, validTitle
} from './tracker.js';

export function coachInput(state, today = dateKey()) {
  const items = state.items.filter(item => !standalone(item)).map(item => {
    const { id, type, title, checked, recurring, target, count } = item;
    return { id, type, title, checked, recurring, target, count };
  });
  const history = state.history.filter(entry => !entry.simulated || entry.week === state.week).slice(-8)
    .map(({ week, simulated, percentage, tasks, habits }) => ({ week, simulated, percentage, tasks, habits }));
  // The plan is the set of changes the app can actually make. The model may reword them, never invent them.
  const plan = coachPlan(state, today).map(({ key, title, action }) => ({ key, title, action }));
  return { week: state.week, items, history, plan };
}

export function validPlan(plan) {
  return Array.isArray(plan) && plan.length <= 24 && plan.every(card => card
    && typeof card.key === 'string' && card.key.length <= 80
    && typeof card.title === 'string' && card.title.length <= 140
    && card.action && typeof card.action === 'object' && typeof card.action.type === 'string');
}

/* ------------------------------------------------------------------ *
 * Coach plan: concrete changes to what is already on the list.
 * Every card names one action the app can carry out in a single tap.
 * ------------------------------------------------------------------ */

const WEEK_LOOKBACK = 4;

// The archived weekly records for one item, most recent finished week first.
function weeks(state, id, count = WEEK_LOOKBACK) {
  return Array.from({ length: count }, (_, index) => shiftDay(state.week, -(index + 1) * 7))
    .map(week => state.history.find(entry => entry.week === week && !entry.simulated)
      ?.habits.find(record => record.id === id));
}

function metCount(records) {
  return records.filter(record => record?.met).length;
}

function recorded(records) {
  return records.filter(Boolean).length;
}

const quote = title => '“' + (title.length > 42 ? title.slice(0, 40).trimEnd() + '…' : title) + '”';

export function coachPlan(state, today = dateKey()) {
  const cards = [];
  const add = (rank, key, title, reason, label, action) => cards.push({ rank, key, title, reason, label, action });
  const goals = state.items.filter(item => item.type === 'goal');

  for (const item of state.items) {
    const history = weeks(state, item.id);
    const met = metCount(history);
    const seen = recorded(history);
    // Target changes are judged only on weeks run at the target it has now, so applying one settles it.
    const atTarget = history.map(record => record?.target === item.target ? record : undefined);
    const metHere = metCount(atTarget);
    const seenHere = recorded(atTarget);

    if (item.type === 'goal') {
      if (checkinDue(item, today)) {
        add(0, 'checkin/' + item.id, 'Check in on ' + quote(item.title),
          'A review is due. Say whether it is on track and write one line about what moved.',
          'Check in', { type: 'open-checkin', id: item.id });
      }
      if (!item.milestones.length) {
        add(2, 'milestones/' + item.id, 'Break ' + quote(item.title) + ' into milestones',
          'A goal with no milestones has no way to show progress. Three or four steps is enough.',
          'Add milestones', { type: 'open-editor', id: item.id });
      } else if (!item.vision.trim()) {
        add(3, 'vision/' + item.id, 'Write what done looks like for ' + quote(item.title),
          'One or two lines on what is true when this is finished. It is what you will read on the weeks you cannot be bothered.',
          'Write the vision', { type: 'open-editor', id: item.id });
      }
      if (!goalComplete(item) && daysBetween(today, item.horizon) < 0) {
        add(1, 'extend/' + item.id, 'Give ' + quote(item.title) + ' a new target date',
          'Its date has passed and it is not finished. Push it out three months rather than let it sit overdue.',
          'Push out 3 months', { type: 'extend-goal', id: item.id, horizon: shiftDay(today, 90) });
      }
      continue;
    }

    if (item.type === 'maximum') {
      // A limit you can hold is a limit you could be ending. Offer it from week one;
      // once there are weeks on record, say what they show.
      if (item.target <= 3 && (seen < 2 || met >= seen - 1)) {
        add(1, 'quit/' + item.id, 'Give ' + quote(item.title) + ' a quit date',
          seen >= 2
            ? 'You have stayed inside this limit ' + met + ' of the last ' + seen + ' weeks. A date and a few milestones turn it into something you finish instead of something you hold forever.'
            : 'A limit is something you hold forever. A target date and a few milestones make it something you finish. The weekly count becomes the first milestone instead of the whole plan.',
          'Turn into a goal', {
            type: 'convert-to-goal', id: item.id, horizon: shiftDay(today, 90),
            milestones: ['Halve the weekly limit', 'Hold the lower limit for two weeks', 'A full week at zero', 'A full month at zero']
          });
      }
      if (item.target === 0 && seen >= 2 && met === seen) {
        add(2, 'streak/' + item.id, 'Count the days on ' + quote(item.title) + ' instead',
          'You have been at zero every recorded week. A day counter rewards the streak; a limit only tells you when you slip.',
          'Turn into a day counter', { type: 'convert-to-since', id: item.id });
      }
      if (seenHere >= 2 && metHere === 0 && item.target < MAX_COUNT) {
        add(1, 'ease/' + item.id, 'Raise ' + quote(item.title) + ' to ' + (item.target + 1) + ' for now',
          'You have gone over this limit every recorded week. A limit you can actually hold beats one you ignore. Step it back down once it sticks.',
          'Set ' + (item.target + 1), { type: 'set-target', id: item.id, target: item.target + 1 });
      }
    }

    if (item.type === 'minimum') {
      if (seenHere >= 3 && metHere === seenHere && validCount(item.target + 1, 1)) {
        add(2, 'raise/' + item.id, 'Raise ' + quote(item.title) + ' to ' + (item.target + 1),
          'Met every one of the last ' + seenHere + ' recorded weeks at ' + item.target + '. One more is the next honest step.',
          'Set ' + (item.target + 1), { type: 'set-target', id: item.id, target: item.target + 1 });
      }
      const smaller = Math.max(1, Math.floor(item.target / 2));
      if (seenHere >= 2 && metHere === 0 && item.target > 1) {
        add(1, 'shrink/' + item.id, 'Drop ' + quote(item.title) + ' to ' + smaller,
          'Missed every recorded week at ' + item.target + '. Shrink it until you hit it, then build back up.',
          'Set ' + smaller, { type: 'set-target', id: item.id, target: smaller });
      }
      if (seen >= 3 && met === 0 && item.count === 0) {
        add(3, 'archive/' + item.id, 'Archive ' + quote(item.title) + ' for now',
          'Nothing logged in weeks. Archiving clears the list without losing it; restore it from Settings whenever you want.',
          'Archive', { type: 'archive', id: item.id });
      }
    }

    if (item.type === 'task' && !item.checked && !item.recurring && !item.pinned
      && item.created && daysSince(item.created, today) >= 14) {
      add(3, 'pin/' + item.id, 'Pin ' + quote(item.title) + ' to Today',
        'It has been carried for ' + Math.round(daysSince(item.created, today)) + ' days. Put it where you will see it, or decide to drop it.',
        'Pin to Today', { type: 'pin', id: item.id });
    }

    // A reminder is the cheapest fix for something you keep forgetting.
    if (!item.reminder && !standalone(item) && seen >= 2 && met === 0) {
      add(2, 'remind/' + item.id, 'Set an evening reminder for ' + quote(item.title),
        'No reminder is set and it has been missed every recorded week. A nudge at 8pm costs nothing.',
        'Remind at 8pm', { type: 'add-reminder', id: item.id, time: '20:00', weekday: -1 });
    }
  }

  if (!goals.length && state.items.length) {
    add(2, 'first-goal', 'Set one long-term goal',
      'Everything on your list is weekly. One goal with a target date gives the weeks something to add up to.',
      'Add a goal', { type: 'open-editor', id: null });
  }
  // Nearly every other note needs a finished week to stand on.
  if (state.items.some(item => !standalone(item)) && !state.history.some(entry => !entry.simulated)) {
    add(2, 'first-week', 'Finish a week to unlock the rest',
      'No week has closed yet, so the coach is reading a blank page. Ending one now saves a snapshot, draws your first consistency bar, and resets the weekly tallies.',
      'End the week', { type: 'simulate-week' });
  }

  // One note per item, so a struggling habit does not take over the whole panel.
  const best = new Map();
  for (const card of cards.sort((first, second) => first.rank - second.rank || first.key.localeCompare(second.key))) {
    if (state.items.length >= MAX_ITEMS && card.action.type === 'open-editor' && !card.action.id) continue;
    const owner = card.action.id ?? card.key;
    if (!best.has(owner)) best.set(owner, card);
  }
  return [...best.values()].sort((first, second) => first.rank - second.rank || first.key.localeCompare(second.key));
}

export const UI_ACTIONS = ['open-checkin', 'open-editor'];
export const CONFIRM_ACTIONS = { 'simulate-week': 'Save a practice snapshot and reset weekly tallies and tasks now?' };

// Carry out one coach action. The caller re-derives the plan first, so the action is always current.
export function applyCoachAction(state, action, today = dateKey()) {
  const item = action.id ? state.items.find(candidate => candidate.id === action.id) : null;
  if (action.id && !item) throw new Error('This item is no longer available.');
  if (action.type === 'set-target') {
    if (!validCount(action.target, item.type === 'maximum' ? 0 : 1)) throw new Error('That target is out of range.');
    item.target = action.target;
    return item.title + ' target set to ' + action.target + '.';
  }
  if (action.type === 'add-reminder') {
    item.reminder = { time: action.time, weekday: action.weekday };
    return 'Reminder set for ' + item.title + ' at ' + action.time + '.';
  }
  if (action.type === 'pin') {
    item.pinned = true;
    return item.title + ' pinned to Today.';
  }
  if (action.type === 'archive') {
    archiveItem(state, item, today);
    return item.title + ' archived. Restore it in Settings.';
  }
  if (action.type === 'extend-goal') {
    if (!validDate(action.horizon) || action.horizon < item.started) throw new Error('That date is out of range.');
    item.horizon = action.horizon;
    return item.title + ' now runs to ' + action.horizon + '.';
  }
  if (action.type === 'convert-to-goal') {
    convertToGoal(item, today, action.horizon, action.milestones);
    return item.title + ' is now a long-term goal. Open it to write the vision.';
  }
  if (action.type === 'convert-to-since') {
    convertToSince(item, today);
    return item.title + ' is now a day counter, starting today.';
  }
  if (action.type === 'simulate-week') {
    simulateWeek(state, today);
    return 'Week snapshot saved. Weekly tallies are reset.';
  }
  throw new Error('That note cannot be applied.');
}

const TALLY_FIELDS = ['target', 'count', 'cadence', 'unit', 'period', 'results', 'schedules', 'activity', 'recurring', 'checked', 'steps'];

export function convertToGoal(item, today, horizon, milestones) {
  if (!validDate(horizon) || horizon < today) throw new Error('Choose a target date today or later.');
  item.type = 'goal';
  item.vision = '';
  item.started = today;
  item.horizon = horizon;
  item.milestones = milestoneList(milestones);
  item.metric = null;
  item.review = 'monthly';
  item.checkins = [];
  for (const field of TALLY_FIELDS) delete item[field];
}

export function convertToSince(item, today) {
  item.type = 'since';
  item.start = today;
  for (const field of [...TALLY_FIELDS, 'due']) delete item[field];
}

export function validCoachInput(data) {
  return data && validDate(data.week) && Array.isArray(data.items) && data.items.length <= MAX_ITEMS
    && data.items.every(item => validIdentity(item) && TYPES.includes(item.type) && !standalone(item)
      && (item.type === 'task'
        ? typeof item.checked === 'boolean' && typeof item.recurring === 'boolean'
        : validCount(item.count) && validCount(item.target, item.type === 'maximum' ? 0 : 1)))
    && Array.isArray(data.history) && data.history.length <= 8 && data.history.every(entry => entry
      && validDate(entry.week) && typeof entry.simulated === 'boolean'
      && (entry.percentage === null || (Number.isInteger(entry.percentage) && entry.percentage >= 0 && entry.percentage <= 100))
      && Array.isArray(entry.tasks) && entry.tasks.length <= MAX_ITEMS
      && entry.tasks.every(task => validIdentity(task) && typeof task.checked === 'boolean')
      && Array.isArray(entry.habits) && entry.habits.length <= MAX_ITEMS
      && entry.habits.every(item => validIdentity(item) && ['minimum', 'maximum', 'goal'].includes(item.type)
        && validCount(item.count) && validCount(item.target, item.type === 'maximum' ? 0 : 1)
        && item.met === (item.type === 'maximum' ? item.count <= item.target : item.count >= item.target)))
    && validPlan(data.plan ?? []);
}

const THEMES = [
  {
    pattern: /walk|run|gym|lift|exercise|stretch|workout|cycle/i,
    suggestions: [
      { type: 'task', title: 'Put workout time on the calendar', reason: 'Pick a time that fits around the rest of your week.' },
      { type: 'minimum', title: 'Take a 10-minute walk', target: 1, reason: 'Keep a short option for a busy day.' }
    ]
  },
  {
    pattern: /study|read|write|learn|class|exam|book|homework/i,
    suggestions: [
      { type: 'task', title: 'Set aside one focused study block', reason: 'Choose the first thing to work on before you start.' },
      { type: 'minimum', title: 'Review notes for 10 minutes', target: 1, reason: 'A short review gives you a clear starting point.' }
    ]
  },
  {
    pattern: /friend|family|deed|help|volunteer|call|text/i,
    suggestions: [
      { type: 'task', title: 'Check in with someone this week', reason: 'Choose one person and send a short message.' },
      { type: 'task', title: 'Pick one small way to help someone', reason: 'Keep it small enough to fit into the week you have.' }
    ]
  },
  {
    pattern: /fridge|dishes|clean|chore|laundry|tidy|room|home/i,
    suggestions: [
      { type: 'task', title: 'Reset one small area at home', reason: 'Choose a single shelf, counter, or drawer.' },
      { type: 'task', title: 'Put supplies out for the next chore', reason: 'Make it easier to start when you have a few minutes.' }
    ]
  }
];

// Target changes now come from coachPlan, which can act on them. This covers the rest: a
// grounded reflection and a few new items worth adding.
export function localAdvice(input) {
  const byWeek = new Map(input.history.map(entry => [entry.week, entry]));
  const latest = byWeek.get(input.week) || byWeek.get(shiftDay(input.week, -7));
  const candidates = [];
  for (const boundary of input.items.filter(item => item.type === 'maximum').slice(0, 1)) {
    candidates.push({
      type: 'task', title: ('Plan an alternative for “' + boundary.title.slice(0, 56) + '”'),
      reason: 'Decide ahead of time what you’ll do when you’re close to the limit.'
    });
  }
  const titles = input.items.map(item => item.title).join(' ');
  for (const theme of THEMES) {
    if (theme.pattern.test(titles)) candidates.push(...theme.suggestions);
  }
  candidates.push(
    { type: 'task', title: 'Review next week’s list on Sunday', reason: 'Keep the items you can realistically fit into the week.' },
    { type: 'task', title: 'Give one unfinished task a 10-minute slot', reason: 'Set a start time and make the first step small.' },
    { type: 'task', title: 'Choose one thing to finish first', reason: 'Pick the task that would make the rest of the week easier.' },
    { type: 'task', title: 'Prepare for one recurring task', reason: 'Put what you need where you’ll see it.' }
  );
  const existing = new Set(input.items.map(item => item.title.toLowerCase()));
  const suggestions = candidates.filter(item => !existing.has(item.title.toLowerCase()));
  return {
    suggestions,
    reflection: latest?.percentage != null
      ? (latest.simulated ? 'Your last simulation' : 'Last week') + ' finished at ' + latest.percentage + '%.'
      : 'A finished week gives you a baseline for adjusting your habits.'
  };
}

export function validSuggestion(item) {
  return item && validTitle(item.title) && ['task', 'minimum'].includes(item.type)
    && (item.type === 'task' || validCount(item.target, 1))
    && validReason(item.reason);
}

export function validReason(value) {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= 220;
}
