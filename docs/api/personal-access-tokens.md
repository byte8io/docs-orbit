---
sidebar_position: 2
title: Personal Access Tokens
description: Issue, scope, rotate, revoke PATs for CI, scripts, and your own tooling. Token format pat_<64 hex>, hashed at rest, shown once.
---

# Personal Access Tokens

PATs authenticate the GraphQL API for non-interactive use: CI/CD, scripts, chatops bots, your own dashboards. Each PAT is owned by a user and inherits that user's permissions. Two-tier model:

1. **Personal Access Tokens (this page)** — user-scoped, for talking to the GraphQL API.
2. **[Agent tokens](/docs/environments/agent-tokens)** — environment-scoped, for `orbit-agent` to register and poll for tasks. Different format, different scope.

## Format

```
pat_<64 hex chars>
```

`pat_` (agent tokens use `obt_`) followed by 64 hex characters (256 bits). The dashboard shows `pat_` plus the first 8 characters for identification; the full string is hashed at rest and shown on creation only.

## Creating

Dashboard → **Settings → Personal Access Tokens → New Token**. Organisation members invited to a shared environment create their own token here too; it carries their identity, and the owner cannot issue one for them.

1. Name the token (e.g. `github-actions-prod-deploys`, `chatops-bot`, `migration-script-2026-05`). Names are searchable in the audit log.
2. Optionally set an **expiry** (30 days, 90 days, 1 year, never). Tokens with an expiry are auto-revoked at the deadline.
3. Click **Generate**.
4. **Copy the full token immediately.** Only the prefix is shown after this; the secret is gone.

Store it in your CI secrets manager (GitHub Actions secrets, Vault, etc.). Never commit to a repo. Never echo to chat.

## Authenticating requests

```bash
curl -X POST https://orbit.byte8.io/graphql \
  -H "Authorization: Bearer pat_..." \
  -H "Content-Type: application/json" \
  -d '{"query":"{ environments { id name } }"}'
```

`Authorization: Bearer <token>`. No other auth mechanisms — no API key headers, no query-param tokens, no Basic auth.

## What a PAT can do

A PAT inherits the **full permissions of its owning user** at the time of use. If you're an admin on the account, your PAT is an admin on the account. If you're a read-only collaborator (when team sharing ships), your PAT is read-only.

There's no per-PAT scope today (no "this PAT can only create deployments on Production"). Scoping is on the roadmap; today, treat PATs as a session-replacement for your user.

The blast radius if a PAT leaks is therefore the same as your user account being compromised. Mitigations:
- Set expiries
- Use one PAT per use case (so revocation is granular)
- Audit `last_used_at` regularly (dashboard → Settings → Personal Access Tokens)
- Rotate on any suspicion of leak

## CI patterns

### GitHub Actions

Save the token as a repository secret named `ORBIT_PAT` (repository **Settings → Secrets and variables → Actions**) and the environment's ID as a variable named `ORBIT_ENV_ID`. The ID is the last part of the environment's dashboard address: `orbit.byte8.io/dashboard/environments/<id>`.

```yaml
name: Deploy to production

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Start the deploy
        id: start
        env:
          ORBIT_PAT: ${{ secrets.ORBIT_PAT }}
          ORBIT_ENV_ID: ${{ vars.ORBIT_ENV_ID }}
          GIT_REF: ${{ github.sha }}
        run: |
          set -euo pipefail
          body=$(jq -n --arg env "$ORBIT_ENV_ID" --arg ref "$GIT_REF" '{
            query: "mutation Start($input: CreateDeploymentInput!) { createDeployment(input: $input) { id } }",
            variables: { input: { environmentId: $env, deployType: "full", gitRef: $ref } }
          }')
          response=$(curl -sS -X POST https://orbit.byte8.io/graphql \
            -A "my-store-ci/1.0" \
            -H "Authorization: Bearer $ORBIT_PAT" \
            -H "Content-Type: application/json" \
            -d "$body")
          if [ "$(echo "$response" | jq '.errors | length // 0')" != "0" ]; then
            echo "::error::$(echo "$response" | jq -r '.errors[0].message')"
            exit 1
          fi
          echo "id=$(echo "$response" | jq -r '.data.createDeployment.id')" >> "$GITHUB_OUTPUT"

      - name: Wait for the result
        env:
          ORBIT_PAT: ${{ secrets.ORBIT_PAT }}
          DEPLOYMENT_ID: ${{ steps.start.outputs.id }}
        run: |
          set -euo pipefail
          body=$(jq -n --arg id "$DEPLOYMENT_ID" '{
            query: "query Status($id: UUID!) { deployment(id: $id) { status errorMessage } }",
            variables: { id: $id }
          }')
          for _ in $(seq 1 360); do
            response=$(curl -sS -X POST https://orbit.byte8.io/graphql \
              -A "my-store-ci/1.0" \
              -H "Authorization: Bearer $ORBIT_PAT" \
              -H "Content-Type: application/json" \
              -d "$body")
            status=$(echo "$response" | jq -r '.data.deployment.status // empty')
            echo "Status: $status"
            case "$status" in
              completed) exit 0 ;;
              failed|cancelled)
                echo "::error::$(echo "$response" | jq -r '.data.deployment.errorMessage // "no reason given"')"
                exit 1
                ;;
            esac
            sleep 5
          done
          echo "::error::Gave up waiting after 30 minutes"
          exit 1
```

Keep the `-A` line (any name of your own will do). Orbit's API sits behind Cloudflare, which answers a request from a CI runner that carries curl's default `User-Agent` with a challenge page (HTTP 403, an HTML page titled "Just a moment…") before it reaches Orbit.

`deployType` is a string: `"full"` or `"code"`. The statuses are `pending`, `running`, `completed`, `failed` and `cancelled`. A deploy that Orbit rolled back on its own ends as `failed`.

Or skip the polling and use the simpler SSH-from-CI pattern with `--watch` (see [triggering](/docs/deployments/triggering#pattern-a-ssh-to-host)).

### Shell script with `gh` CLI for SHA lookup

```bash
#!/usr/bin/env bash
set -euo pipefail

REPO=byte8io/your-store
SHA=$(gh api repos/$REPO/commits/main --jq .sha)

curl -fsSL -X POST https://orbit.byte8.io/graphql \
  -H "Authorization: Bearer $ORBIT_PAT" \
  -H "Content-Type: application/json" \
  -d "{\"query\":\"mutation { createDeployment(input: { environmentId: \\\"$ORBIT_ENV_ID\\\", deployType: \\\"full\\\", gitRef: \\\"$SHA\\\" }) { id } }\"}"
```

## Rotation

```
1. Dashboard → Settings → Personal Access Tokens → Generate (new token, descriptive name)
2. Update your CI secret with the new token
3. Run one job to verify the new token works
4. Dashboard → revoke the old token
```

Rotate on:
- Any suspected compromise
- Departure of a team member who had access to the secret
- Routine 90/180-day rotation (good hygiene)
- After a major incident (CYA)

## Revoking

Dashboard → Settings → Personal Access Tokens → **Revoke** next to the token.

After revoke:
- All future requests with that token return `401 Unauthorized`
- In-flight requests (mid-execution server-side) complete; only future calls fail
- The token's audit history stays — you can still see what it did

Revoke immediately if a token leaks. Generate a replacement, update consumers, then revoke the leaked one.

## Auditing

Dashboard → Settings → Personal Access Tokens shows:

- Token name + prefix (so you can match against logs)
- Creation date
- Last used at
- Expiry (if set)
- IP of last use

For request-level audit (which token triggered which deploy), the deployment history row shows the PAT name.

## Limits

| Limit | Value |
|---|---|
| PATs per user | 50 |
| Rate limit per PAT | 60 req/min |
| Max expiry | 1 year (longer? please rotate instead) |
| Min name length | 3 chars |

50 should be far more than any sane user needs. If you hit the cap, you're probably treating PATs as per-script-invocation rather than per-use-case — consolidate.
