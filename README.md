# VibeCleared launch check — GitHub Action

Check your **live** site the way a stranger sees it, on every deploy, and fail the build on serious findings:
leaked API keys, open Supabase/Firebase data, AI endpoints anyone can call, payments in test mode,
EU rules (AI Act, accessibility, GDPR), speed and SEO. Built for apps made with Lovable, Bolt, Replit, Cursor and Claude Code.

No account needed. The free scan gives the Launch Score and the list of findings;
evidence, fixes and AI fix prompts are in the [full report](https://vibecleared.com).

## Quick start

```yaml
# .github/workflows/launch-check.yml
name: Launch check
on:
  push:
    branches: [main]
  workflow_dispatch:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: vibecleared/launch-check-action@v1
        with:
          url: https://your-app.com
          fail-on: high        # critical | high | medium | low | none
```

Run it **after** your deploy (for example `needs: deploy`, or on the `deployment_status` event for Vercel/Netlify previews):

```yaml
on: deployment_status
jobs:
  check:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: vibecleared/launch-check-action@v1
        with:
          url: ${{ github.event.deployment_status.environment_url }}
          fail-on: critical
```

Preview URLs behind a login (Vercel Deployment Protection, password-protected previews) cannot be scanned: we see what a stranger sees.

## With a report key (paid report)

Buy the full report once (€29), open it, choose **Connect your AI agent → Create key**, and save the key as the
repository secret `VIBECLEARED_KEY`. The step then re-checks your report's site and shows what was fixed since the last scan.

```yaml
      - uses: vibecleared/launch-check-action@v1
        with:
          api-key: ${{ secrets.VIBECLEARED_KEY }}
          url: https://your-app.com   # used for a free scan if the re-checks are used up
          fail-on: high
          min-score: 70
```

A key works for 7 days after the report (5 re-checks), or as long as the site is monitored (3 re-checks a day). For a re-check on every deploy, the CI plan (€19/month on the report page) allows 30 re-checks a day.
When the re-checks are used up and `url` is set, the step runs a free scan instead and warns.

## Inputs

| Input | Default | |
|---|---|---|
| `url` | | Address to check. Optional with `api-key`. |
| `fail-on` | `high` | Fail on findings at or above `critical`, `high`, `medium`, `low`, or never (`none`). |
| `min-score` | | Also fail below this Launch Score (0–100). |
| `api-key` | | Report key `vc_…` (store as a secret). |
| `timeout` | `300` | Seconds to wait for the scan. |
| `fail-on-error` | `true` | `false` = only warn when the scan cannot run. |

## Outputs

`score`, `grade`, `verdict`, `passed` (`true`/`false`), `blocking` (number), `scan-id`, `report-url`.

```yaml
      - uses: vibecleared/launch-check-action@v1
        id: vc
        with: { url: https://your-app.com, fail-on: none }
      - run: echo "Launch Score ${{ steps.vc.outputs.score }}"
```

The step also writes a job summary and an error annotation for each blocking finding.

For a paid report, the summary and `report-url` hold a read-only team link, never the private report link: anyone who can read the job summary (on a public repository, everyone) sees the findings but cannot buy, re-check or manage anything. Revoke team links on the report's AI agent page. Keep `scan-id` private, like the report link.

## Limits and privacy

- Free scans: 10 per hour per IP address. The step waits and retries when the service is busy.
- We only read what any visitor can read; we do not log in, submit forms or try passwords. Details: https://vibecleared.com/how-we-scan
- Text quoted from your site (titles, file names) is shown as plain text.

## REST API

The step uses the public REST API, which you can call from any CI: https://vibecleared.com/api
(OpenAPI: https://vibecleared.com/api/v1/openapi.json).

## License

MIT
