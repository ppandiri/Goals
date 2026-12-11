// The on-device help and the online coach use the same control names and instructions.
export const guide = [
  ['Start a reading timer', 'timer timers countdown read reading study hour hours lock screen background pause resume', 'Open This Week → Add item and select Activity timer. Choose Time goal · at least, enter 60 minutes, and save. Tap Start when you begin reading. Locking your iPhone keeps time counting. Pause freezes the total, Resume continues it, and Reset clears it.'],
  ['Set a time limit', 'timer timers maximum cap at most scrolling overtime', 'Under This Week, tap Add item and select Activity timer and choose Time limit · at most. Enter your limit in minutes. Exactly at the limit counts as within it. The timer keeps measuring overtime until you pause or reset it.'],
  ['Get reminders', 'notification notifications ring alarm sound alerts remind push reminder offline', 'Edit an item → Planning options and set a reminder. It appears in Today. Open Settings → Notifications from your iPhone Home Screen. Enable timer, due-task, or item-reminder alerts and send a test notification. Due alerts default to 9 AM local time. Delivery needs an internet connection.'],
  ['Track days since an event', 'streak days since no contact smoking relapse restart personal best', 'Open This Week → Add item, select Days since, and choose the last event date. That date is day zero. Restart records a new start today. For an earlier restart, open the item title → Check-ins and notes and choose the date.'],
  ['Create a weekly task', 'tasks recurring weekly one off checkbox monday', 'Open This Week → Add item and select Weekly task. Choose One-off or Recurring weekly. On Monday, completed one-offs clear, unfinished one-offs carry over, and recurring tasks become unchecked.'],
  ['Keep a checklist or add subtasks', 'checklist deadline due date subtasks steps persistent checkbox', 'Use This Week → Add item → Checklist task for a task that stays until you delete or archive it. In Planning options, set a due date or enter one subtask per line. Tap the task title to check off individual steps.'],
  ['Set a weekly habit or boundary', 'habits habit tally boundary boundaries limit maximum minimum frequency good deeds', 'Tap Add item in This Week. Choose At least for a weekly minimum or At most for a weekly limit. Use + and − to log occurrences. At the exact limit, the count turns amber and still passes.'],
  ['Set a long-term goal', 'goals goal vision long term year quarter milestone milestones target date outcome', 'Open This Week → Add item and select Goal. Write the vision — what is true when this is done — pick a target date, and list the milestones that get you there, one per line. Check milestones off as you reach them. If the goal really is a number, such as 500 miles, add it under Number to reach.'],
  ['Check in on a goal', 'check in checkin review monthly quarterly on track at risk stalled pace behind', 'A goal asks you to review it on the cadence you chose — monthly by default. When one is due it appears in Today and in Progress with a Check in button. Say whether it is on track, at risk, or stalled, and write one line about what moved. Those notes build a record of the goal across the year.'],
  ['Record a past check-in or note', 'backdate backdated yesterday history private journal notes check-in missed forgot', 'Open Today → Log progress, choose the item and date, then enter the amount. Use zero to save a note alone. Private notes stay on the device and in backups.'],
  ['Use Today and the calendar', 'today pin pinned calendar agenda weekly view monthly view', 'Today collects due tasks, goals whose check-in or target date is close, and items you pin in Planning options. In Calendar, choose Week or Month and tap a date for its agenda.'],
  ['Review weekly progress', 'score percentage consistency progress chart reset simulate history', 'Open Progress for the last 12 completed weeks and habit streaks. To try a rollover, use Settings → End week / simulate reset. It changes current weekly counts and saves a practice snapshot. Export first if you want to restore them.'],
  ['Pause a goal', 'pause vacation break resume until', 'Edit the goal → Planning options → Pause goal until. Select the first date you want tracking to resume. Clear the date to resume today.'],
  ['Undo, archive, or restore', 'undo mistake accidental archive archived restore delete', 'Tap Undo to reverse the last change in this tab. To retire an item and keep its history, open its editor and tap Archive. Restore it from Settings → Archived items.'],
  ['Back up or move devices', 'backup back up export import transfer sync iphone device storage', 'Use Settings → Export JSON to save your items, settings, and history. On the other device, use Import JSON. Import replaces the data on that device.'],
  ['Use Coach Notes', 'coach coaching advice suggestions apply refresh offline groq', 'Open Coach Notes in This Week. Apply changes a suggested target and Add creates a suggested item. Refresh requests online advice when enabled. On-device advice and this usage guide work offline.']
];

guide.unshift(['Add a new item', 'create first empty list where add missing section', 'Tap Add item at the top of This Week and select the item type. A section appears when you add its first item.']);

export const coachGuide = guide.map(([title, , instructions]) => title + ' — ' + instructions).join('\n');

export function findGuide(question) {
  const words = [...new Set(question.toLowerCase().match(/[a-z0-9]+/g) || [])]
    .filter(word => !['a','an','the','my','i','to','how','do','does','can','is','of','it','and','in','on','for','with','what','me','use','set','get','add','up'].includes(word));
  if (!question.trim()) return guide;
  return guide.map(entry => {
    const terms = new Set((entry[0] + ' ' + entry[1]).toLowerCase().match(/[a-z0-9]+/g));
    return { entry, score: words.filter(word => terms.has(word)).length };
  }).filter(hit => hit.score).sort((a,b) => b.score - a.score).slice(0,3).map(hit => hit.entry);
}
