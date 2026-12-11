import { checkinDue, dateKey, goalComplete, monday, paused, shiftDay } from './tracker.js';
import { reminderToday } from './planner.js';

export function calendarDays(selected, mode) {
  if (mode === 'week') return Array.from({length:7}, (_, i) => shiftDay(monday(selected), i));
  const first = selected.slice(0, 7) + '-01';
  const days = [];
  for (let day = monday(first); day <= first || day.slice(0, 7) === first.slice(0, 7) || days.length % 7; day = shiftDay(day, 1)) days.push(day);
  return days;
}

export function adjacentPeriod(day, mode, direction) {
  if (mode === 'week') return shiftDay(day, direction * 7);
  const next = new Date(day.slice(0, 7) + '-01T12:00:00');
  next.setMonth(next.getMonth() + direction);
  return dateKey(next);
}

export function dayAgenda(state, day) {
  const entries = new Map();
  function add(item, text) {
    if (!entries.has(item.id)) entries.set(item.id, {id:item.id, title:item.title, labels:[]});
    entries.get(item.id).labels.push(text);
  }
  const next = shiftDay(day, 1);
  const endWeek = monday(day) !== monday(next);
  const official = state.history.find(entry => entry.week === monday(day) && !entry.simulated);
  if (official) {
    for (const item of official.dailyGoals.filter(entry => entry.day === day)) add(item, item.count + '/' + item.target);
    if (endWeek) {
      for (const task of official.tasks) add(task, task.checked ? 'Completed' : 'Unchecked');
      for (const item of official.habits) add(item, item.count + '/' + item.target);
    }
  }
  for (const item of [...state.items, ...(state.archived || [])]) {
    if (item.finished === day) add(item, 'Time goal reached');
    if (item.type === 'since' && [...(item.previousStarts || []), item.start].includes(day)) add(item, 'Streak began');
    if (item.notes?.some(note => note.day === day)) add(item, 'Check-in note');
    if ((item.created || item.started || state.week) > day || (item.archivedOn && item.archivedOn <= day) || paused(item, day)) continue;
    if (item.due === day) add(item, item.checked ? 'Completed' : 'Due');
    if (day >= state.week) {
      if (item.type === 'goal') {
        if (item.horizon === day) add(item, goalComplete(item) ? 'Goal reached' : 'Goal target date');
        if (checkinDue(item, day) === day) add(item, 'Goal check-in due');
        for (const step of item.milestones || []) if (step.doneOn === day) add(item, 'Milestone: ' + step.title);
      } else if (endWeek && ['task','minimum','maximum'].includes(item.type)) add(item, 'Weekly review');
      if (reminderToday(item, day)) add(item, item.reminder.time + ' reminder');
    }
  }
  return [...entries.values()];
}
