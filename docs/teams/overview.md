---
sidebar_position: 1
title: Teams
description: Share environments with an organisation, give colleagues roles, and have every deployment recorded against the person who triggered it.
---

# Teams

Orbit environments belong to one Byte8 account, the **owner**, who pays for them. From Orbit 0.14.0 an owner can **share** an environment with an **organisation**, and every member of that organisation sees it in their own Orbit dashboard with the rights their role grants.

Nothing changes for an environment until its owner shares it. Billing never moves: the plan cap and the invoice stay with the owner.

## Why

Agencies and hosters are multi-person. Before teams, everyone shared one login, so the audit trail and the [evidence record](/docs/deployments/triggering#what-gets-recorded) said "account owner" for every dashboard deploy. With teams, the record names the engineer, the channel they used and how sure Orbit is of that attribution. See [Identified deploys](/docs/teams/identified-deploys) for the host side of that story.

## Set-up in four steps

1. **Create an organisation** at [app.byte8.io/account/team](https://app.byte8.io/account/team). Organisations are platform-wide; one serves every Byte8 product. Any account with a Byte8 subscription of its own can create one; an account whose only access is inherited through someone else's organisation cannot.
2. **Invite colleagues** by email and pick a role. They get a link that works for seven days and must sign in with that exact address. If they have no Byte8 account yet, the link takes them through sign-up first.
3. **Share an environment**: open it in Orbit, find the **Team** card, choose the organisation. Only the owner can do this, the owner must be an owner or admin of that organisation, and the owner's Orbit plan must be **Agency**.
4. Members sign in to Orbit with their own account and see the shared environment. Members who have no Orbit subscription of their own inherit access through the organisation: an Orbit tile marked *Via \<organisation\>* appears on their [app.byte8.io](https://app.byte8.io) dashboard, and they can open [orbit.byte8.io](https://orbit.byte8.io) directly.

Detach at any time by choosing **Nobody** in the same card. Members lose access immediately.

## Managing the organisation

The same Team page holds the organisation's settings. Owners and admins rename it; only the owner deletes it. Deleting removes every member and pending invitation. Environments that were shared with it stay with their owners and show *Organisation no longer available* in the Team card until the owner picks another organisation or **Nobody**.

## What members see

- The shared environment on the Environments page with an organisation chip and their role.
- Every deployment, log line and evidence record of that environment.
- Deploy, cutover, rollback and cancel buttons. Settings are read-only for members; admins can edit them.

## What stays with the owner

- Deleting the environment.
- Sharing or unsharing it.
- The plan, the environment quota and the invoice.

## Roles

| Capability | Owner / organisation admin | Member |
|---|---|---|
| See environments, deployments, logs, evidence, audit export | yes | yes |
| Deploy, cutover, forecast, roll back, cancel | yes | yes |
| Edit environment settings, hooks, shared paths, health check | yes | no |
| Create or revoke agent tokens | yes | no |
| Create an environment inside the organisation | yes | no |
| Share, unshare or delete an environment | environment owner only | no |

Details and edge cases on the [Roles](/docs/teams/roles) page.
