---
sidebar_position: 3
title: Hooks, cron and queue consumers
description: Run your own shell commands before and after a deploy, and let Orbit stop Magento cron and queue consumers so no old process keeps running old code.
---

# Hooks, cron and queue consumers

Two hooks run your own shell commands at fixed points of a deploy, and one built-in step stops Magento's cron and queue consumers before the deploy starts. You find all three under **Settings → Deploy steps** on the environment.

## Where they run

```
pre-deploy hook
stop cron and queue consumers        (when the switch is on)
fetch code → build → database upgrade
switch current to the new release
cache:flush
post-deploy hook
health check
```

Hooks run on deploys only. A manual rollback runs neither.

## How a hook is run

The same rules apply to both hooks:

- **The whole text is one `sh` script.** It is `sh`, not `bash`, so keep to POSIX syntax.
- **Only the last command decides success.** `sh` carries on after a failed line. Join steps with `&&`, or start the hook with `set -e`, when an early failure should stop it.
- **The working directory is not the release.** Use absolute paths, or `cd` first.
- **`PATH` is the agent's**, with `~/bin` and `~/.local/bin` in front. Orbit sets no variables of its own.
- **The PHP CLI binary setting is not applied.** If your host needs it, write the full path yourself: `/usr/bin/php8.3 bin/magento …`.
- **There is no timeout.** A command that waits for input or never returns holds the deploy until you cancel it.
- **`sudo` needs a `NOPASSWD` rule** for the deploy user. Nobody is there to type a password.
- **Output goes to the deploy log.** When a hook fails, its last lines are added to the error shown on the deployment.

## Pre-deploy hook

Runs first, before the agent fetches any code. Use it for what must happen before a deploy starts: pause a worker, take a snapshot, tell another system.

A non-zero exit fails the deploy. Nothing has changed on the host at that point, so the live release keeps serving.

```bash
# Pause a custom worker for the length of the deploy
sudo systemctl stop acme-feed-export
```

## Post-deploy hook

Runs after `current` points at the new release and after the built-in `bin/magento cache:flush`, and before the health check. When the deploy opened a maintenance window, the hook runs inside it.

A non-zero exit **rolls the release back**: `current` goes back to the previous release, maintenance mode is switched off and the cache is flushed again. The deployment is marked failed.

```bash
# Start queue consumers on the new release, then the worker paused earlier
sudo systemctl restart magento-consumers && sudo systemctl start acme-feed-export
```

Things to know:

- **Do not flush the cache here.** Orbit has just done it.
- **For a `bin/magento` command, `cd` into `current` first**, which is the new release by now:

  ```bash
  cd /var/www/magento/current && bin/magento indexer:reindex catalogsearch_fulltext
  ```

- **Keep it short.** The health check waits for the hook, and so does an open maintenance window.

## Cron and queue consumers

A process started from the old release keeps running the old code after the switch. Linux keeps a file open for as long as a process holds it, even once `current` points somewhere else. A long `cron:run` or a queue consumer can therefore work with old classes against a new database schema, and a consumer in the middle of a job can hold a row lock that makes `setup:upgrade` wait.

Turn on **Stop cron and queue consumers before each deploy** and the agent runs, right after the pre-deploy hook:

```bash
pkill -ef '[b]in/magento cron:run' || true
pkill -ef '[q]ueue:consumers:start' || true
```

- `-e` prints each process it stops, so the deploy log shows what was killed.
- The brackets keep `pkill` from matching the shell that runs it.
- `|| true` covers the usual case where nothing was running.

### The crontab is checked too

After stopping cron, the agent reads the deploy user's crontab. A `bin/magento cron:run` line that points into one release directory, such as `/var/www/magento/releases/20261201_101500/bin/magento`, would keep running that release for ever. The agent rewrites such a line to go through `current` and notes the change in the deploy log.

Point your crontab at `current` from the start and there is nothing to rewrite:

```
* * * * * /usr/bin/php /var/www/magento/current/bin/magento cron:run 2>&1 | grep -v "Ran jobs by schedule" >> /var/www/magento/shared/var/log/magento.cron.log
```

### Starting them again

Orbit stops these processes. It does not start them.

- **Cron** comes back by itself: the next crontab tick starts `cron:run` from `current`, which is the new release once the deploy has switched.
- **Consumers started by Magento's cron** (the default, `cron_consumers_runner`) come back with it.
- **Consumers run by systemd or supervisord** depend on that service's restart policy. Restart them in the post-deploy hook, as in the example above, so they start on the new release at a known moment.

### When to leave it off

- You already stop these processes in your pre-deploy hook.
- The store runs no long cron jobs or consumers that touch tables your releases change.

The switch is off for a new environment.
