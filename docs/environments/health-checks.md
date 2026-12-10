---
sidebar_position: 4
title: Health checks
description: The URL Orbit hits after the symlink swap to decide whether to keep or roll back. Pick a path that actually exercises Magento boot.
---

# Health checks

After every successful symlink swap, the agent hits the environment's **Health Check URL**. Non-2xx response → automatic rollback. The choice of URL matters more than people expect.

## What it does

```
1. ln -sfn releases/<NEW> current     (atomic swap)
2. cd current && bin/magento cache:flush
3. GET "$HEALTH_CHECK_URL"              (up to 3 attempts, 2 seconds apart)
   - 2xx on any attempt → deployment marked complete
   - non-2xx, timeout or connection refused on all three → rollback
```

Rollback flips the symlink back, runs `cache:flush` again on the previous release, and disables maintenance mode if it was enabled. The site is back up in seconds. ([rollback](/docs/deployments/rollback))

### Where you see the result

In agent releases after 0.19.3 the check has a row of its own:

- `orbit-agent deploy --stream` prints `✓ check health` when it passes. When it fails, that row gets the `✗`, with what the agent did next under it:

  ```
    ✗ check health         6s
        ↳ Auto-rollback: reverting to /var/www/magento/releases/20261209_205453
        ↳ Auto-rollback completed

  ✗ deploy failed · Staging · Health check failed: all 3 attempts failed, last error: HTTP 500 Internal Server Error
  ```

- The [deploy email](/docs/deployments/notifications) and the evidence record list it in the timeline as **Running the health check**.

In 0.19.3 and earlier a passing check prints nothing in the stream, and a failing one is shown against the row before it, usually `release traffic`. The closing line names the real reason in every release.

## Recommended choices

**Best: a path that hits PHP-FPM and exercises a tiny Magento boot.**

Magento ships `pub/health_check.php` exactly for this — `bin/magento maintenance:status`-aware, returns 200 + `OK` when boot succeeds, 503 when maintenance is on, 500 when boot fails. Out-of-the-box default in the environment form:

```
http://127.0.0.1/health_check.php
```

The hostname is `127.0.0.1` because the agent runs on the same host — no need to round-trip through your load balancer, no DNS resolution lag, no nginx caching.

## Behind HTTP Basic Auth or a name-based vhost (v0.7.1+)

The loopback `http://127.0.0.1/health_check.php` is ideal, but two common staging setups break it:

1. **HTTP Basic Auth** — the site is behind `auth_basic` (a staging password wall), so every request is `401`.
2. **Name-based vhost** — nginx serves the site under `server_name staging.example.com`, so a loopback request with `Host: 127.0.0.1` doesn't match it and lands on the default server block → `404`.

Rather than hand-adding an internal nginx server block, set two optional fields on the environment (Operations tab):

| Field | What the agent sends | Use when |
|---|---|---|
| **Health Check Host** | `Host: staging.example.com` | the site is a name-based vhost, so the loopback request routes to the right server block |
| **Health Check Basic Auth** (`user:pass`) | `Authorization: Basic …` | the endpoint is behind HTTP Basic Auth |

With both set, you keep the fast, dependency-free loopback URL — no public-IP hairpin, no DNS, no TLS. For example, for a staging site at `staging.example.com` behind basic auth:

```
Health Check URL:        http://127.0.0.1/health_check.php
Health Check Host:       staging.example.com
Health Check Basic Auth: deploy:s3cr3t
```

:::note
**Health Check Basic Auth** is a secret. It's write-only in the dashboard (never read back — the form shows only whether one is stored) and is stored as text for now (encrypt-at-rest is on the roadmap, same as deploy keys). Needs agent **v0.7.1+** on the host.
:::

## What to avoid

| URL | Why it's bad |
|---|---|
| Static file (`http://127.0.0.1/favicon.ico`) | Returns 200 if nginx is up. Says nothing about whether Magento boots. A broken `env.php` or missing extension would still pass. |
| Public hostname (`https://your-store.example.com/`) | Round-trips through load balancer / DNS / CDN. Slower, may hit a cached response, may fail when the LB isn't aware of the host yet. |
| Public homepage | Often 100s of database queries. Slow (timeout risk) and not robust — a single broken block returns 200 with an error in the middle of the page. |
| `/admin/` | Auth-protected. 302 to login. 302 is not 2xx; rollback would trigger. |
| Anything CDN-cached | A cached 200 from the old release would mask a broken new release. |

## Custom health endpoints

Sometimes the Magento default isn't enough — you want to verify cron is running, queues are draining, a third-party module is configured. Roll your own thin PHP file at `pub/orbit-health.php`:

```php
<?php
require __DIR__ . '/../app/bootstrap.php';

use Magento\Framework\App\Bootstrap;
$bootstrap = Bootstrap::create(BP, $_SERVER);
$objectManager = $bootstrap->getObjectManager();

// Exercise something specific
$config = $objectManager->get(\Magento\Framework\App\Config\ScopeConfigInterface::class);
$urlKey = $config->getValue('web/unsecure/base_url');

if (!$urlKey) {
    http_response_code(500);
    echo "base_url not set";
    exit;
}

http_response_code(200);
echo "OK";
```

Then set the environment's health check URL to `http://127.0.0.1/orbit-health.php`.

**Keep the check fast (under 1 second) and side-effect-free.** Cron checks, queue depth checks, DB integrity — fine inside the request. Sending emails, writing files, calling third-party APIs — no.

## Timing

The agent makes up to three attempts, two seconds apart, and waits up to 10 seconds for each answer. The first 2xx passes the check. Most Magento health endpoints respond in under 100ms.

A release that fails the check on every attempt is live for a few seconds before the rollback: about seven on a test host where each attempt answered 500 at once, and up to about 34 if every attempt times out.

If your check is genuinely slow (it shouldn't be, but say you're warming a complex page cache): consider running the warming in a separate post-deploy hook and keeping the health check trivial. The attempts and the 10 seconds are hardcoded — there's no per-environment override.

## Disabling

You can't disable the health check entirely — every deploy hits the URL. If your URL temporarily 500s after deploy (e.g. you're seeding a fresh test environment and Magento isn't ready yet), use **manual deploy mode**: trigger from the dashboard with the **"Skip health check"** option (only available to environment owners; see PROGRESS for the timeline on this UI).

In a real production environment, you want the health check on. Disabling it is the equivalent of disabling the smoke alarm in your kitchen.

## Multi-host setups

When you have multiple agents on one environment (rare; see [agent tokens](/docs/environments/agent-tokens#multiple-agents-on-one-environment)), each agent runs its own health check against its own loopback. There's no cross-host coordination — each agent decides independently whether its deploy succeeded.

Multi-host fan-out (one deploy → N agents) is a roadmap item; the design is for per-host health checks with an aggregated dashboard view.
