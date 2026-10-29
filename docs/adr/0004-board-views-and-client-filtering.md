# ADR-0004: Kanban board, Archive and Trash views, client-side filtering

- **Status:** Accepted
- **Date:** 2026-10-29

## Decision

**Board:** a Kanban board with To do / In progress / Done columns and drag-and-drop between and within columns. A move updates one document: `POST /tasks/:id/move { version, status, prevId, nextId }`. The **server** generates the rank from the neighbours' ranks, so clients never send rank strings. The client computes a provisional rank only for its optimistic update. (Refined while writing the spec. The prototype computed ranks on the client.) The layout will be explored with `/prototype` before it's built.

**Views:** each view is one query condition.
- Board: `archivedAt = null AND deletedAt = null`
- Archive: `archivedAt != null AND deletedAt = null`. Archive is allowed on any status, the Done column has an "Archive all done" button, and Unarchive puts the task back at the top of its original column.
- Trash: `deletedAt != null`, with Restore and "Delete forever". There's **no TTL purge**.

**Scale:** a limit of 500 active (board) tasks per owner, enforced by the API. There's no pagination, because the board loads everything.

**Filtering and search run client-side** over the loaded view, with one tested filter function in `shared/`:
- priority, tags, and due (overdue / today / this week / none)
- text search over title and description

Filter state lives in the URL query string.

**Optimistic UI** (TanStack Query) applies only to moves and status changes, with rollback and an error toast on failure. Create, edit, archive and delete refetch after the server responds.

## Consequences

- The API shrinks to "list by view" plus the mutations.
- Filtering is instant, with no request per keystroke.
- **Limitation:** beyond a few thousand tasks this needs cursor pagination per column, server-side filtering and virtualised columns.

## Pushback recorded

- The AI recommended a **single list** with a status dropdown (accessible drag-and-drop is expensive). **The user chose the Kanban board with drag-and-drop.**
- The AI recommended **hiding done tasks older than 14 days** from the board. **The user chose a manual Archive** instead.
- The AI recommended a **TTL index** to purge Trash after 30 days. **The user rejected it**: keep it simple.
- The AI first recommended **server-side regex search**. Because the 500-task cap means the board loads everything, it then recommended moving filtering to the client, and **the user agreed**.

## Alternatives considered

- Hard delete with a confirmation, or an undo toast only: either way soft-deleted tasks would be invisible.
- Integer ranks: see ADR-0003.
- Atlas Search or `$text`: can't be tested in memory, or doesn't match partial words.
