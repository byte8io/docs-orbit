---
sidebar_position: 6
title: Native status checks
description: Orbit decides whether setup:upgrade and app:config:import have work by reading the release and a few small tables, without booting Magento.
---

# Native status checks

Before a deploy knows whether it needs a maintenance window, it has to ask two questions: does `setup:upgrade` have work, and does `app:config:import` have work. Magento answers them with `bin/magento setup:db:status` and `bin/magento app:config:status`, and each answer costs a full Magento bootstrap, from about a second on a fast host to more than fifteen on a slow one.

Native status checks answer the same questions from files the release already carries and four small tables, in well under a second and without PHP's Magento stack.

## What is checked

The native check mirrors Magento 2.4's own `setup:db:status` validators one by one, and adds the theme check that `setup:upgrade` performs but `setup:db:status` does not.

| Question | Where Orbit looks |
|---|---|
| Module versions | `setup_version` in each enabled module's `etc/module.xml` vs the `setup_module` table |
| Schema and data patches | `Setup/Patch/Schema` and `Setup/Patch/Data` classes of enabled modules vs `patch_list`, honouring the legacy `PatchVersionInterface` skip rule |
| Declarative schema | the merged `db_schema.xml` of enabled modules (plus the primary `app/etc/db_schema.xml`) vs `information_schema` for every declared table: missing tables, columns, indexes and constraints; column type, nullability, unsigned, identity, length, precision, scale, default value and `ON UPDATE`; whitelisted elements Magento would drop |
| Themes | every registered theme vs the `theme` table, in both directions |
| Config import | the same per-section hash Magento stores in the `flag` table, computed by a short PHP script with no Magento bootstrap |

Enabled modules come from `app/etc/config.php`. Components are discovered the way Magento's autoloader discovers them: composer's `autoload_files.php` plus the `app/code`, `app/design` and `lib/internal` registration globs.

## What happens when Orbit cannot be sure

Anything the native check cannot read, such as a `registration.php` with dynamic code, an unknown column type or a database it cannot reach, makes the answer *unknown*. An unknown answer never guesses: Orbit falls back to Magento's own commands for that deploy and says so in the log.

### How indexes and keys are matched

A `referenceId` in `db_schema.xml` is only a label inside the XML. Magento builds the real name in the database from the table and columns, shortens long names to a hash such as `FK_D54B4ECD…`, and always calls a primary key `PRIMARY`. So Orbit does not look for the `referenceId` in the database. It matches by what the key links (agent 0.17.3 and later):

- **Index**: the same columns in the same order, and the same kind (plain or fulltext).
- **Unique key**: a unique index over the same columns.
- **Primary key**: the table's primary key covers the same columns.
- **Foreign key**: the same column, pointing at the same table and column.

An index or foreign key that is in the database and in a module's `db_schema_whitelist.json`, but matches no declaration, is reported as "to drop", because Magento would drop it.

:::caution Agent 0.17.2 and older
Those versions compared names. On a stock Magento they reported dozens of constraints as missing while `setup:db:status` said the database was up to date (`agree=NO` in the shadow line). Upgrade the agent before you switch native status checks on.
:::

### Column defaults

Orbit compares a column's default the way Magento does: by value, not by spelling (agent 0.17.6 and later). `0` and `0.0000` are the same decimal default, `true` and `1` the same boolean, and MariaDB's `current_timestamp()` is MySQL's `CURRENT_TIMESTAMP`. A timestamp column's `ON UPDATE` is compared too. Text, blob, JSON and date columns carry no default in Magento's comparison, so none is compared.

:::caution Agent 0.17.5 and older
Those versions did not look at defaults. A release whose only schema change was a column default was reported as up to date while `setup:db:status` reported it as pending (`agree=NO` in the shadow line). With native status checks switched on, such a release would not have run `setup:upgrade`. Upgrade the agent before you switch them on.
:::

A small set of properties is deliberately not compared yet: charset and collation, table engine and table comments. A release that changes only those is reported as up to date by the native check while Magento would report pending. The shadow comparison below exists to measure how often that happens.

## Shadow first, then switch

Native status runs on **every** deploy regardless of the setting and writes two lines to the deploy log:

```
status-native: schema=up-to-date versions=up-to-date patches=pending(1: Acme\Blog\Setup\Patch\Data\AddDefaults) themes=up-to-date config=up-to-date (142 ms)
status-shadow: db native=pending magento=pending agree=yes; config native=up-to-date magento=up-to-date agree=yes
```

While the setting is off, Magento still decides and the second line records whether the two sources agreed. A disagreement is logged as a warning with the native detail.

Turn on **Decide upgrades without booting Magento** under Settings → Zero-downtime on the environment once the shadow lines agree for that environment. From then on the native answer decides, the two Magento boots disappear from the deploy, and the config-import pre-check is replaced by the native answer as well.

## Interaction with other features

- **Drift detection.** In native mode a theme-only change still runs `setup:upgrade`, but Orbit knows it is registration work with no schema or data behind it, so it follows the environment's drift setting rather than opening a migration window. A new module with no database footprint no longer triggers `setup:upgrade` at all, matching what Magento's own validators would say.
- **Safe-schema split and migration intelligence** run exactly as before; they analyse the schema diff between releases, while native status answers whether the live database is already there.
- **Config import.** With the setting on, `app:config:import` runs only when a section hash differs, and the deploy log says which section changed.
