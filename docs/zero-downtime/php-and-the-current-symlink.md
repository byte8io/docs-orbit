---
title: PHP and the current symlink
description: nginx must pass PHP the release's real path, or PHP keeps running the previous release after a deploy. How to check a host, the one-line change, and what the agent reports.
---

# PHP and the `current` symlink

A deploy ends by pointing the `current` symlink at the new release. nginx follows the symlink on every request. PHP does not: it remembers where a path led.

So the path nginx hands to PHP decides which release PHP runs after a deploy.

| nginx passes | PHP runs after the switch |
|---|---|
| `$realpath_root$fastcgi_script_name` | the new release, from the first request |
| `$document_root$fastcgi_script_name` | the previous release, until PHP forgets the path or is reloaded |

`orbit-agent init` writes `$realpath_root` into `shared/nginx.conf` from agent 0.19.3. A host set up with an earlier release has `$document_root`, which is also what Magento's own `nginx.conf.sample` uses. [Change it once](#change-a-host-set-up-earlier).

## What goes wrong with `$document_root`

Your vhost sets the docroot to `…/current/pub`. With `$document_root`, PHP is asked to run `…/current/pub/index.php`.

Each PHP-FPM worker keeps a path cache. The first time a worker meets `…/current`, it records the release directory the symlink pointed at, and keeps that answer for `realpath_cache_ttl` seconds. Magento's performance guide recommends 7200, which is two hours.

After the switch:

- **The deploy reports success, and shoppers still get the old code.** Every worker that served a request before the switch keeps running the previous release until its cache entry runs out.
- **Workers disagree.** Each has its own cache, so for a while some run the old release and some the new one.
- **The health check can test the wrong release.** It is answered by whichever worker takes it.
- **A rollback is just as late.** It is the same symlink.
- **Errors after several quick deploys.** Orbit removes old releases beyond **Releases to Keep**. A worker still running a release that gets removed answers 500 or 404 until it notices. The PHP error log then names files in a release directory that no longer exists.

With `$realpath_root`, nginx resolves the symlink itself and PHP gets `…/releases/20261209_072744/pub/index.php`. There is no symlink in the path for PHP to remember. A request that started before the switch finishes on the release it started on.

## Check a host

```bash
grep -n 'SCRIPT_FILENAME' /var/www/magento/shared/nginx.conf
```

Every line should read `$realpath_root$fastcgi_script_name`. Magento's sample has three: the main entry point, `setup` and `update`.

If your vhost does not include `shared/nginx.conf`, run the same search on the file that holds your `fastcgi_pass` blocks.

## Change a host set up earlier

Replace `/var/www/magento` with your deploy path.

```bash
cp /var/www/magento/shared/nginx.conf{,.bak}
sed -i 's/\$document_root\$fastcgi_script_name/$realpath_root$fastcgi_script_name/' /var/www/magento/shared/nginx.conf
sudo nginx -t && sudo systemctl reload nginx
```

The `sed` line changes the `SCRIPT_FILENAME` lines and nothing else. nginx reads the file only on reload, and the reload does not drop connections.

PHP needs no restart. From the reload on, it is given real paths, and what its workers remember about `current` no longer matters.

What changes for the store:

- The first requests after each deploy are a little slower: PHP compiles the new release's files then, not gradually over the next two hours.
- `$_SERVER['SCRIPT_FILENAME']` shows the release path, for example `…/releases/20261209_072744/pub/index.php`. Magento finds its files from its own location and is not affected. Check any custom code that reads this value.
- Static files, the [traffic hold](./traffic-hold.md), the [waiting page](./waiting-page.md), cron and the command line are not touched.

## What the agent checks after a deploy

After the switch the agent reads two things and writes one line to the deploy log. It changes nothing on the host, and it never fails a deploy.

**1. The nginx config.** It looks in `/etc/nginx/sites-enabled/`, `/etc/nginx/conf.d/` and `/etc/nginx/` for files that name your deploy path, and reads `shared/nginx.conf` when one of them includes it. It notes which variable each `SCRIPT_FILENAME` line uses.

**2. PHP itself**, when the config passes the path through the symlink or no config was found. The agent asks PHP-FPM workers, over the socket your `fastcgi_pass` names, which release their path cache holds for `current`. It asks twelve times; PHP-FPM gives each question to a different idle worker. For this it puts a small PHP file in `shared/orbit/` and removes it afterwards. The file only reads the cache. It is outside the docroot, so it cannot be opened from the web.

The lines you can see:

```
PHP check: nginx passes PHP the release's real path ($realpath_root), so PHP runs 20261209_072744 from the first request after the switch.
```

Nothing to do.

```
⚠ PHP is still running the previous release. 4 of 5 PHP workers asked still resolve `current` to releases/20261208_162511, and will for up to 118 more minutes. shared/nginx.conf (lines 58, 79, 266) passes SCRIPT_FILENAME through the `current` symlink, and PHP remembers where a path led. Use $realpath_root there, then reload nginx: …
```

The workers said so themselves. [Change the config](#change-a-host-set-up-earlier).

```
⚠ PHP can keep running the previous release after a deploy. shared/nginx.conf (lines 58, 79, 266) passes SCRIPT_FILENAME through the `current` symlink, PHP remembers where a path led, and nothing reloads PHP after the switch. Use $realpath_root there, then reload nginx: …
```

No worker was behind this time, or PHP could not be asked. The config still means a later deploy will be affected.

```
⚠ PHP may still be running the previous release. 3 of 5 PHP workers asked still resolve `current` to releases/20261208_162511, and will for up to 97 more minutes. If your web server passes PHP the script path through `current`, those workers run the old code until then: …
```

The agent found no nginx config for this tree, for example with Apache or a config kept elsewhere. Check what your web server passes to PHP.

The agent says nothing when it can read neither the config nor PHP.

### When PHP cannot be asked

The agent needs to open the PHP-FPM socket, and PHP needs to read `shared/orbit/`. Both hold on a host set up by `init` with the deploy user in the web server's group. Where they do not, for example with a jailed pool or several PHP versions and no `fastcgi_pass` to tell them apart, the agent reports on the config alone.

### Hosts where the check does not run

On [Maxcluster](../agent/managed-hosts/maxcluster.md) and [Hypernode](../agent/managed-hosts/hypernode.md) the agent reloads PHP-FPM itself after the switch, which empties every worker's cache. The check is skipped there.

## If you cannot change the web server config

Reload PHP-FPM after the switch. A reload starts fresh workers with empty caches.

Set it as the environment's **Post-deploy hook** (Settings → Deploy steps), which runs after the switch:

```bash
sudo systemctl reload php8.3-fpm
```

The deploy user needs to be allowed that one command without a password. See [sudo for service reloads](../agent/systemd.md#sudo-for-service-reloads-optional).

This is second best. Between the switch and the reload PHP still runs the old release, and the reload empties PHP's whole code cache on every deploy.
