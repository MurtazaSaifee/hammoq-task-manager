# ADR-0002: Personal task manager, scoped by an anonymous owner cookie

- **Status:** Accepted
- **Date:** 2026-10-29

## Context

The assignment asks for "a simple application that allows users to create and manage tasks". It says nothing about accounts or teams. The app runs on a public URL (`tasks.murtazasaifee.com`), so several reviewers may open it at once.

## Decision

This is a **personal** task manager: one person per list, with no accounts, workspaces or assignees.

- On the first request, Express sets an `owner` cookie containing a random 128-bit ID (`httpOnly`, `Secure`, `SameSite=Lax`, 1 year).
- Every query filters on `ownerId` from the cookie, **never** from the request body or URL.
- The UI has no concept of ownership; it just shows "your tasks".
- The ID is long enough that it can't realistically be guessed, so the cookie isn't signed.

## Consequences

- Reviewers get isolated lists with no sign-up.
- `SameSite=Lax`, `httpOnly` and JSON-only APIs block CSRF without tokens.
- **Limitation:** tasks belong to one browser's cookie. Clearing cookies loses access, and there's no syncing across devices. The one-more-day fix is magic-link email sign-in that adopts the anonymous owner's tasks.
- Replacing the source of `ownerId` with a real user ID is the only change accounts would need.

## Pushback recorded

- The AI first recommended **anonymous "workspaces"**: an ID stored in `localStorage` and sent as a header. **The user pushed back**: workspaces appear nowhere in the assignment, and this is a personal task manager. The cookie keeps the isolation without the concept.
- The AI recommended a free-text **assignee** field. **The user dropped it**, since a personal task manager has no one to assign to.

## Alternatives considered

- One global list: simplest, but reviewers would see and delete each other's tasks.
- A single password gate: everyone still shares one list.
- Real accounts or Cognito: cut (see the README, "What I chose not to implement").
