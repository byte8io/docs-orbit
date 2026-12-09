---
sidebar_position: 3
title: Hypernode
description: Install orbit-agent on Hypernode's managed Magento hosting. Supervisor runs the agent, hypernode-servicectl reloads PHP-FPM after each deploy, and nothing needs sudo.
---

# Hypernode

:::info Requires orbit-agent v0.17.0 or later
Check with `orbit-agent --version`.
:::

On [Hypernode](https://www.hypernode.com/) you SSH in as the `app` user. There is no root and no sudo, and Hypernode manages nginx and PHP-FPM for you.

On a Hypernode, Orbit therefore works differently in three places:

- **The agent runs under Supervisor**, not systemd.
- **PHP-FPM is reloaded through `hypernode-servicectl`**, Hypernode's own command, not through `sudo systemctl`.
- **You don't edit the nginx vhost.** You point the domain at the live release with `hypernode-manage-vhosts`.

Everything else — the deploy pipeline, the dashboard, rollbacks — is the same as on any other server.

Unlike some managed hosts, Hypernode needs no API token for any of this.

## Before you start

1. **Enable Supervisor** on the Hypernode. It takes a minute to apply:

   ```bash
   hypernode-systemctl settings supervisor_enabled True
   ```

   ([Hypernode guide](https://docs.hypernode.com/hypernode-platform/tools/how-to-use-supervisor.html))

2. **Add an SSH deploy key** to your Git repository (`cat ~/.ssh/id_ed25519.pub`).
3. **Put your Magento Marketplace credentials** in `~/.config/composer/auth.json`.

## Install and initialise

Install the agent with the [standard one-liner](/docs/agent/install). Without root it installs to `~/.local/bin/orbit-agent`.

```bash
curl -fsSL https://get.byte8.io/orbit-agent | sh
orbit-agent --version
```

Then run `init`:

```bash
orbit-agent init \
  --token        obt_... \
  --server-url   https://orbit.byte8.io \
  --deploy-path  /data/web/apps/magento \
  --supervisor
```

`init` recognises a Hypernode by the presence of `hypernode-servicectl`, so you don't need `--host-profile hypernode`. Pass it only if detection gets it wrong.

What `init` does on Hypernode:

- **Checks that Supervisor is enabled** before it changes anything. If it isn't, `init` stops and tells you the command to run.
- **Creates the deploy tree** (`releases/`, `shared/`, and after the first deploy, `current`) as the `app` user. There is no `chown` or group step, because PHP-FPM runs as the same user.
- **Saves your settings** to `~/orbit-agent.env`, readable only by you.
- **Registers the server** with Orbit.
- **Starts the agent under Supervisor** (`--supervisor`): it writes `orbit-agent.conf` into `/data/web/supervisor/` and loads it. The agent now survives reboots and restarts itself if it stops.
- **Prints the remaining steps**, which are the next two sections.

To try the agent in the foreground first, leave out `--supervisor`, run `orbit-agent`, and re-run `init` with `--supervisor` once you're happy.

## Point your domain at the release

After your **first successful deploy**, set the domain's web root to the live release:

```bash
hypernode-manage-vhosts example.com --webroot /data/web/apps/magento/current/pub
```

`init` prints this command with your own deploy path filled in.

You do this once. From then on, each deploy switches `current`, and the domain follows. ([Hypernode guide to managed vhosts](https://docs.hypernode.com/hypernode-platform/nginx/hypernode-managed-vhosts.html))

## How PHP-FPM is reloaded after a deploy

PHP-FPM keeps compiled code in memory (OPcache). After a deploy switches to the new release, PHP-FPM has to be reloaded, or it keeps serving the old code.

The agent does this for you. Right after it switches the release, it runs:

```bash
hypernode-servicectl reload php8.3-fpm
```

A few things worth knowing:

- **It's a reload, not a restart.** Requests that are in progress finish normally.
- **It follows your PHP version.** The agent reads the service name from `hypernode-servicectl --help` on every deploy. If you move the Hypernode to a newer PHP version, the next deploy reloads the right service without any change on your side.
- **A failed reload fails the deploy.** Hypernode refuses service changes while its own maintenance jobs run. The agent retries once after five seconds. If that fails too, the deploy is marked failed and Orbit rolls back to the previous release, so the site never runs new files with old compiled code.
- **It also runs on rollback**, because a rollback switches releases too.
- **You don't need it in your post-deploy hook.** Remove it from there if you had it.

### Pinning the service name

If the agent ever can't find the service — the deploy log says "No PHP-FPM service listed" — set it yourself by re-running `init` with:

```bash
--hypernode-fpm-service php8.3-fpm
```

A pinned name does not follow PHP version changes. Re-run `init` with the new name after you change PHP versions.

## Traffic hold on Hypernode

[Traffic hold](/docs/zero-downtime/traffic-hold) parks checkout requests while database migrations run. It needs changes inside your domain's nginx `server` block, including the `location /` block that Hypernode's Magento configuration already defines. So it is not a file you can simply drop into `/data/web/nginx/<domain>/`.

- **Without it, deploys work normally.** A deploy that needs database migrations uses Magento's maintenance mode for that window. Deploys with no migrations don't use a window at all.
- **We don't have a tested Hypernode recipe yet.** If you want traffic hold on a Hypernode, [get in touch](https://byte8.io/contact) and leave the feature switched off in the dashboard until it's set up.

## Day-to-day commands

No sudo is needed for any of these.

| Task | Command |
|---|---|
| Is the agent running? | `supervisorctl status orbit-agent` |
| Watch the agent's log | `orbit-agent logs` |
| Restart the agent | `supervisorctl restart orbit-agent` |
| Upgrade the agent and restart it | `orbit-agent self-upgrade --restart` |
| List agents on this server | `orbit-agent ls` |

The log file is `~/.local/state/orbit-agent/orbit-agent.log`. Supervisor rotates it at 10 MB and keeps five old files.

With [several environments on one server](/docs/agent/multiple-environments), each named instance gets its own Supervisor program: `--name staging` becomes `orbit-agent-staging`.

## Troubleshooting

| What you see | Likely cause | What to do |
|---|---|---|
| `init` says "Supervisor isn't set up for this account yet" | Supervisor isn't enabled on the Hypernode | Run `hypernode-systemctl settings supervisor_enabled True`, wait a minute, re-run `init --supervisor` |
| `init` wrote the program file but "could not be told to load it" | `supervisorctl` didn't accept the command | Run `supervisorctl reread && supervisorctl update` yourself. `init` prints the exact file path |
| `supervisorctl status` shows `FATAL` | The agent exited repeatedly on start, usually a wrong agent token or server URL | Read `orbit-agent logs --no-follow`, fix it by re-running `init`, then `supervisorctl restart orbit-agent` |
| Deploy fails at "Reloading PHP-FPM (hypernode-servicectl)" with "Not allowed to restart or reload services at this time" | Hypernode is running its own maintenance job | Wait a few minutes and deploy again. The failed deploy was rolled back |
| Deploy fails with "No PHP-FPM service listed" | The agent couldn't read the service name | [Pin the service name](#pinning-the-service-name) |
| Storefront returns 404 after the first deploy | The domain's web root doesn't point at the release yet | [Point your domain at the release](#point-your-domain-at-the-release) |
| `init --systemd` is rejected | There is no systemd access on Hypernode | Use `--supervisor` |

## What's different from a self-hosted server

| | Self-hosted | Hypernode |
|---|---|---|
| Keeps the agent running | systemd (`init --systemd`) | Supervisor (`init --supervisor`) |
| Restart the agent | `sudo systemctl restart orbit-agent` | `supervisorctl restart orbit-agent` |
| PHP-FPM after a deploy | Not needed with [`$realpath_root`](/docs/zero-downtime/php-and-the-current-symlink) in the nginx config | The agent runs `hypernode-servicectl reload` |
| Web server config | You edit the nginx vhost | `hypernode-manage-vhosts` sets the web root; Hypernode manages nginx |
| File ownership | Deploy tree shared with the `www-data` group | Not needed — PHP-FPM runs as `app` |
| Agent log | `journalctl -u orbit-agent` | `~/.local/state/orbit-agent/orbit-agent.log` |

## Related

- [Managed hosts overview](/docs/agent/managed-hosts/overview) — how host profiles work
- [Maxcluster](/docs/agent/managed-hosts/maxcluster) — the other supported managed host
- [`orbit-agent init`](/docs/agent/init) — full flag reference
