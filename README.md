# Weekly

[Open Weekly](https://weekly-ten-azure.vercel.app)

Track tasks, habits, goals, and timers. Add Weekly to your iPhone Home Screen to open it from its own icon.

## Add Weekly to your iPhone

1. Open **Safari** and go to [weekly-ten-azure.vercel.app](https://weekly-ten-azure.vercel.app). If you’re reading this in the GitHub or ChatGPT app, copy the link and paste it into Safari.
2. Tap **Share** (the square with the upward arrow). Depending on your Safari layout, you may need to tap **More (…) → Share**.
3. Scroll down and tap **Add to Home Screen**. If it’s missing, tap **Edit Actions** and add it.
4. Leave the name as **Weekly**, turn on **Open as Web App** if shown, and tap **Add**.
5. Open **Weekly** from your Home Screen once while connected to the internet. Tap **This Week → Add item** to create your first task. After this first load, you can use the tracker offline.

## Turn on notifications

On iOS 16.4 or later, open Weekly from its Home Screen icon. Tap **Settings → Notifications → Enable notifications**, choose **Allow**, then tap **Send test notification**. You can choose timer alerts, due dates, and scheduled reminders separately. If Weekly says push delivery hasn’t been configured, the site owner needs to finish the [notification service setup](docs/hosting.md#enable-iphone-push-delivery-on-vercel).

## Keep a backup

Your tracker data is saved on this device. Use **Settings → Export JSON** to keep a copy in Files. To move it to another device, open Weekly there and choose **Settings → Import JSON**.

## Tracking and reset behavior

- **Days since** counts local calendar days from a date you choose. Start today at zero, backdate a tracker, or use **Restart** to begin again today.
- **Checklist** holds standalone tasks. Checked and unchecked tasks stay on the list until deleted. Checklist tasks and day counters stay outside weekly scoring and coach requests. Both are included in backups.
- **Tasks** can be one-off or recurring. Completed one-offs are archived and removed on Monday. Unfinished one-offs carry forward. Recurring tasks reset to unchecked.
- **Weekly habits and limits** reset to zero on Monday. An “at most” boundary counts as met at its exact limit, and the tally turns amber at that point.
- **Goals** have a title, numerical target, optional unit, and reset cadence. Daily goals reset at midnight, weekly goals reset on Mondays, monthly goals reset on the first of the month, and yearly goals reset on January 1. All dates use the device's local calendar. The cadence is set when the goal is created. Open an item’s editor to enter a tally directly.
- The weekly score weights each task, weekly tally, weekly goal, and elapsed daily goal check-in equally. Monthly and yearly goals are tracked separately under **Goal progress**. The chart shows the last 12 completed calendar weeks. If the app is closed through multiple Mondays, it archives the last tracked week when opened and leaves the intervening weeks without records.
- **End week / simulate reset** saves a practice snapshot and resets weekly tasks and counts. It leaves the current calendar dates and nonweekly goal counts in place. The latest simulation for the current week can inform the coach and stays out of the official chart. Use **Export JSON** before simulating if you want to restore the current counters afterward.
- Coach adjustments require three consecutive successful weeks at the same target or, for a boundary, two consecutive misses at the same limit. The rules recommend a one-step change that you can apply from the card. Refresh requests can send tracker data to your configured provider. Disable online refresh in **Settings** to keep the data on-device.
- **Export JSON** saves your current list, goal results, weekly history, and settings. **Import JSON** validates the backup and asks before replacing current data. Store exports outside the app if you need them after clearing browser data or switching devices.
- To ship updated offline assets, increment the cache version in `public/sw.js`. Once all open instances close, the updated worker can take over.

## Today, check-ins, and reminders

- **Today** brings together scheduled daily goals, due and overdue checklist tasks, and pinned items. Open an item’s editor and expand **Planning options** to pin it, set a due date, add subtasks, or configure reminders. Tap its title on the list to check off individual subtasks or open its check-ins.
- **Days since** keeps each distinct restart date and shows your personal best. Use **Restart** for today, or open **Check-ins and notes** to record an earlier restart and an optional note. The history lists each interval separately.
- **Log progress** on Today accepts a date, a signed amount, and a private note. Enter zero for a note by itself. Backdated weekly entries update the archived score. Backdating into an untracked past week creates a snapshot for the recorded items. Personal notes stay out of coach requests and are included in JSON backups.
- **Daily schedules** support every day, selected weekdays, or alternate days beginning when you select the schedule. Schedule edits take effect on the current date. Off-schedule days are excluded from weekly scoring.
- **Linked goals** share logged quantities when their linked activity names and units match. For example, give a daily reading goal and a yearly reading goal the activity “Reading” and the unit “pages”. Logging 15 pages on either goal updates both eligible periods. An off-schedule daily goal is skipped when recording from a different linked goal. Editing the current count directly corrects an individual goal.
- **Reminders** appear on Today at the selected daily or weekly frequency. For alerts while Weekly is closed, enable **Settings → Notifications**. As an alternative, save the item, reopen its planning options, and choose **Export saved calendar reminder**. Import the .ics event into a calendar with alerts enabled. Export and import a new event when you change the reminder, and remove obsolete events in your calendar.
- The manifest provides **Add task** and **Log progress** shortcuts on devices that expose installed web app shortcut menus. Both actions are also available in Today. Older Weekly JSON backups import directly.

## Timers, calendar, and item management

- Choose **Timers → Add timer**, name the activity, and choose **Time goal · at least** or **Time limit · at most**. The clock counts down to the target, then shows extra time until paused. A minimum is met at the target. A maximum is within limit through the exact target and exceeded after it. Start and Resume accumulate wall-clock time through screen lock, app switching, and closure. Pause freezes the total and Reset clears it. Timers measure the activity you start yourself. The PWA displays the updated time when reopened. A ticking Lock Screen or Dynamic Island display requires a native iOS Live Activity. Dated timers count toward the week they are due. Older countdowns import as minimum goals, with previously finished countdowns paused at their recorded total.
- Open **Calendar → Week** or **Month**. Arrows move through periods, **Today** returns to the current date, and selecting a day opens its agenda. The calendar shows dated tasks, timer completions, scheduled goals, reminders, weekly reviews, and archived weekly results. Unscheduled checklist items stay in the checklist.
- **Undo** restores the state immediately before the last change in the current tab. It also reverses a linked log across multiple goals. Reloading, replacing a backup, or a conflicting saved change clears the available undo.
- In a goal’s **Planning options**, set **Pause goal until**. The date you pick is the first active day. Paused days are excluded from daily scoring and reminders. A partially paused weekly goal is excluded from the weekly score unless its target was met. Monthly and yearly goals retain their normal calendar periods.
- Use **Archive** in the item editor to keep its data, notes, and streak history. **Settings → Archived items** lets you inspect and restore it. Archiving a running timer pauses it.

**App help:** Open **This Week → Coach Notes → How to use Weekly** to search or browse instructions. Help searches stay on-device. The online coach receives the same guide when generating suggestions.
