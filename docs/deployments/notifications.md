---
sidebar_position: 4
title: Notifications
description: Email, Slack and webhook notifications when a deploy finishes.
---

# Notifications

Every environment can announce the end of a deploy in three ways. All three are configured under **Settings → Notifications** on the environment and fire on the same terminal statuses: `completed`, `failed` and `cancelled`.

| Channel | What arrives | Setup |
|---|---|---|
| **Email** | A deploy summary with who triggered it, the phase timeline with timestamps, the health-check result, the maintenance window used and links to the deployment and its evidence record | Turn on **Email the team** and/or list extra recipients |
| **Slack** | A Block Kit message with the same facts and links | Paste a Slack incoming-webhook URL |
| **Webhook** | A flat JSON payload for Discord, Mattermost or your own receiver | Paste any other HTTPS URL |

## Email

**Email the team** (on by default) sends to everyone in the environment's organisation. When the environment is not shared, that is just the owner. See [Teams](/docs/teams/overview) for how organisations work.

**Extra email recipients** takes one address per line, or comma separated, up to 20. Use it for a client contact or a shared ops inbox that is not in your Orbit organisation. Orbit validates each address when you save.

Each email states:

- the environment, release and git ref
- **who triggered it** and through which channel: the dashboard, a personal token, `orbit-agent` on the host with a signed-in engineer, or the host agent alone (see [Identified deploys](/docs/teams/identified-deploys))
- start, finish and duration, in the account owner's timezone
- the health-check result and the maintenance window that was used, including how long traffic was held
- the phase timeline, one line per phase with its timestamp
- links to the deployment, the environment and the [evidence record](/docs/deployments/triggering#what-gets-recorded)

Failed deploys also carry the error message. Forecast dry runs never send email.

## Notify on successful deploys

The **Notify on successful deploys** toggle applies to all three channels. Turn it off to receive failures and cancellations only. Failures always notify when a channel is configured.

## Slack

Paste an incoming-webhook URL from `hooks.slack.com` into **Webhook URL**. Orbit recognises the host and sends a Block Kit message: a header with the status and environment, a field grid with release, type, duration, who triggered it and git ref, the error text for failures, and a context line with the start and finish time in the reader's local time and links to the deployment and the evidence record.

## Webhooks

Any other URL receives a JSON payload. Discord and Mattermost incoming webhooks render the `text` field as is; your own receiver can dispatch on `event`.

```json
{
  "event": "deployment.completed",
  "deploymentId": "7c5d…",
  "environment": { "id": "…", "name": "production" },
  "status": "completed",
  "version": "2026.11.27.1",
  "gitRef": "main",
  "deployType": "full",
  "startedAt": "2026-11-27T09:12:04Z",
  "completedAt": "2026-11-27T09:13:17Z",
  "durationSec": 73,
  "errorMessage": null,
  "triggeredBy": "ci-github",
  "text": "✓ Orbit deploy completed — production / 2026.11.27.1 (73s)",
  "deploymentUrl": "https://orbit.byte8.io/dashboard/deployments/7c5d…"
}
```

`event` is one of `deployment.completed`, `deployment.failed` or `deployment.cancelled`. Delivery is best effort: one retry after five seconds on a 5xx or network error, no retry on a 4xx. A slow or dead endpoint never delays or fails a deploy.

## Pulsar

If the same store is monitored by [Pulsar](https://docs.byte8.io/pulsar), Orbit tells it when a deploy starts and finishes. Pulsar suppresses uptime, health and new-log-error alerts for the duration and keeps the window out of downtime accounting. There is nothing to configure: Orbit matches the environment's health-check URL to the Pulsar site on the same account.
