---
sidebar_position: 1
title: Environments
description: An Environment in Orbit is one (host + deploy path + repo + branch) tuple. Each environment has its own agent token, deployment history, and config flags.
---

# Environments

An **environment** in Orbit is one (host + deploy path + repo + branch) tuple. Each environment has:

- A unique ID
- One or more agent tokens
- Its own deployment history
- Its own [settings](#settings) (build, maintenance behaviour, health check, hooks, notifications)

Common shapes:

| Setup | Environments |
|---|---|
| Single prod host | `Production` |
| Prod + staging | `Production`, `Staging` |
| Blue-green | `Production-Blue`, `Production-Green` |
| Per-region | `Production-EU`, `Production-US` |
| Per-customer SaaS shard | `Customer-A`, `Customer-B`, ... |

Each environment runs its own `orbit-agent` instance. They often live on separate hosts, but **several can share one host** — the `Prod + staging` shape above is the common case — using the agent's `--name` flag (see [Multiple environments](/docs/agent/multiple-environments)). The control plane fans tasks out per-environment.

## Creating an environment

Dashboard → **Environments → Add Environment**. The dialog asks for what a first deploy needs:

| Field | Description |
|---|---|
| Name | Human label. Used in the UI and in `orbit-agent logs`. Required. |
| Host | A label for you. The control plane never connects to it; the agent calls out. Required. |
| Deploy path | Absolute path on the host where `releases/`, `shared/`, and `current` live. Pre-create it with the right permissions (see [host installation](/docs/getting-started/installation#deploy-path--permissions)). |
| Repository URL | Git URL the agent will clone from. Usually `git@github.com:org/repo.git` so the agent uses its SSH key. |
| Branch | Default ref to deploy. Can be overridden per-deploy. |
| SSH deploy key | Private key for a private repository. |
| Health check URL | URL the agent hits after the symlink swap. A failed check triggers [auto-rollback](/docs/deployments/rollback). |

Everything else starts at its default and is changed under **Settings** afterwards.

**Duplicate**, in the menu of an environment's row, opens the same dialog filled in from that environment and copies all of its other settings. The deploy key and the health check's Basic Auth credentials are not copied: enter them again.

## Settings

Open an environment and choose **Settings**. The page has one section per topic. Each setting carries a one-line explanation and a link to its guide.

| Section | What is in it | Guide |
|---|---|---|
| General | Name, host, deploy path, releases to keep, PHP CLI binary | This page |
| Source | Git or Artifact, repository, branch, deploy key, artifact clean-up | [Deploy types](/docs/deployments/deploy-types), [Building in CI](/docs/deployments/build-in-ci) |
| Build | Composer, skipping unchanged build steps, static content locales, themes and jobs, parallel build | [Build settings](/docs/environments/build-settings) |
| Shared paths | Shared directories and files | [Shared dirs and files](/docs/environments/shared-dirs) |
| Zero-downtime | Maintenance window, allowed IP addresses, traffic hold, safe-schema split, native status checks | [Zero-downtime](/docs/zero-downtime/overview) |
| Waiting page | Colours, language and wording of the page shoppers see during a database update | [Waiting page](/docs/zero-downtime/waiting-page) |
| Release safety | Service check, database backup, configuration backup, health check, cache warming | [Release safety](/docs/zero-downtime/release-safety), [Health checks](/docs/environments/health-checks) |
| Deploy steps | Config import, stopping cron and queue consumers, pre- and post-deploy hooks | [Hooks, cron and queue consumers](/docs/environments/hooks), [Config import](/docs/zero-downtime/config-import) |
| Notifications | Email, webhook, whether successful deploys notify | [Notifications](/docs/deployments/notifications) |

One **Save changes** button saves every section. A red dot beside a section name marks a field in it that needs correcting. A switch that differs from what a new environment starts with says so, for example "Default is off".

Changes take effect on the **next deploy**. The agent receives the settings with each deploy, so no agent restart is needed.

Exception: changing the `Server URL` for an existing agent requires re-running `init` (or editing `~/orbit-agent.env` manually + `systemctl restart orbit-agent`). The token + URL are baked into the env file at install time.

Organisation members can read an environment but not change its settings. See [roles](/docs/teams/roles).

### Releases to keep

After each successful deploy the agent removes the oldest release directories beyond this number. The release `current` points at is never removed. Default `5`; `0` keeps every release, so clear `releases/` yourself.

### PHP CLI binary

By default the agent runs `bin/magento` through the script's own first line, which uses whichever `php` comes first on the host's `PATH`. On many managed hosts that is not the version the store runs on: the control panel's PHP switch changes PHP-FPM only.

Set **PHP CLI binary** to an absolute path, such as `/usr/bin/php8.3`, and the agent runs every `bin/magento` command with it: the database upgrade, `setup:di:compile`, `setup:static-content:deploy`, `app:config:import`, `cache:flush` and the maintenance commands, on deploys and on rollbacks.

It is not applied to `composer` or to your [hooks](/docs/environments/hooks). In a hook, write the path yourself.

To see which versions a host has: `ls /usr/bin/php[0-9]*`

## What an environment owns

```
{environment_id}
├── agent_tokens[]
├── deployments[]
│   └── (each has: type, version, git_ref, status, maintenance_window, started_at, completed_at, ...)
└── config (above flags)
```

An environment belongs to the Byte8 account that created it. Its owner can share it with an organisation; see [Teams](/docs/teams/overview).

## Deleting an environment

Dashboard → environment page → **Delete**. Only the environment's owner sees the button. This:

- Revokes all agent tokens for the environment
- Stops scheduling new deployments
- Keeps the deployment history (read-only) for audit

The deploy tree on the host is **not touched**. nginx keeps serving from `current` until you manually `rm -rf` the directory and update the vhost.

## Per-environment isolation

Each environment is independent. No shared shared-dir config, no cross-environment promotion (you can promote a git ref by deploying the same SHA to two environments, but there's no built-in "promote prod → staging" mutation).

This is intentional — keeping environments boring and self-contained avoids the cross-env coupling that turns into "we can't deploy Prod because Staging is broken".
