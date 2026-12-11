import { CADENCES, MAX_COUNT, MAX_ITEMS, TYPES, standalone, shiftDay, validCount, validDate, validIdentity, validTitle } from './tracker.js';

export function coachInput(state) {
  const items = state.items.filter(item => !standalone(item)).map(item => {
    const { id, type, title, checked, recurring, target, count, cadence, unit } = item;
    return { id, type, title, checked, recurring, target, count, cadence, unit };
  });
  const history = state.history.filter(entry => !entry.simulated || entry.week === state.week).slice(-8)
    .map(({ week, simulated, percentage, tasks, habits }) => ({ week, simulated, percentage, tasks, habits }));
  return { week: state.week, items, history };
}

export function validCoachInput(data) {
  return data && validDate(data.week) && Array.isArray(data.items) && data.items.length <= MAX_ITEMS
    && data.items.every(item => validIdentity(item) && TYPES.includes(item.type) && !standalone(item)
      && (item.type === 'task'
        ? typeof item.checked === 'boolean' && typeof item.recurring === 'boolean'
        : validCount(item.count) && validCount(item.target, item.type === 'maximum' ? 0 : 1))
      && (item.type !== 'goal' || (CADENCES.includes(item.cadence) && typeof item.unit === 'string' && item.unit.length <= 24)))
    && Array.isArray(data.history) && data.history.length <= 8 && data.history.every(entry => entry
      && validDate(entry.week) && typeof entry.simulated === 'boolean'
      && (entry.percentage === null || (Number.isInteger(entry.percentage) && entry.percentage >= 0 && entry.percentage <= 100))
      && Array.isArray(entry.tasks) && entry.tasks.length <= MAX_ITEMS
      && entry.tasks.every(task => validIdentity(task) && typeof task.checked === 'boolean')
      && Array.isArray(entry.habits) && entry.habits.length <= MAX_ITEMS
      && entry.habits.every(item => validIdentity(item) && ['minimum', 'maximum', 'goal'].includes(item.type)
        && validCount(item.count) && validCount(item.target, item.type === 'maximum' ? 0 : 1)
        && item.met === (item.type === 'maximum' ? item.count <= item.target : item.count >= item.target)));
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

export function localAdvice(input) {
  const byWeek = new Map(input.history.map(entry => [entry.week, entry]));
  const latest = byWeek.get(input.week) || byWeek.get(shiftDay(input.week, -7));
  const adjustments = [];
  if (latest) {
    for (const item of input.items) {
      if (item.type === 'task' || (item.type === 'goal' && item.cadence !== 'weekly')) continue;
      const recent = [0, 7, 14].map(offset =>
        byWeek.get(shiftDay(latest.week, -offset))?.habits.find(record =>
          record.id === item.id && record.type === item.type && record.target === item.target));
      if (recent.every(record => record?.met)) {
        const target = item.target + (item.type === 'maximum' ? -1 : 1);
        if (validCount(target)) {
          adjustments.push({ id: item.id, target, reason: 'You met this target three weeks in a row.' });
        }
      } else if (item.type === 'maximum' && recent.slice(0, 2).every(record => record?.met === false)
        && item.target < MAX_COUNT) {
        adjustments.push({
          id: item.id, target: item.target + 1,
          reason: 'You exceeded this limit two weeks in a row. Try a smaller step toward your original limit.'
        });
      }
    }
  }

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
  const suggestions = candidates.filter(item => !existing.has(item.title.toLowerCase()))
    .slice(0, input.items.length >= 7 ? 2 : 3);
  return {
    adjustments, suggestions,
    reflection: latest?.percentage != null
      ? (latest.simulated ? 'Your last simulation' : 'Last week') + ' finished at ' + latest.percentage + '%.'
      : 'A finished week gives you a baseline for adjusting your habits.'
  };
}

export function validSuggestion(item) {
  return item && validTitle(item.title) && ['task', 'minimum', 'goal'].includes(item.type)
    && (item.type === 'task' || validCount(item.target, 1))
    && (item.type !== 'goal' || CADENCES.includes(item.cadence))
    && validReason(item.reason);
}

export function validReason(value) {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= 220;
}
