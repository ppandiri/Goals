# Weekly

Weekly is an installable checklist for weekly tasks, habits, boundaries, and personal goals. The frontend uses plain HTML, CSS, and JavaScript. The online coach and optional iPhone Web Push service share a single Vercel function.

## Project structure

```text
weekly/
├── .gitignore
├── README.md
├── package.json
├── vercel.json
├── api/
│   └── coach.js
├── server/
│   └── notifications.js
└── public/
    ├── index.html
    ├── styles.css
    ├── app.js
    ├── calendar.js
    ├── notification-rules.js
    ├── notifications.js
    ├── planner.js
    ├── tracker.js
    ├── app-guide.js
    ├── coach-rules.js
    ├── manifest.json
    ├── sw.js
    └── icons/
        ├── apple-touch-icon.png
        ├── icon-192.png
        └── icon-512.png
```

## Deploy to Vercel

1. Unzip the project and push the contents of the `weekly` folder to a Git repository. The repository root should contain both `api/` and `public/`. If you committed the enclosing folder as part of another repository, select `weekly` as the Vercel Root Directory.
2. In Vercel, choose **Add New → Project**, import the repository, and set the Framework Preset to **Other**. The supplied configuration serves `public/`, enables `/api/coach`, and requires no build command. Leave the build and output settings to the supplied configuration.
3. Click **Deploy**. Open the deployment URL to use the tracker immediately with on-device coaching.
4. To enable online coaching, sign in to GroqCloud and create a key under [API Keys](https://console.groq.com/keys). The free plan has usage limits, which Groq lists in its [rate limits documentation](https://console.groq.com/docs/rate-limits).
5. In your Vercel project, open **Settings → Environment Variables**. Add **`COACH_API_KEY`** with the Groq key as the value. Select **Production**, and select **Preview** if you also want coaching on preview deployments. Save the variable.
6. Open **Deployments**, pick the latest deployment, and choose **Redeploy**. Add an item, then tap refresh in **Coach Notes**. A successful provider reply shows **Online coaching**. On-device notes remain available if the key is missing, a request fails, or the device is offline.

You can also deploy from inside the project directory using `npx vercel --prod`. Use a Vercel preview deployment to test the online function before deploying to Production. For frontend-only testing, run `python3 -m http.server 8080 --directory public` and open `http://localhost:8080`.

The default model is Groq's open-weight `openai/gpt-oss-120b`. Groq [retired Llama 3.3 70B on its free and developer tiers](https://console.groq.com/docs/deprecations), so the default uses its recommended replacement. To use another OpenAI-compatible provider, set `COACH_API_URL` to its full chat-completions URL and `COACH_MODEL` to a model that supports JSON object mode. For OpenRouter use `https://openrouter.ai/api/v1/chat/completions`, an OpenRouter key, and a supported open-weight model ID. The API key stays on the server. For a shared deployment, use deployment protection or configure request rate limits before enabling an online provider to protect your quota.

## Install on an iPhone

1. Open your HTTPS deployment in Safari.
2. Open Safari's **Share** menu and choose **Add to Home Screen**. Enable **Open as Web App** if shown, then tap **Add**.
3. Launch Weekly from the Home Screen once while connected to install the offline app files. After that, you can open it offline, track progress, export a backup, and refresh on-device Coach Notes. These features depend on the device retaining the site's data.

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

## Enable iPhone push delivery on Vercel

The app can send a Lock Screen notification for a timer goal or limit, a task with a due date, or an item with an explicit reminder. Push is opt-in per iPhone. The tracking app works independently of this setup.

1. Create an [Upstash Redis database](https://upstash.com/docs/redis/features/restapi). Copy its REST URL and read/write token into the Vercel Production environment as **UPSTASH_REDIS_REST_URL** and **UPSTASH_REDIS_REST_TOKEN**.
2. From the project directory run `npm install`, then `npx web-push generate-vapid-keys`. Set **VAPID_PUBLIC_KEY** and **VAPID_PRIVATE_KEY** in Vercel to the generated values. Set **VAPID_SUBJECT** to a monitored address, e.g. `mailto:you@example.com`. Keep the same key pair across deployments.
3. Generate a random scheduler secret with `openssl rand -hex 32`. Set **PUSH_DISPATCH_SECRET** to the output in Vercel. Redeploy. The existing function serves the public route `/api/notifications` through a Vercel rewrite.
4. Set up one server-side job that sends an HTTPS **POST** every minute to `https://YOUR-PRODUCTION-DOMAIN/api/notifications` with header `Authorization: Bearer YOUR_DISPATCH_SECRET`. Use the stable production domain. One option is [Upstash QStash](https://upstash.com/docs/qstash/api-reference/schedules/create-a-schedule). With `QSTASH_TOKEN`, `PUSH_DISPATCH_SECRET`, and `WEEKLY_ORIGIN` (the production origin without a trailing slash) set in your shell, create the schedule once:
   
   ```sh
   curl --fail-with-body -X POST "https://qstash.upstash.io/v2/schedules/${WEEKLY_ORIGIN}/api/notifications" \
     -H "Authorization: Bearer ${QSTASH_TOKEN}" \
     -H 'Upstash-Cron: * * * * *' \
     -H 'Upstash-Schedule-Id: weekly-push-production' \
     -H 'Upstash-Method: POST' \
     -H "Upstash-Forward-Authorization: Bearer ${PUSH_DISPATCH_SECRET}"
   ```

   Use a scheduler plan that supports roughly 1,440 calls per day; compare its quota before enabling it. The scheduler must be able to reach the production endpoint. An authorized dispatch returns JSON with a `processed` count, including zero when nothing is due.
5. On iOS 16.4 or later, add the production URL to your Home Screen, launch Weekly from its icon, open **Settings → Notifications → Enable notifications**, and tap **Allow**. Use **Send test notification** to check immediate delivery. To also check the scheduler, create a one-minute timer, start it while online, and lock the phone. Allow for the next dispatch tick. iOS notification and Focus settings govern presentation and sound.

### What gets scheduled

- **Timer targets and limits** alert once when the running timer reaches its threshold. A synced pause, reset, archive, or deletion removes the pending alert. Resuming schedules the remaining time. Changing the target reschedules it. A delivered alert cannot be recalled.
- **Due tasks** alert once on their due date, at **9:00 AM local time** by default. Change the time under Notifications. A newly scheduled task already due today is eligible on the next check. Completing, deleting, or archiving a task removes its pending alert after sync.
- **Scheduled item reminders** follow each item's selected time and weekday, the device's last synced time zone, goal pauses, and daily goal schedules. Enable these in the item's **Planning options**. Completed goals skip the rest of their current period. Undated tasks and items without reminders generate no extra nudges.
- Choose the categories independently. Tap an alert to open its item. Imported backups restore the items; notification permission and subscription credentials stay on the receiving device.
- Start, pause, and edit while online for immediate schedule updates. Offline changes sync when Weekly is reopened or reconnects. Previously scheduled alerts may still arrive in the meantime. Alerts are checked once per minute, retry briefly on delivery failure, and skip occurrences more than 15 minutes late. They are standard notifications, not exact alarms.
- The notification service stores the device subscription, titles and scheduling fields for enabled alerts in Redis. Private notes and tracker history are excluded. Turn off notifications in Weekly while online to remove the device schedule. Expired Apple subscriptions are removed on delivery failure.
