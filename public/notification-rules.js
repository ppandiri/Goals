import { dateKey, shiftDay } from './tracker.js';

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
      if (item.type === 'goal' && item.count >= item.target) {
        const next = new Date(item.period + 'T12:00:00');
        if (item.cadence === 'yearly') next.setFullYear(next.getFullYear()+1);
        else if (item.cadence === 'monthly') next.setMonth(next.getMonth()+1);
        else next.setDate(next.getDate()+(item.cadence === 'weekly' ? 7 : 1));
        from = dateKey(next);
      }
      const rule = item.cadence === 'daily' ? item.schedules?.at(-1) : null;
      add('reminder', { time: item.reminder.time, weekday: item.reminder.weekday, from,
        pauseUntil: (item.pauses || []).reduce((latest, p) => p.until > latest ? p.until : latest, ''),
        schedule: rule ? { from: rule.from, mode: rule.mode, days: rule.days } : null });
    }
  }
  return rules;
}
