import { dateKey, goalComplete, shiftDay } from './tracker.js';

export const pushDefaults = { timers: true, due: true, reminders: true, dueTime: '09:00' };

// Project only the scheduling data required for delivery. Never serialize item notes.
export function notificationRules(state, prefs) {
  const rules = [];
  for (const item of state.items) {
    const add = (kind, data) => rules.push({ id: item.id, title: item.title, kind, ...data });
    if (prefs.timers && item.type === 'timer' && item.endsAt !== null) {
      add(item.timerMode === 'maximum' ? 'limit' : 'target', { at: item.endsAt });
    }
    if (prefs.due && item.due && !item.checked && !item.finished) {
      add('due', { at: new Date(item.due + 'T' + prefs.dueTime + ':00').getTime() });
    }
    if (prefs.reminders && item.reminder && !item.finished) {
      // A checked recurring task becomes eligible again on its next weekly reset.
      if (item.checked && !(item.type === 'task' && item.recurring)) continue;
      let from = item.checked ? shiftDay(state.week, 7) : '';
      if (item.type === 'minimum' && item.count >= item.target) from = shiftDay(state.week, 7);
      // A goal stops reminding once it is reached or its target date has passed.
      if (item.type === 'goal' && (goalComplete(item) || item.horizon < dateKey())) continue;
      const rule = item.type === 'goal' ? null : item.schedules?.at(-1);
      add('reminder', { time: item.reminder.time, weekday: item.reminder.weekday, from,
        pauseUntil: (item.pauses || []).reduce((latest, p) => p.until > latest ? p.until : latest, ''),
        schedule: rule ? { from: rule.from, mode: rule.mode, days: rule.days } : null });
    }
  }
  return rules;
}
