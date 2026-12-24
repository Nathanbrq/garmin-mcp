# garmin-mcp

**English** | [Français](README.fr.md)

A personal MCP connector to talk about your training with Claude.

`Claude -> your Cloudflare Worker -> Intervals.icu -> Garmin / MyWhoosh`

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Nathanbrq/garmin-mcp)

Everyone deploys **their own copy**, with their own keys. No data goes through the author.

## What it does
- Read: profile, activities and their intervals, wellness (sleep, HRV, training load), best paces and power, calendar.
- Write: create, replace and delete workouts (run, bike, swim, strength) and races (priority A, B, C, triathlon included).

- Also: move workouts, log effort and soreness, mark days off, update thresholds (on your approval).

## Requirements
- An [Intervals.icu](https://intervals.icu) account linked to Garmin Connect (in Settings, enable
  activity and wellness import, and tick **Upload planned workouts**).
- Cloudflare and GitHub (or GitLab) accounts.
- A Claude account that can add a custom connector.

## Setup
1. In Intervals.icu, connect Garmin in **Settings** (see Requirements), then open **Developer Settings** at the
   bottom of that page and copy your API key and athlete ID.
2. Click **Deploy to Cloudflare** and fill in:
   | Secret | Value |
   |---|---|
   | `INTERVALS_API_KEY` | your API key |
   | `INTERVALS_ATHLETE_ID` | your athlete ID |
   | `MCP_PASSWORD` | a random password you make up (20 characters minimum) |

   Keep the suggested names, choose **Create new** for the KV namespace, and keep your password: you will need it in step 5.
   The Worker address is shown in the Cloudflare dashboard after deployment. Add `/mcp` at the end.
3. Leave **Cloudflare Access disabled** (it would block Claude).
4. In Claude: Settings > Connectors > Add custom connector:
   `https://<worker-name>.<subdomain>.workers.dev/mcp` (OAuth, automatic client registration).
5. Click **Connect** and enter `MCP_PASSWORD`.

**MyWhoosh**: connect it to Intervals.icu; bike workouts show up in its calendar.

## Troubleshooting
| Problem | Fix |
|---|---|
| Claude cannot connect | check that the address ends with `/mcp` and that Cloudflare Access is disabled |
| New tools do not appear after an update | disconnect and reconnect the connector, then start a new conversation |
| Last night's sleep is missing | open the Garmin Connect app to sync your watch |
| Workouts do not reach the watch | tick **Upload planned workouts** in Intervals.icu |
| An activity has little detail or cannot be edited | activities imported through Strava are limited: import them from Garmin directly |

## Security
- No secrets in the code: they stay in Cloudflare. Never commit `.dev.vars`.
- Only `claude.ai` and `claude.com` can receive a token.
- 5 wrong passwords block the IP address for 15 minutes (approximate limit).
- The API key gives access to your whole Intervals.icu account. To cut off access, regenerate it.

## Example prompts

### Daily briefing (Monday to Saturday)
In Claude, ask to create a scheduled task (for example every day at 7:30, with your time zone) and paste this.
Replace the parts in [brackets]. The connector must be enabled for the task.

```text
You are my [triathlon] coach. Send me my morning briefing, short and readable on a phone.

Source: my Garmin connector (Intervals.icu). If it is unavailable or returns an error, say so and never make up data.

Read current values every time, without assuming any: weight (latest wellness entry, otherwise profile), FTP
(profile), running level (best paces over the last 90 days), races and goals (calendar, next 12 months),
wellness over the last 14 days, activities over the last 7 days, planned workouts from yesterday to 2 days ahead.

My sleep goal: at least [7] hours. My constraints: [e.g. no lunchtime run on some weeks].

1. Status: last night's sleep, HRV and resting HR against my 14-day median, fitness (ctl), fatigue (atl).
   One-line verdict: green, amber or red. If last night has not synced yet, say so. Ignore obvious outliers.
2. Yesterday: planned versus done.
3. Today's workout(s) with targets, or say there is none.
4. If sleep is under 6 h, HRV clearly below the median, resting HR up 5 bpm or fatigue far above fitness,
   suggest a lighter version. NEVER change the calendar without my approval.
5. Today's fueling and hydration around the workouts.
6. If recent results show that a threshold (FTP, threshold pace or heart rate) should go up or down, propose the new
value and why; change it only after my approval.

End by asking whether I have any pain or discomfort, and offer to log my answer. This is not medical advice.
```

### Weekly review (Sunday)
Create a second scheduled task, for example every Sunday at 9:00.

```text
You are my [triathlon] coach. Send me my weekly review, short and readable on a phone.

Source: my Garmin connector (Intervals.icu). If it is unavailable or returns an error, say so and never make up data.
Read current values every time: thresholds, races and goals, wellness of the last 14 days, activities and planned
workouts from last Monday to today, planned workouts of next week.

1. Status today: sleep, HRV, resting HR, fitness (ctl), fatigue (atl). Verdict: green, amber or red.
2. Week in review: volume and load per sport, planned versus done, average sleep (goal [7] h), fatigue trend,
   one thing that went well and one to improve.
3. Next week: what is planned and the changes you suggest, given my races. My constraints: [...].
4. Thresholds: if recent results justify it, propose the new value and why.

NEVER change the calendar or a threshold without my approval. End by asking about pain or discomfort, and offer to
log my answer. This is not medical advice.
```

One-off questions work too: "How tired am I today?", "What time can I expect at my next race?",
"Plan my next week and show it to me before adding it to the calendar."

## Updating
Your copy does not update by itself. To get the latest code, open the **Actions** tab of your repository,
choose **Sync upstream** and click **Run workflow** (GitHub only). It replaces `src/`, `test/` and the
`package` files (after running the tests), so your own changes there are lost. Your `wrangler.jsonc` and secrets are kept.
If the workflow is missing, copy `.github/workflows/sync-upstream.yml` from this repository into yours.

## Development
`npm install && npm test` (end-to-end test against a fake Intervals.icu).

## Disclaimer
Personal project, not affiliated with Garmin, Intervals.icu, MyWhoosh, Cloudflare or Anthropic, provided without warranty.
AI analysis is not medical advice.

[MIT](LICENSE) license.
