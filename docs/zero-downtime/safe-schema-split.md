---
sidebar_position: 5
title: Safe-schema split
description: Apply backward-compatible schema changes with the store open and shrink or skip the migration window.
---

# Safe-schema split

Most Magento releases that touch the database are **additive**: a new table for a new module, a nullable column, an index. Old code keeps working on the new schema, and MySQL applies the change without blocking writes. For those releases a maintenance window, or even a traffic hold, buys nothing.

With the safe-schema split on, Orbit applies the additive schema **before** any window, with the store open, and the window covers only what remains.

## What qualifies

Orbit classifies every change in the release's declarative schema (`db_schema.xml`) on a second axis next to the lock-cost forecast from [Migration Intelligence](./migration-intelligence): *does the old release keep working while this change is applied?*

| Change | Live-safe | Why |
|---|---|---|
| New table | yes | nothing reads it yet |
| New column, nullable or with a default | yes | old inserts still succeed |
| New non-unique index | yes | InnoDB builds it online |
| Column widened (longer varchar, larger precision, NOT NULL to nullable) | yes | existing rows and writes stay valid |
| New column, NOT NULL without default | no | old code's inserts would fail |
| Unique, foreign or primary key | no | old writes can violate it |
| Dropped or renamed column, table, index or constraint | no | old code still reads it until the swap |
| Narrowed type, length, precision or scale | no | data loss risk |
| Schema patches (`Setup/Patch/Schema`) and legacy setup scripts | no | arbitrary PHP |

A change the parser cannot read counts as not live-safe.

## What happens

| Release | Window |
|---|---|
| Every schema change is live-safe, no data patches | **No window.** Schema and data upgrade run before the swap with the store open. The deploy shows the **Zero-downtime** chip. |
| Every schema change is live-safe, data patches pending | Schema runs open. Then the hold or maintenance window covers `setup:db-data:upgrade` and config import only. The deploy shows **Schema live · data window**, or **Traffic held** when the buffer measured a hold. |
| Any change is not live-safe | Today's behaviour: the whole upgrade runs inside the window. |

Before applying anything live, Orbit checks the live database against the diff: the tables the diff touches must look the way the previous release left them. If someone added a column by hand, or a previous run was interrupted, the gate fails and the deploy falls back to a full window.

## If the live step fails

Nothing was swapped and no window was opened, so there is nothing to roll back. The deploy fails with the old release still serving and the error prefixed `schema step (store open)`. What was applied is additive by construction. The next deploy re-plans from the live database.

## Turning it on

The switch is per environment, under **Magento** settings: *Apply additive schema changes with the store open*. It is off by default.

The classifier runs on every deploy regardless. The deploy log always says what the split would do, for example:

```
Safe-schema split (shadow — switch off for this environment): 3 additive schema change(s) run with the store open; no data patches — no window needed
```

Turn it on for an environment once that line has matched what you expected on a few releases. A [forecast dry run](/docs/deployments/deploy-types#triggering-with-a-specific-type) prints the same verdict without deploying.

## Classifier misses

In the no-window case Orbit samples Magento's `patch_list` before and after the upgrade. If a data patch ran that the file diff did not predict, the deploy log says so and the deployment's migration card shows *classifier miss*. The deploy itself is unaffected, since the health check and auto-rollback follow as usual, but the miss is the signal to keep the switch off for that codebase and tell us.

## Where it shows

- Deployment list and detail: the window chip.
- Deployment detail, Traffic Hold card: the plan line and a *Live-safe* column per schema change.
- [Evidence record](/docs/deployments/triggering#what-gets-recorded): `migration.split_plan`, `migration.split_reason` and `migration.schema_live_changes` (schema version 3).
