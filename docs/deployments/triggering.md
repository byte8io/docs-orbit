---
sidebar_position: 2
title: Triggering deploys
description: Three ways to trigger a deploy — dashboard click, agent CLI, GraphQL API. Plus the live task list in your terminal and the --watch flag for CI.
---

# Triggering deploys

Three ways to fire a deploy. All of them produce identical results — same task, same execution, same audit trail.

## 1. Dashboard

Environment page → **Deploy**. Fill in:

- **Type**: `code` or `full`. ([deploy types](/docs/deployments/deploy-types))
- **Version**: leave blank (auto-generated) or set your own label (e.g. release tag).
- **Git Ref**: leave blank (uses the env's branch) or pin to a SHA / tag / branch.

Click Deploy. The task is queued; the agent picks it up on its next poll (≤5s). The page switches to live log streaming.

Best for: ad-hoc deploys, the first deploy on a new environment, anyone without shell access to the host.

## 2. Agent CLI (on the host)

If you have SSH to the host, `orbit-agent deploy` triggers from the command line:

```bash
ssh prod 'orbit-agent deploy'                                     # code deploy, branch=main
ssh prod 'orbit-agent deploy --type full'                         # full pipeline
ssh prod 'orbit-agent deploy --type code --git-ref abc1234'       # specific commit
ssh prod 'orbit-agent deploy --type full --git-ref v3.0.1'        # specific tag
ssh prod 'orbit-agent deploy --version "hotfix-2026-05-16"'       # custom version label
```

The agent talks to the same control plane endpoint the dashboard uses. The deploy still shows up in the dashboard's deployment history.

### Watching the deploy from your terminal

What `orbit-agent deploy` does after it queues the deploy depends on how you run it:

| How you run it | What you get |
|---|---|
| In an interactive terminal | A live task list: each phase with its duration and the reason for any skipped step, then a pass or fail summary. |
| With `--stream` | The same task list, even when the output is not a terminal. |
| With `--watch` | Status changes only, no task list. Made for CI scripts. |
| Piped or over plain `ssh host '…'`, with neither flag | Returns as soon as the deploy is queued. |

```bash
ssh -t prod 'orbit-agent deploy --type full'        # -t gives ssh a terminal, so you see the task list
ssh prod 'orbit-agent deploy --type full --stream'  # task list without a terminal
ssh prod 'orbit-agent deploy --type full --watch'   # CI: wait for the result
```

The output names the environment, so you can tell two terminals apart:

```
Deployment scheduled
  environment:  Staging
  instance:     staging
  id:           d482ccad-2b7b-456e-a612-c59c3f760feb
  type:         full
  version:      20261210_101718
  git_ref:      staging

▸ deploy full · Staging · release 20261210_101718
  ✓ update code          19s  git archive
  …
✓ successfully deployed · Staging · release 20261210_101718 · 1m55s
```

`environment` is the name from the dashboard. `instance` is the agent instance you chose with `--name`; it is left out when the agent has no name or when both names are the same. This needs an agent and a server newer than 0.19.4. An agent talking to an older server shows the instance name in place of the environment name.

The task list and `--watch` both block until the deploy completes or fails, and the exit code is 0 on success and non-zero on failure. Use either one in a script that should fail when the deploy fails.

## 3. GraphQL API

For CI/CD or your own tooling, use the GraphQL endpoint with a [Personal Access Token](/docs/api/personal-access-tokens).

```bash
curl -X POST https://orbit.byte8.io/graphql \
  -H "Authorization: Bearer $ORBIT_PAT" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "mutation Create($input: CreateDeploymentInput!) { createDeployment(input: $input) { id status } }",
    "variables": {
      "input": {
        "environmentId": "9f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f",
        "deployType": "full",
        "gitRef": "abc1234"
      }
    }
  }'
```

Returns the deployment ID; poll `deployment(id:)` for status, or subscribe via the dashboard's per-deploy log viewer.

`environmentId` is the last part of the environment's dashboard address (`orbit.byte8.io/dashboard/environments/<id>`). `deployType` is a string, `"full"` or `"code"`.

## GitHub Actions

The two patterns. Pick one based on your appetite for SSH-from-CI vs API-from-CI.

### Pattern A: SSH to host

Simple if you already have SSH access from your CI runners:

```yaml
- name: Deploy to production
  run: ssh prod 'orbit-agent deploy --type full --git-ref ${{ github.sha }} --watch'
```

Pros: no PAT to manage, the deploy blocks until done, exit code propagates.
Cons: requires an SSH key in your CI secrets, and your runners must reach prod.

### Pattern B: GraphQL via PAT

Cleaner separation — no SSH from CI at all:

```yaml
- name: Trigger deploy
  env:
    ORBIT_PAT: ${{ secrets.ORBIT_PAT }}
  run: |
    curl -fsSL -X POST https://orbit.byte8.io/graphql \
      -H "Authorization: Bearer $ORBIT_PAT" \
      -H "Content-Type: application/json" \
      -d '{
        "query": "mutation { createDeployment(input: { environmentId: \"9f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f\", deployType: \"full\", gitRef: \"'"${{ github.sha }}"'\" }) { id } }"
      }'
```

The CI job exits as soon as the deploy is queued. To block on completion, poll `deployment(id:)` in a follow-up step; a full workflow that does both is on the [Personal Access Tokens](/docs/api/personal-access-tokens#github-actions) page. (Or just `ssh prod 'orbit-agent deploy --watch'` instead — pragmatic combo.)

## Scheduling

There's no built-in scheduler today. To deploy at a specific time:

- **GitHub Actions `schedule:`** trigger pointing at the GraphQL mutation
- **`cron` on a controller host** firing `orbit-agent deploy` over SSH
- **Anything that can POST** to the GraphQL endpoint with a PAT

A first-class scheduling UI in the dashboard is on the roadmap.

### Identify yourself on the host

With only the agent token, a CLI deploy is recorded as *host only*. Run `orbit-agent login` once per Unix account (or set `ORBIT_PERSONAL_TOKEN` in CI) and the deploy is recorded against you. Environments can require this. See [Identified deploys](/docs/teams/identified-deploys).

## What gets recorded

Every triggered deployment shows up in the dashboard with:

- Trigger source (dashboard click / CLI / API)
- The **person** who triggered it, the channel (`dashboard`, `personal token`, `CLI`, `host only`) and the attribution (`verified`, `inferred`, `host only`) — see [Identified deploys](/docs/teams/identified-deploys)
- Token name when a token was involved
- Type, version, git_ref
- Status (`pending`, `running`, `completed`, `failed`, `cancelled`)
- Maintenance window class (`none`, `migrations`, `drift`, `always`, `failed_rollback`)
- Duration
- Full agent log

Useful when post-mortem'ing a bad deploy — you can see exactly who pushed Deploy and what type they picked.
