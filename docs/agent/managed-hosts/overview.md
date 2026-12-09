---
sidebar_position: 1
title: Managed hosts overview
description: Run orbit-agent on shared / managed Magento hosting (Maxcluster, Cloudways, Hetzner Managed) where you don't have sudo, systemd, or /etc/ write access.
---

# Managed hosts overview

:::info Status
Maxcluster and Hypernode are supported from `orbit-agent` v0.17.0. Other providers are not yet supported — get in touch if you need one.
:::

The standard [orbit-agent install](/docs/agent/install) and [systemd setup](/docs/agent/systemd) assume a Linux VPS where the deploy user can run `sudo systemctl …` and write to `/etc/`. That's the right model for self-managed hosting (DigitalOcean droplets, Hetzner Cloud, your own metal, AWS EC2).

**Managed Magento hosting is fundamentally different.** On Maxcluster, Cloudways, Hetzner Managed, Plesk-based hosts, and similar, the customer SSHes in as a regular unprivileged user. There's no root, no sudoers carve-out, no writing to `/etc/systemd/`, and nginx + PHP-FPM configs are managed centrally by the provider's panel. The whole onboarding flow has to be rewritten without privileged ops.

Orbit handles this via a **host profile**: a flag on `orbit-agent init` (or auto-detected from the environment) that swaps which steps run, which process supervisor manages the agent, and which CLI is used to reload PHP-FPM.

## Supported host profiles

| Profile | Process supervisor | FPM reload | Vhost config | Status |
|---|---|---|---|---|
| `self-hosted` (default) | systemd | Not needed: nginx passes PHP the release's real path ([`$realpath_root`](/docs/zero-downtime/php-and-the-current-symlink)) | Edit `/etc/nginx/sites-available/...` directly | Stable since v0.3.0 |
| [`maxcluster`](/docs/agent/managed-hosts/maxcluster) | Supervisor (per-user) | `cluster-control php:restart`, run by the agent | `htdocs` symlink to `current/pub` | Supported from v0.17.0 |
| [`hypernode`](/docs/agent/managed-hosts/hypernode) | Supervisor | `hypernode-servicectl reload`, run by the agent | `hypernode-manage-vhosts --webroot` | Supported from v0.17.0 |
| `cloudways`, `plesk`, `cpanel`, ... | — | — | — | Not yet — open an issue or get in touch if you need one |

Auto-detection: if you don't pass `--host-profile`, `orbit-agent init` probes the environment. `cluster-control` on the server → `maxcluster`; `hypernode-servicectl` → `hypernode`. The flag is an escape hatch for cases where probing is wrong.

## What changes on a managed-host profile

Concretely, when `--host-profile` is anything other than `self-hosted`:

1. **No chown/setgid step.** The deploy path lives in a directory you already own (on Maxcluster, under `/var/www/share/<domain>/`), and PHP-FPM runs as your user, so ownership is already correct.
2. **No systemd unit.** `orbit-agent init --supervisor` runs the agent under Supervisor instead. Restarting the agent is `supervisorctl restart orbit-agent` — no sudo.
3. **No `/etc/sudoers.d/orbit-deploy` carve-out.** The agent reloads PHP-FPM itself through the provider's CLI, right after each release switch. On Maxcluster that is `cluster-control`, authenticated with a Personal Access Token kept in `~/orbit-agent.env`. On Hypernode it is `hypernode-servicectl`, which needs no token.
4. **The nginx vhost is not your file to edit.** `orbit-agent init` prints how to point the provider's document root at the live release; it doesn't try to write web server config.
5. **`orbit-agent logs` reads a file** (`~/.local/state/orbit-agent/orbit-agent.log`) instead of `journalctl`, since there is no journal you can read on managed hosts.

## Picking a deploy path on managed hosting

Managed hosts give you a single home tree to work inside. The deploy path needs to be:

- In a directory you can write to
- Empty or non-existent at first run (`orbit-agent init` creates `releases/`, `shared/`, `current` inside it)
- Outside the document root itself — the web server ends up serving `<deploy-path>/current/pub`

On Maxcluster a good choice is `/var/www/share/<domain>/magento`, next to the domain's `htdocs` — see the [Maxcluster](/docs/agent/managed-hosts/maxcluster) page for the exact recipe.

## What you still need from the provider

Three one-time steps per managed-host install:

1. **Activate Supervisor on your account** if it isn't already. On Maxcluster this is a switch in the Managed Center — their [KB article](https://knowledge.maxcluster.de/installation-von-supervisor-im-managed-center) walks through it. On Hypernode it is one command.
2. **Create an API token** the agent can use to restart PHP-FPM — Maxcluster only (a Personal Access Token). Hypernode needs none.
3. **Point the document root at `<deploy-path>/current/pub`.** You do this yourself: on Maxcluster by making the domain's `htdocs` a symlink, on Hypernode with `hypernode-manage-vhosts`.

These are set once at onboarding. Every later deploy runs without touching the provider's panel.

## When to skip a host profile

If your provider gives full root access to a VPS (Hetzner Cloud, AWS EC2, DigitalOcean, bare metal), use `--host-profile=self-hosted` (the default) and follow the [standard onboarding](/docs/getting-started/quick-start). A managed-host profile exists to work without root; it has nothing to offer on a server where you have it.

## What's the same regardless of profile

- Same deploy pipeline. `git clone` → `composer install` → `setup:upgrade` (conditional) → `di:compile` → `static-content:deploy` → symlink swap → health check.
- Same `~/orbit-agent.env`, same Orbit dashboard, same GraphQL API.
- Same `orbit-agent self-upgrade`, `orbit-agent logs`, `orbit-agent deploy` subcommands.
- Same atomic-release tree on disk (`releases/`, `shared/`, `current` symlink).
- Same auto-rollback on health-check failure, same drift detection, same maintenance-mode rules.

The host profile only changes _how the agent gets installed and runs_, not _what it does_.
