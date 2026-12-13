---
sidebar_position: 3
title: Building in CI
description: Build the release once in GitHub Actions and let Orbit deploy the finished tarball. What the build needs, a working workflow, and the two mistakes that fail the first run.
---

# Building in CI

By default the Orbit agent builds on the host: it fetches the commit, then runs Composer, `setup:di:compile` and `setup:static-content:deploy` there. With **Artifact** source provisioning you build once in CI instead. The host downloads the finished tarball, checks its SHA-256, extracts it and goes live. It runs no Composer, compile or static-content step of its own.

Use it when the build is heavy for the host, or when one build should go to several hosts or from staging to production unchanged.

## How it works

1. Your CI job builds the release in its checkout.
2. `orbit-agent build-and-upload` packs the directory, uploads it to Orbit's artifact storage and starts the deploy. The [`byte8io/orbit-deploy`](https://github.com/byte8io/orbit-deploy) GitHub Action wraps that command.
3. The agent on the host downloads and verifies the tarball, extracts it into a new release directory, links the shared files and directories, runs any database upgrade, and switches the release live as usual.

Set the environment's **Source** to **Artifact** first, under Settings → Source. An Artifact environment refuses a deploy that brings no artifact. A Git environment does not use an uploaded artifact: it builds the commit on the host as before.

## What the tarball must contain

Everything the store needs to run, already built:

- `vendor/`
- `generated/` (from `setup:di:compile`)
- `pub/static/` (from `setup:static-content:deploy`)
- `app/etc/config.php`

And it must **not** contain `app/etc/env.php`. That file is the store's own, kept in `shared/` on each host.

## Before the first build

### 1. Put scopes and themes in `config.php`

A CI runner has no database, and Magento cannot build static content without knowing the store's websites and themes. With a `config.php` that lists modules only, the build stops with:

```
The default website isn't defined. Set the website and try again.
```

On the store, run once:

```bash
bin/magento app:config:dump scopes themes
```

Commit the resulting `app/etc/config.php`. This is Adobe's [pipeline deployment](https://experienceleague.adobe.com/en/docs/commerce-operations/configuration-guide/deployment/technical-details) setup. From then on websites, stores, store views and themes are defined in `config.php`, so they can no longer be added or changed in the admin; change them locally, dump again and commit.

### 2. Keep `env.php` out

While it builds on a machine with no installation, Magento writes a small stub `app/etc/env.php`. If that stub is packed, it takes the place of the host's real `env.php` and the deploy fails with:

```
No information is available: the Magento application is not installed.
```

Delete the file after the build, as the workflow below does. Agents after 0.19.1 also leave `app/etc/env.php` out of every artifact and always prefer the host's copy.

## GitHub Actions workflow

Save an Orbit [personal access token](/docs/api/personal-access-tokens) as the repository secret `ORBIT_PAT` and the environment's ID as the repository variable `ORBIT_ENV_ID`.

```yaml
name: Deploy

on:
  push:
    branches: [main]

concurrency:
  group: orbit-deploy
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      # Same PHP minor as the host.
      - uses: shivammathur/setup-php@v2
        with:
          php-version: '8.4'
          extensions: bcmath, gd, intl, pdo_mysql, soap, sockets, sodium, xsl, zip
          coverage: none

      # Needs your repo.magento.com keys as COMPOSER_AUTH.
      # Leave this step out if vendor/ is committed.
      - run: composer install --no-dev --optimize-autoloader --no-interaction
        env:
          COMPOSER_AUTH: ${{ secrets.COMPOSER_AUTH }}

      - run: php -d memory_limit=-1 bin/magento setup:di:compile
      - run: php -d memory_limit=-1 bin/magento setup:static-content:deploy -f --jobs 4 en_US en_GB

      # The stub written during the build must not be shipped.
      - run: rm -f app/etc/env.php

      - uses: byte8io/orbit-deploy@v1
        with:
          env-id: ${{ vars.ORBIT_ENV_ID }}
          pat: ${{ secrets.ORBIT_PAT }}
          source-dir: '.'
          exclude: |
            .git
            .github
            ./dev/tests
            ./app/etc/env.php
            ./var/view_preprocessed
            ./var/cache
            ./var/page_cache
            ./var/log
            ./var/tmp
            *.log
```

List every locale your store views use on the `setup:static-content:deploy` line. The job waits for the deploy and fails if the deploy fails.

## What to expect

Measured on a test store (Magento 2.4.9, 391 modules, three frontend themes, two locales, `vendor/` committed):

| Step | Time |
|---|---|
| `setup:di:compile` on the runner | about 20 s |
| `setup:static-content:deploy` on the runner | about 22 s |
| Tarball | 272 MB |
| Download and verify on the host | 4 s |
| Extract on the host | 23 s |
| Whole deploy on the host, no database changes | 36 s |
| Whole GitHub job | 3 min 15 s |

Each release is a full copy on the host (about 1.3 GB here), where a git-mode deploy shares unchanged build output between releases. Allow for that in *Releases to keep*.

## Removing unused artifacts

An upload that no deployment ended up using stays in storage: a CI job that failed between the upload and the deploy leaves one behind.

Turn on **Delete unused artifacts daily** under Settings → Source and Orbit clears them once a day. It removes an artifact of this environment only when both are true:

- no deployment of the environment refers to it, whatever that deployment's status
- it was uploaded more than an hour ago, so an upload that is still on its way to a deploy is safe

An artifact that a deployment refers to is never removed, however old, so **Redeploy** and **Promote** keep working for every deployment in your history.

The switch is off for a new environment.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Build: `The default website isn't defined` | `config.php` has no scopes | [Dump scopes and themes](#1-put-scopes-and-themes-in-configphp) and commit. |
| Deploy: `the Magento application is not installed` at `setup:db-schema:upgrade` | The tarball carried an `env.php` | [Keep `env.php` out](#2-keep-envphp-out). |
| Deploy refused: `Environment is in artifact mode` | The deploy was started without an artifact | Start it from CI with `build-and-upload` or the action, or switch the environment back to Git. |
| The host still runs compile and static content | The environment is in Git mode, so the uploaded artifact is not used | Switch source provisioning to Artifact. |
| Store pages unstyled after the deploy | A locale or theme was not built | Add the missing locale to the static-content line. |
