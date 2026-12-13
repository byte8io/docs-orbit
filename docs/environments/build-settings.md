---
sidebar_position: 2
title: Build settings
description: How the agent builds a release on the host — when Composer runs, which build steps are skipped when nothing changed, and how locales, themes and jobs reach setup:static-content:deploy.
---

# Build settings

These settings decide how the agent builds a release on the host. You find them under **Settings → Build** on the environment.

They apply when the environment's **Source** is **Git**. With **Artifact** the release arrives built, so the agent runs no Composer, compile or static-content step and none of the settings on this page have an effect. See [Building in CI](/docs/deployments/build-in-ci).

## Composer

**Run composer install** has three choices. Composer runs on `full` deploys only (see [deploy types](/docs/deployments/deploy-types)).

| Dashboard | API value | What the agent runs |
|---|---|---|
| When `composer.lock` changed (default) | `lock-changed` | `composer install --no-dev --optimize-autoloader` when the lock differs from the previous release, `composer dump-autoload --optimize --no-dev` when it is the same |
| On every deploy | `always` | `composer install --no-dev --optimize-autoloader` |
| Never | `skip` | Nothing. For repositories that commit `vendor/`. |

How "changed" is decided: the agent compares the SHA-256 of `composer.lock` in the new release with the one in the release that `current` pointed at when the deploy started. It runs a full install when the two differ, when either file is missing, and on the first deploy to a host.

Notes:

- The agent runs the `composer` it finds first on `PATH`. It looks in `~/bin` and `~/.local/bin` before the system paths, so a Composer 2 binary placed there wins over an old system one.
- The **PHP CLI binary** setting is not applied to Composer. Composer runs on the host's default `php`.
- A failed Composer run fails the deploy. The live release is untouched, because nothing has been switched yet.

## Skip unchanged steps

A build step whose inputs did not change produces the same output as last time. Orbit takes a fingerprint of each step's inputs, compares it with the one saved after the last successful deploy, and on a match reuses the previous release's output through hard links. On a typical store that saves most of a minute per step.

Each step has its own switch, all on by default.

### Composer install

Applies to "When `composer.lock` changed" only. Turned off, the agent runs a full `composer install` on every full deploy, as "On every deploy" does.

### `setup:di:compile`

The fingerprint covers:

- every `.php` and `.xml` file under `app/code`
- `app/etc/di.xml` and `app/etc/config.php`
- `vendor/composer/installed.json`, which changes whenever Composer installs a different package version
- `.php` and `.xml` files under `vendor/` that are committed to your repository

On a match the agent links `generated/` from the previous release into the new one.

The compiler runs regardless when:

- the deploy runs a database upgrade (`setup:upgrade`)
- it is the first deploy to the host
- the deploy was started with **Force a full rebuild**
- the fingerprint differs or cannot be computed

### `setup:static-content:deploy`

The fingerprint covers:

- every file under `app/design` and `lib/web`
- every file in a `view/` or `i18n/` directory under `app/code`
- `vendor/composer/installed.json`
- files in `view/`, `i18n/` and `web/` directories under `vendor/` that are committed to your repository
- the environment's **Locales** and **Themes** settings

On a match the agent links `pub/static/` from the previous release. It then checks that the result is complete, and runs a fresh build when the previous release's static content is missing, cannot be linked, or lacks the files Magento needs to load the admin.

A fresh build also runs on the first deploy, with **Force a full rebuild**, and when the fingerprint differs or cannot be computed.

### When a deploy misses a change

The fingerprints cover files in the release. They do not cover anything in the database, such as a theme assigned in the admin, or files outside the paths listed above.

If a deploy went live without picking up a change:

1. Start the next deploy with **Force a full rebuild** ticked in the Deploy dialog, or `orbit-agent deploy --force-rebuild` on the host. It ignores all three switches for that one deploy.
2. If the same step misses changes again, turn its switch off for the environment.

## Static content

Three settings shape the `setup:static-content:deploy` command:

```bash
bin/magento setup:static-content:deploy -f --content-version=<timestamp> \
  --jobs=4 --theme=Magento/luma --theme=Magento/backend en_US en_GB
```

| Setting | Becomes | When blank |
|---|---|---|
| **Locales** | One argument per locale. Separate them with spaces. | A new environment starts with `en_US`. |
| **Themes** | One `--theme=` flag per theme, written as `Vendor/name`. Separate them with spaces or new lines. | No `--theme` flag: Magento builds every theme. |
| **Parallel jobs** | `--jobs=N`, from 1 to 64. | No `--jobs` flag: Magento's default. |

List every locale your store views use. A locale that is missing here has no static files, and the storefront or admin for that locale loads without CSS and JavaScript.

After the build the agent checks the result before it lets the release go live: the command's exit code, the `deployed_version.txt` file, and the admin's `require.js` for each locale. A build that Magento reported as successful but left incomplete fails the deploy at this point, with the live release untouched.

## Parallel build

**Build generated code and static content in parallel** (on by default) runs `setup:di:compile` and `setup:static-content:deploy` side by side when a deploy needs both. See [build parallelism](/docs/zero-downtime/overview#build-parallelism) for how the two are kept apart and when to turn it off.
