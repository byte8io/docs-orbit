---
sidebar_position: 3
title: Identified deploys
description: Make orbit-agent deploy and cutover record the engineer, not just the host, with orbit-agent login or ORBIT_PERSONAL_TOKEN, and enforce it per environment.
---

# Identified deploys

The agent token in `~/orbit-agent.env` identifies the **host**. When someone runs `orbit-agent deploy` or `orbit-agent cutover` in a shell on that host, Orbit knows which server asked but not **who** typed the command. The deployment and its evidence record then say *host only*.

Identified deploys fix that by sending the engineer's own [personal access token](/docs/api/personal-access-tokens) next to the agent token. The server checks that the person may deploy to that environment, records them, and the evidence names them with `verified` attribution.

## Sign in once per account on the host

```bash
orbit-agent login
# Personal access token (pat_…, input hidden):
# Signed in as jane@agency.example
#   environment:  prod
#   your role:    admin
#   saved to:     /home/jane/.config/orbit/credentials (mode 600)
```

Nothing appears as you type or paste the token; press Enter when done. (Agents up to v0.17.0 show it on screen.)

The token is stored under your own Unix account, so each engineer who has their own login on the host does this once. `orbit-agent logout` removes it.

### Servers with a named agent

If the agent was set up with a name (`orbit-agent init --name production`), its settings live in `~/orbit-agent.production.env`, not `~/orbit-agent.env`.

- **One agent on the server:** leave `--name` out. `login`, `deploy` and `cutover` use the only agent there is and say so.
- **Several agents on the server:** say which environment you mean:

  ```bash
  orbit-agent --name production login
  ```

  You still sign in only once. The saved token is sent for every environment on the server; `--name` only decides which environment `login` checks your access against.

:::note Agents up to v0.17.0
Older agents don't pick the agent for you. A bare `orbit-agent login` on a server with a named agent fails with `Missing environment variable: ORBIT_SERVER_URL`. Pass `--name <instance>`, or upgrade with `orbit-agent self-upgrade`. `orbit-agent ls` lists the names.
:::

## Shared deploy accounts and CI

When everyone uses the same Unix account, or the command runs in CI, set the token per session instead of writing it to disk:

```bash
export ORBIT_PERSONAL_TOKEN=pat_…
orbit-agent cutover --release 20261123_101500 --watch
```

or pass `--identity-token pat_…` on the command. Resolution order is: flag, then `ORBIT_PERSONAL_TOKEN`, then the credentials file.

In GitHub Actions and GitLab CI the agent also records the run URL automatically; elsewhere pass `--ci-run-url`.

## Require it per environment

On the environment page, the **Team** card has a switch **Require identified deploys from the host**. When on, a bare `orbit-agent deploy` is refused:

```
server returned 403 Forbidden: this environment requires an identified deploy:
run `orbit-agent login` or set ORBIT_PERSONAL_TOKEN
```

The polling agent itself is unaffected; it still executes tasks with the host identity. Only the trigger calls need the person.

## What the record shows

Every deployment carries:

- **Person**: user id and email of the authenticated engineer.
- **Channel**: `dashboard`, `personal token`, `CLI` (agent token plus personal token) or `host only`.
- **Attribution**: `verified` for an authenticated person, `inferred` for dashboard deploys made before Orbit 0.14.0 (attributed to the then-only account owner), `host only` when no person was presented.
- **Invoker**, caller-asserted: the Unix user, `SUDO_USER`, the SSH client address, hostname, working directory and CI run URL, as reported by the CLI. This block is labelled *not verified* in the evidence record because the client supplies it.

A wrong or revoked personal token is a hard `401`; Orbit never silently downgrades to the host identity when a token was presented.
