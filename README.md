# garmin-mcp

**English** | [Français](README.fr.md)

A personal MCP connector to talk about your training with Claude.

`Claude -> your Cloudflare Worker -> Intervals.icu -> Garmin / MyWhoosh`

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Nathanbrq/garmin-mcp)

Everyone deploys **their own copy**, with their own keys. No data goes through the author.

## What it does
- Read: profile, activities, wellness (sleep, HRV, training load), best paces and power, calendar.
- Write: create, replace and delete workouts (run, bike, swim, strength) and races (priority A, B, C, triathlon included).

## Requirements
- An [Intervals.icu](https://intervals.icu) account linked to Garmin Connect (in Settings, enable
  activity and wellness import, and tick **Upload planned workouts**).
- Cloudflare and GitHub (or GitLab) accounts.
- A Claude account that can add a custom connector.

## Setup
1. In Intervals.icu, Settings > **Developer Settings**: copy your API key and athlete ID.
2. Click **Deploy to Cloudflare** and fill in:
   | Secret | Value |
   |---|---|
   | `INTERVALS_API_KEY` | your API key |
   | `INTERVALS_ATHLETE_ID` | your athlete ID |
   | `MCP_PASSWORD` | a random password you make up (20 characters minimum) |
3. Leave **Cloudflare Access disabled** (it would block Claude).
4. In Claude: Settings > Connectors > Add custom connector:
   `https://<worker-name>.<subdomain>.workers.dev/mcp` (OAuth, automatic client registration).
5. Click **Connect** and enter `MCP_PASSWORD`.

**MyWhoosh**: connect it to Intervals.icu; bike workouts show up in its calendar.

## Security
- No secrets in the code: they stay in Cloudflare. Never commit `.dev.vars`.
- Only `claude.ai` and `claude.com` can receive a token.
- 5 wrong passwords block the IP address for 15 minutes (approximate limit).
- The API key gives access to your whole Intervals.icu account. To cut off access, regenerate it.

## Updating
Your copy does not update by itself. To get the latest code, open the **Actions** tab of your repository,
choose **Sync upstream** and click **Run workflow** (GitHub only). It replaces `src/`, `test/` and the
`package` files, so your own changes there are lost. Your `wrangler.jsonc` and secrets are kept.
If the workflow is missing, copy `.github/workflows/sync-upstream.yml` from this repository into yours.

## Development
`npm install && npm test` (end-to-end test against a fake Intervals.icu).

## Disclaimer
Personal project, not affiliated with Garmin, Intervals.icu, MyWhoosh, Cloudflare or Anthropic, provided without warranty.
AI analysis is not medical advice.

[MIT](LICENSE) license.
