# Hosting Weekly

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
