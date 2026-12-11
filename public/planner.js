import { dateKey, shiftDay } from './tracker.js';

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function reminderToday(item, day) {
  if (!item.reminder || item.checked || item.finished) return false;
  const weekday = new Date(day + 'T12:00:00').getDay();
  return item.reminder.weekday === -1 || item.reminder.weekday === weekday;
}

export function calendarFile(item, now = new Date()) {
  const { time, weekday } = item.reminder;
  let day = dateKey(now);
  if (new Date(day + 'T' + time) < now) day = shiftDay(day, 1);
  while (weekday !== -1 && new Date(day + 'T12:00:00').getDay() !== weekday) day = shiftDay(day, 1);
  const escape = text => text.replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll(',', '\\,').replace(/\r\n|\r|\n/g, '\\n');
  const lines = [
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Weekly//Reminders//EN','BEGIN:VEVENT',
    'UID:' + item.id + '@weekly.local','DTSTAMP:' + now.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z',
    'DTSTART:' + day.replaceAll('-', '') + 'T' + time.replace(':', '') + '00',
    'DURATION:PT5M','SUMMARY:' + escape(item.title),
    weekday === -1 ? 'RRULE:FREQ=DAILY' : 'RRULE:FREQ=WEEKLY;BYDAY=' + ['SU','MO','TU','WE','TH','FR','SA'][weekday],
    'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:' + escape(item.title),'TRIGGER:PT0S','END:VALARM','END:VEVENT','END:VCALENDAR'
  ];
  const encoder = new TextEncoder();
  const folded = lines.map(line => {
    let result = '', bytes = 0;
    for (const character of line) {
      const length = encoder.encode(character).length;
      if (bytes + length > 75) { result += '\r\n '; bytes = 1; }
      result += character;
      bytes += length;
    }
    return result;
  });
  return folded.join('\r\n') + '\r\n';
}
