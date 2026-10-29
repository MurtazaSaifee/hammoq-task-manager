# ADR-0003: Full task model

- **Status:** Accepted
- **Date:** 2026-10-29

## Context

The whole assignment is a task manager, so the task itself should be full-featured. Validation is defined once with Zod in `shared/` and used by both the client and the server.

## Decision

| Field | Type / rule |
|---|---|
| `title` | string, required, 1–200 chars |
| `description` | string, optional, ≤ 2000 chars |
| `status` | `todo` \| `in_progress` \| `done`; any transition allowed |
| `priority` | `low` \| `medium` \| `high` |
| `dueDate` | **date-only** string `YYYY-MM-DD`, optional |
| `tags` | string[], lowercased + trimmed, ≤ 10 per task, ≤ 30 chars each; colour derived from a hash of the name |
| `subtasks` | embedded checklist `[{ id, title, done }]`, ≤ 50 |
| `recurrence` | `{ frequency: 'daily'\|'weekly'\|'monthly', interval: int ≥ 1 } \| null`; requires `dueDate` |
| `rank` | fractional-index string (`fractional-indexing`): order within a status column |
| `version` | int, used for optimistic concurrency (ADR-0005) |
| `archivedAt` | Date \| null |
| `deletedAt` | Date \| null (soft delete) |
| `ownerId`, `createdAt`, `updatedAt` | set by the server only |

**Recurrence:** when a recurring task moves to `done`, the server creates the next occurrence **in the same MongoDB transaction**. The new task:
- copies the title, description, priority, tags and recurrence
- resets the checklist items to unchecked
- has status `todo`, ranked at the top of its column
- has its due date moved forward with date-fns (`addMonths` clamps, so Jan 31 becomes Feb 28)

The completed task keeps its own state as history. Tests run `MongoMemoryReplSet`, because transactions need a replica set.

**Due dates are date-only:** "overdue" means earlier than today in the browser's local date. This avoids the bug where a midnight-UTC due date shows as the previous day for users in IST.

## Pushback recorded

- The AI recommended a "practical" model with no tags, subtasks or recurrence. **The user pushed back**: "this is the entire task to create a task manager, so our task feature should be full."

## Alternatives considered

- Child tasks with `parentId`: these raise questions like whether finishing every child completes the parent, and where children appear on the board.
- RRULE recurrence: the date edge cases outweigh the value.
- Integer positions: one move can rewrite a whole column.
- UTC datetimes: cause timezone bugs for a value that is really a calendar day.
