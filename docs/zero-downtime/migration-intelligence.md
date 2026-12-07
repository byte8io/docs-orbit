---
sidebar_position: 4
title: Migration Intelligence
description: Orbit predicts how long setup:upgrade will block before it runs — a classified diff of your declarative schema, sized against your real table row counts.
---

# Migration Intelligence

The scariest unknown in a Magento deploy is a one-liner: **how long will `setup:upgrade` block?** Ten seconds is a non-event; four minutes at 2 PM is an incident. Historically you found out by running it.

Orbit answers the question **before the window opens**. When a deploy needs `setup:upgrade` (v0.10.0+), the agent analyses the pending migration and writes into the deploy log:

```
Migration analysis: 1 blocking, 1 instant, 1 online; 0 data patch(es); predicted hold ~79s (confidence: medium)
  forecast basis: ~12s fixed (measured on this host over the last 5 migration deploy(s)) + ~66.1s table changes (general rate; not measured on this host yet)
  schema: sales_order_item.weight AddColumn → Instant (~0.1s, 2100000 rows)
  schema: sales_order_item.label ModifyColumn → Copy (~55.5s, 2100000 rows, 900 MB)
  schema: acme_widget ACME_WIDGET_SKU AddIndex → Inplace (~10.5s, 2100000 rows)
```

The full classified change table also lands on the deployment record in the dashboard, and the prediction drives the [traffic hold](./traffic-hold.md) waiting page's countdown.

Nothing about the analysis blocks or changes the deploy — it's a forecast, not a gate.

## How it works

Magento's **declarative schema** makes this statically answerable. Every module declares its target schema in `etc/db_schema.xml`, and `setup:db-schema:upgrade` reconciles the live database against the merged union of those files. So "what will this deploy do to my database" is a diff:

1. **Merge** every `db_schema.xml` across `app/code` and `vendor` in the *currently live* release — that's (a very good proxy for) your current DB structure.
2. **Merge** the same set in the *new* release.
3. **Diff** the two, table by table, column by column.
4. **Classify** each change against how MySQL 8 (InnoDB) actually executes DDL:

| Change | MySQL algorithm | Cost |
|---|---|---|
| New table, dropped table | metadata | ~0s |
| **Added column** | INSTANT; a rebuild when the table has a fulltext index | ~0s regardless of table size; with a fulltext index, slower than a copy of the same table |
| Dropped index / constraint | metadata | ~0s |
| Added index | INPLACE (online) | grows with rows; non-blocking but IO-visible |
| Dropped column | INSTANT on MariaDB 10.4+ and MySQL 8.0.29+; INPLACE (rebuild) on older servers, for an indexed column, or on a table with a fulltext index | ~0s when instant, otherwise grows with rows and data size |
| **Changed column type, or a shorter length** | COPY | the slow, blocking class — grows with rows and data size |
| Longer `varchar` | metadata while the length still fits the same number of length bytes; COPY when it crosses 255 bytes | ~0s, or a full copy |
| Column default or comment changed, nothing else | metadata | ~0s |
| Column changed between NULL and NOT NULL | INPLACE (rebuild); on MySQL a change to NOT NULL is a COPY | about 40% of a copy; a full copy for NOT NULL on MySQL |
| Added unique or primary key | INPLACE | grows with rows |
| Added foreign key | metadata when the column is already indexed; otherwise an index build | ~0s, or grows with rows |

Two notes on that table (agent 0.17.3 and later):

- **Dropped columns.** The agent asks the database for its version. It only assumes an instant drop when the column is not part of any index and the table has no fulltext index. In every other case it keeps the slower rebuild estimate.
- **Foreign keys.** Magento applies declarative schema with foreign-key checks switched off, so the database does not re-check existing rows against a new foreign key. The only row-sized work is the index the database creates when the column has none.

Five more, measured on our test server and built into agent versions after 0.17.4:

- **Longer `varchar`.** `varchar(32)` to `varchar(50)` added nothing to the schema step. `varchar(32)` to `varchar(100)` was a 30-second copy of a 716 MB table, because 100 characters need more than 255 bytes in utf8mb4. `db_schema.xml` does not say which character set a column uses, so the agent only calls a longer `varchar` free when it stays on the same side of 255 bytes at both 3 and 4 bytes per character.
- **NULL and NOT NULL.** On MariaDB, changing only whether a column allows NULL rebuilds the table in place. That took 9 seconds where a copy of the same table took 19 to 39. We have not measured this on MySQL, Percona Server or Aurora, so there the agent follows the MySQL manual: a change to NULL is an in-place rebuild, and a change to NOT NULL is a copy, because MySQL only does it in place under a strict SQL mode and Magento runs its schema setup without one (agent 0.17.5 used the faster figure for both directions on every server).
- **Fulltext indexes.** A table with a fulltext index is rebuilt for any added or dropped column, and the fulltext index is rebuilt with it. Agent 0.17.4 and older forecast an added column there as instant. On our test server that rewrite ran about 1.4 times slower, for its size, than a plain copy, so it is learned as its own kind of work (agent 0.17.6 and later; 0.17.5 put it in the copy rate, which moved copy forecasts by up to 9 seconds).
- **Default or comment only.** A column whose only change is its default value or its comment added nothing to the schema step (16 to 19 seconds, the same as with nothing to do), in both directions. Agent 0.17.5 and older cost it as a copy: on our test server that was a 73-second forecast for a 37-second window. Measured on MariaDB; the MySQL manual lists a new default as instant as well.
- **One statement per table.** Magento sends all changes to one table as a single `ALTER TABLE`. A table that is copied or rebuilt is rewritten once, however many of its columns change, and that rewrite builds new indexes too. The agent costs the heaviest rewrite and marks the other changes on that table as done by it. Agent 0.17.4 and older added them up.

5. **Size** the row-dependent classes with your actual table sizes: the agent reads DB credentials from the release's own `app/etc/env.php` and queries `information_schema.tables` for the approximate row count and data size of just the changed tables. (The password travels via `MYSQL_PWD`, never the process list; the lookup is read-only and best-effort — if it fails, conservative per-class defaults keep the estimate usable.)

How the size turns into seconds (agent versions after 0.17.3):

- **An index build grows with the row count.** The width of the rows makes no measurable difference.
- **A table copy or rebuild grows with rows and with data size.** On our test server the same 2 million rows took 10 seconds to copy at 249 MB and 29 seconds at 984 MB. Agent versions up to 0.17.3 counted rows only, so they over-predicted narrow tables and could under-predict wide ones such as `sales_order`.
- **An in-place rebuild is costed at 40% of a copy of the same table** (agent versions after 0.17.4). We have measured it at one table size only.

## The fixed cost of a window

Even with nothing to migrate, a window has a cost: Magento boots twice (`setup:db-schema:upgrade`, then `setup:db-data:upgrade`) and compares its whole declared schema with the database each time. That takes a few seconds on a fast host and half a minute on a slow one, and it is the same for every release.

So the predicted hold is **fixed cost + table changes**, and the agent measures the fixed cost on your host instead of assuming it (agent 0.17.3 and later):

- **After each deploy with a migration**, the agent saves how long the two upgrade commands and the window took to `shared/orbit/forecast-history.json`. It keeps the last ten deploys.
- **The next forecast** uses the middle value of the last five. Deploys where a step did real work are left out, so one heavy release doesn't inflate the figure. When two values are in the middle, the agent takes the faster one (agent versions after 0.17.4): a step can be slowed by work the forecast missed, never sped up.
- **On the first deploy**, before any history exists, the agent estimates each step from the `setup:db:status` check it has just run in the same deploy. That check does the same boot and the same schema comparison.

The second log line says which of these the number came from:

```
forecast basis: ~12s fixed (measured on this host over the last 5 migration deploy(s)) + ~63.1s table changes
forecast basis: ~34s fixed (estimated from this deploy's database status check; no earlier migration deploy measured on this host yet) + ~0.2s table changes
```

Agent versions up to 0.17.2 used a fixed 3 seconds here, which was too low on slower hosts.

## Your host's own speed for table changes

How fast a server copies a table or builds an index also depends on the server. The agent starts from general rates that are on the slow side, then corrects them with what your host measures (agent versions after 0.17.3):

- **When a deploy's schema step is mostly one kind of table work** (a copy, an in-place rebuild, an index build, or a rewrite of a table with a fulltext index), the agent compares how long that work took with what it had estimated, and saves the ratio in `shared/orbit/forecast-history.json`. Each kind has its own rate (agent versions after 0.17.4; the single rate that 0.17.4 saved for copies and rebuilds together is discarded on upgrade and learned again).
- **The next forecast** multiplies its estimate for that kind of work by the middle value of the last five ratios.
- **Small or mixed changes teach nothing.** A change estimated under 5 seconds, or measured under 2, is within the normal run-to-run variation of the schema step, so it is not used.

The end of the second log line says which rate was used:

```
+ ~66.1s table changes (general rate; not measured on this host yet)
+ ~31.4s table changes (at the rate measured on this host)
```

Nothing is appended when the release has no row-sized change.

## Confidence levels

| Confidence | Meaning |
|---|---|
| `high` | No data patches; every row-dependent change was sized with a real row count; the fixed cost was measured on this host in at least three earlier deploys; and the table changes are either small (under 5 seconds in total) or costed at a rate this host has measured at least twice, with measurements that agree (the slowest within 1.5 times the fastest). |
| `medium` | No data patches, but some row counts were unavailable (class defaults used), or the fixed cost has been measured fewer than three times, or 5 seconds or more of table changes are costed at a rate this host has not measured twice yet, or its measurements disagree. |
| `low` | The release ships **changed or new data patches** (`Setup/Patch/Data/*.php`). Patches are arbitrary PHP — a patch that backfills 5M rows can dwarf every DDL estimate. Changed patches are listed by name so you can review them. Also `low`: the fixed cost has never been measured on this host, so it is an estimate. |

Treat a `low`-confidence forecast as "at least this long."

## What to do with a big prediction

- **Prediction fits your [hold budget](./traffic-hold.md)** → deploy whenever you like; snippet-wired visitors won't see an error.
- **Prediction exceeds the budget** → the deploy log warns you *before* the migration runs. Parked visitors will degrade gracefully to the waiting page — nothing breaks — but for a genuinely long migration, schedule a quiet window, or restructure the change:
  - A `COPY`-class type change on a huge table is the usual culprit. Consider the [forward-compatible two-deploy pattern](./maintenance-window.md#forward-compatible-migrations): add the new column (INSTANT), dual-write, migrate data gradually, drop the old column later.
  - Index additions are online in MySQL 8 — the site keeps serving during them; the estimate reflects IO time, not downtime.

## Check a release before you deploy it

`orbit-agent cutover --release <name> --forecast-only` runs the same analysis against a release that is already built on the host, prints the verdict, and stops. It never opens a window and never touches `current`.

```bash
orbit-agent cutover --release 20261207_101500 --forecast-only
orbit-agent cutover --release 20261207_101500 --forecast-only --max-hold-secs 60   # CI gate
```

`--max-hold-secs` exits non-zero when the prediction is above the limit, so a pipeline can hold a release back for a quiet window.

The prediction is the whole window, fixed cost included. Set the limit above your host's fixed cost, which the `forecast basis` line shows. Agent 0.17.2 and older counted the fixed cost as 3 seconds, so a limit chosen on those versions is probably too low now.

## Limitations (honest edition)

- The old release's schema files are a proxy for the live DB. If someone changed the DB out-of-band (manual `ALTER`, third-party installer), the diff won't see it — but then `setup:upgrade` behaviour was already unpredictable.
- `information_schema.table_rows` is an InnoDB estimate (can be ±10–20%). Good enough for "10s vs 4 minutes"; don't read it as a benchmark.
- The general rates are deliberately on the slow side: about half the speed of our own modest test server. Until your host has measured its own rate, expect table changes to finish sooner than predicted.
- The rates were measured on tables that fit in the database's memory. A table much larger than the InnoDB buffer pool will copy more slowly than the general rate assumes; the host's own measured rate corrects that only after such a change has run once.
- The same table change does not always take the same time on the same server. On our test server one copy of one 716 MB table took between 19 and 39 seconds within a morning. We traced it to memory: that server keeps part of the database's memory in swap, and a copy that had to read about 500 MB back from swap took 32 to 34 seconds where the same copy otherwise took 21 to 24. After we gave that server more memory nothing went to swap, and the same copy took 15 to 19 seconds once the database was warm. A host with enough memory for its database varies less. The forecast uses the middle of what the host measured, and it stays at `medium` while the measurements are that far apart.
- Two or more new indexes on a table that is not rebuilt are costed one by one, although the database builds them in one pass.
- The fixed cost is learned per host, so the first one to three forecasts on a new host (or after deleting `shared/orbit/forecast-history.json`) are less reliable than later ones. The confidence level says so.
- With the [safe-schema split](./safe-schema-split) switched on, the schema step runs before the window, but the prediction still counts it. Read the prediction as an upper bound there.
- Every rate and rule above was measured on MariaDB 11.4. MySQL, Percona Server and Aurora MySQL follow the MySQL documentation where the two agree, and the slower assumption where we have not measured. Aurora reports its version in its own format, which the agent reads as an old MySQL 8.0, so on Aurora a dropped column is costed as a rebuild even where it would be instant.
- Data patches are listed, not costed. There is no static analysis that can predict arbitrary PHP; anyone claiming otherwise is guessing too.

## From forecast to fewer windows

The forecast tells you how long the window will be. The [safe-schema split](./safe-schema-split) uses the same analysis to make most windows not happen: when every schema change is backward compatible, the schema is applied with the store open and the window covers data patches only, or does not open at all.

## Where the results appear

- **Deploy log** — summary line plus per-change detail while the deploy runs.
- **Deployment detail page** — the classified change table (algorithm, rows, estimate), predicted vs. **measured** hold when [traffic hold](./traffic-hold.md) is enabled, and the data-patch list.
- **Waiting page** — visitors held during the migration see a live countdown fed by the prediction.
