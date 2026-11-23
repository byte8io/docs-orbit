---
sidebar_position: 2
title: Roles
description: What owners, organisation admins and members can do on a shared Orbit environment, and how the dashboard shows your role.
---

# Roles

Orbit uses the three organisation roles that exist across Byte8: **owner**, **admin** and **member**. They are set at [app.byte8.io/account/team](https://app.byte8.io/account/team). On top of that, the account that registered an environment is its **environment owner**, whatever their organisation role.

## The rule

An environment is visible to its owner and to every member of the organisation it is shared with. From there:

- **Environment owner**: everything, including delete, share and unshare.
- **Organisation owner or admin**: configure and deploy. Cannot delete or unshare an environment they do not own.
- **Organisation member**: deploy, roll back, cancel and read everything. Cannot change settings or tokens.

The dashboard shows your role on every environment (`Your role: owner | admin | member`) and disables the controls you cannot use, with a tooltip saying who can.

## Creating environments inside an organisation

Owners and admins of an organisation can register a new environment directly into it. The environment is then owned, and billed, by the **organisation's owner**, counts against that owner's environment cap, and is visible to all members straight away. The owner's plan must be Agency.

## Personal access tokens

A personal access token acts as the person who created it. If that person is a member of an organisation, the token sees the shared environments too, with the same role. Revoking the token or removing the member both end that access.

## Agent tokens

Agent tokens identify a **host**, not a person. Only owners and admins can create or revoke them. A deploy triggered on the host with only an agent token is recorded as `host only`; see [Identified deploys](/docs/teams/identified-deploys) to attach the engineer's identity.

## Leaving and removal

A member can leave an organisation from the Team page. Owners and admins can remove members and change roles. Access to shared environments ends on the next request.

## Limits to know

- Transferring an organisation to a new owner does not move the environments' billing anchor. Ask support if you need that.
- Deleting an organisation leaves shared environments visible to their owners only, which is the safe outcome.
