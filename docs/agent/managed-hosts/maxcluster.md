---
sidebar_position: 2
title: Maxcluster
description: Install orbit-agent on Maxcluster's managed Magento hosting. Supervisor runs the agent, cluster-control restarts PHP-FPM after each deploy, and nothing needs sudo.
---

# Maxcluster

:::info Requires orbit-agent v0.17.0 or later
Check with `orbit-agent --version`. Older agents accept `--host-profile maxcluster` but still expect sudo and systemd.
:::

[Maxcluster](https://maxcluster.de/) is one of the largest managed-Magento hosts in DACH. You SSH in as an unprivileged user (`web-user`). There is no root and no sudo, and nginx and PHP-FPM are managed for you through the Managed Center.

On a Maxcluster server, Orbit therefore works differently in three places:

- **The agent runs under Supervisor**, not systemd.
- **PHP-FPM is restarted through `cluster-control`**, Maxcluster's own command-line tool, not through `sudo systemctl`.
- **You don't edit an nginx vhost.** Your domain's document root becomes a symlink to the live release.

Everything else — the deploy pipeline, the dashboard, rollbacks — is the same as on any other server.

This page assumes you have a Magento store on Maxcluster and working SSH access.

## Before you start

You need four things from the Managed Center:

1. **Supervisor, activated.** Go to **Zugriff & Verwaltung → Supervisor**, choose **Supervisor installieren**, then switch it to **aktiviert**. ([Maxcluster guide](https://knowledge.maxcluster.de/installation-von-supervisor-im-managed-center))
2. **A Personal Access Token (PAT).** Click your user name → **Meine Daten → Personal Access Token**, create one, and give it access to the cluster your store runs on. The token is shown once, so copy it straight away. ([Maxcluster guide](https://knowledge.maxcluster.de/personal-access-token))
3. **Your cluster id and server id**, for example `C-1234` and `srv-a`. Both are shown in the Managed Center.
4. **The PHP version your site runs on**, for example 8.3.

Two things are the same as on any other host:

- An SSH deploy key added to your Git repository (`cat ~/.ssh/id_ed25519.pub`).
- Magento Marketplace credentials in `~/.config/composer/auth.json`.

:::tip Set an expiry reminder
If you give the token an expiry date, put a reminder in your calendar. When the token expires, deploys start failing at the PHP-FPM restart and roll back. See [Rotating the token](#rotating-the-token).
:::

## Install and initialise

Install the agent with the [standard one-liner](/docs/agent/install). Without root it installs to `~/.local/bin/orbit-agent`.

```bash
curl -fsSL https://get.byte8.io/orbit-agent | sh
orbit-agent --version
```

Then run `init`. Put the token in an environment variable rather than on the command line, so it stays out of your shell history:

```bash
export ORBIT_MAXCLUSTER_PA_TOKEN='<your personal access token>'

orbit-agent init \
  --token               obt_... \
  --server-url          https://orbit.byte8.io \
  --deploy-path         /var/www/share/example.com/magento \
  --maxcluster-cluster  C-1234 \
  --maxcluster-server   srv-a \
  --supervisor
```

`init` recognises a Maxcluster server by the presence of `cluster-control`, so you don't need `--host-profile maxcluster`. Pass it only if detection gets it wrong.

Choose a deploy path next to your domain's `htdocs`, not inside it. `init` creates `releases/`, `shared/` and (after the first deploy) the `current` symlink there.

What `init` does on Maxcluster:

- **Creates the deploy tree** as your user. There is no `chown` or group step, because PHP-FPM runs as the same user.
- **Saves your settings** to `~/orbit-agent.env`, readable only by you. This includes the token.
- **Registers the server** with Orbit.
- **Starts the agent under Supervisor** (`--supervisor`): it writes `orbit-agent.conf` into your Supervisor `conf.d` directory and loads it. The agent now survives reboots and restarts itself if it stops.
- **Prints the remaining steps**, which are the next two sections.

To try the agent in the foreground first, leave out `--supervisor`, run `orbit-agent`, and re-run `init` with `--supervisor` once you're happy.

## Tell Orbit which PHP to use on the command line

The PHP version you choose in the Managed Center applies to PHP-FPM only. Commands run over SSH — `bin/magento`, `composer` — keep using the server's default PHP, which may be a different version.

In the Orbit dashboard, open the environment's **Settings** and, under General, set **PHP CLI binary** to the version your site runs on:

```
/usr/bin/php8.3
```

To see which versions are installed: `ls /usr/bin/php[0-9]*`

If you skip this, `setup:upgrade` and `setup:di:compile` can run on the wrong PHP version.

## Point your domain at the release

Maxcluster serves each domain from `/var/www/share/<domain>/htdocs`. After your **first successful deploy**, make that path a symlink to the live release:

```bash
ln -sfn /var/www/share/example.com/magento/current/pub /var/www/share/example.com/htdocs
```

If `htdocs` is a real directory today, move it aside first (`mv htdocs htdocs.before-orbit`). Maxcluster describes this in [Document Root anpassen](https://knowledge.maxcluster.de/anpassen-des-document-root).

You do this once. From then on, each deploy switches `current`, and the domain follows.

## How PHP-FPM is restarted after a deploy

PHP-FPM keeps compiled code in memory (OPcache). After a deploy switches to the new release, PHP-FPM has to be restarted, or it keeps serving the old code.

The agent does this for you. Right after it switches the release, it runs:

```bash
cluster-control php:restart C-1234 srv-a --pa_token=<your token>
```

A few things worth knowing:

- **The token is passed to that one command.** The agent never runs `cluster-control login` or `cluster-control logout`. If you or a colleague are logged in to `cluster-control` on the server, the agent leaves that alone, and your logging out doesn't affect the agent.
- **The token doesn't appear in deploy logs.** The log shows `--pa_token="$ORBIT_MAXCLUSTER_PA_TOKEN"`, not the value.
- **A failed restart fails the deploy.** The agent retries once after five seconds. If that fails too, the deploy is marked failed and Orbit rolls back to the previous release, so the site never runs new files with old compiled code. The deploy log shows what `cluster-control` reported.
- **It also runs on rollback**, because a rollback switches releases too.
- **Don't add the same command to your post-deploy hook.** PHP-FPM would restart twice.

### Restart or reload

`php:restart` stops and starts PHP-FPM. Requests that are in progress at that moment are cut off.

Some servers' `cluster-control` also offers `php:reload`, which lets in-progress requests finish first. `init` checks for it and tells you if it's available. To use it, re-run `init` with:

```bash
--maxcluster-php-command php:reload
```

You can check yourself with `cluster-control list`.

### Doing without cluster-control

The Maxcluster flags are optional. If you leave out the token, cluster id and server id, the agent does not restart PHP-FPM, and `init` tells you so. You then need to clear OPcache yourself in the environment's **post-deploy hook**.

## Traffic hold on Maxcluster

[Traffic hold](/docs/zero-downtime/traffic-hold) parks checkout requests while database migrations run. It needs a short snippet inside your domain's nginx `server` block, and on Maxcluster you can't edit that file yourself.

- **Without the snippet, deploys work normally.** A deploy that needs database migrations uses Magento's maintenance mode for that window, as it does on any server before traffic hold is set up. Deploys with no migrations don't use a window at all.
- **To use traffic hold**, ask Maxcluster support whether they can add the snippet from your environment's **Traffic Hold** card to the vhost. Leave the feature switched off in the dashboard until they confirm.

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

## Rotating the token

When you replace the Personal Access Token, re-run `init` with the new one. You only need to pass what changed — the cluster and server ids are kept:

```bash
export ORBIT_MAXCLUSTER_PA_TOKEN='<new token>'

orbit-agent init \
  --token        obt_... \
  --server-url   https://orbit.byte8.io \
  --deploy-path  /var/www/share/example.com/magento \
  --supervisor
```

On an existing deploy tree, `init` only rewrites the settings file and restarts the agent. It doesn't touch your releases.

## Troubleshooting

| What you see | Likely cause | What to do |
|---|---|---|
| `init` says "no Supervisor configuration directory found" | Supervisor isn't activated for the account | Activate it in the Managed Center (**Zugriff & Verwaltung → Supervisor**), then re-run `init --supervisor` |
| `init` wrote the program file but "could not be told to load it" | `supervisorctl` isn't usable from your shell | Run `supervisorctl reread && supervisorctl update` yourself, or reload Supervisor from the Managed Center. `init` prints the exact file path |
| `supervisorctl status` shows `FATAL` | The agent exited repeatedly on start, usually a wrong agent token or server URL | Read `orbit-agent logs --no-follow`, fix `~/orbit-agent.env` by re-running `init`, then `supervisorctl restart orbit-agent` |
| Deploy fails at "Restarting PHP-FPM (cluster-control)" and rolls back | The token expired, was revoked, or doesn't cover this cluster; or the cluster/server id is wrong | The deploy log shows `cluster-control`'s message. Fix the cause, then see [Rotating the token](#rotating-the-token) |
| Agent log warns "Maxcluster host, but no cluster-control settings" | `init` ran without the token, cluster id and server id | Re-run `init` with all three, or clear OPcache in the post-deploy hook |
| Deploy is green but the storefront shows old code | PHP-FPM wasn't restarted | Check the deploy log for the "Restarting PHP-FPM" step. If it's missing, the Maxcluster settings aren't configured — see the row above |
| `setup:upgrade` fails with PHP version or deprecation errors | Command-line PHP differs from the site's PHP | Set **PHP CLI Binary** on the environment — see [above](#tell-orbit-which-php-to-use-on-the-command-line) |
| Storefront returns 404 or 502 after the first deploy | `htdocs` doesn't point at the release yet | [Point your domain at the release](#point-your-domain-at-the-release) |
| `init --systemd` is rejected | There is no systemd access on Maxcluster | Use `--supervisor` |

## What's different from a self-hosted server

| | Self-hosted | Maxcluster |
|---|---|---|
| Keeps the agent running | systemd (`init --systemd`) | Supervisor (`init --supervisor`) |
| Restart the agent | `sudo systemctl restart orbit-agent` | `supervisorctl restart orbit-agent` |
| PHP-FPM after a deploy | Not needed with [`$realpath_root`](/docs/zero-downtime/php-and-the-current-symlink) in the nginx config | The agent runs `cluster-control php:restart` |
| Web server config | You edit the nginx vhost | `htdocs` symlink; Maxcluster manages nginx |
| File ownership | Deploy tree shared with the `www-data` group | Not needed — PHP-FPM runs as your user |
| Agent log | `journalctl -u orbit-agent` | `~/.local/state/orbit-agent/orbit-agent.log` |
| Command-line PHP | Usually the system default | Set **PHP CLI Binary** per environment |

## Related

- [Managed hosts overview](/docs/agent/managed-hosts/overview) — how host profiles work
- [`orbit-agent init`](/docs/agent/init) — full flag reference
- [Self-upgrade](/docs/agent/self-upgrade) — keeping the agent current
