# ADR-0005: API error contract and optimistic concurrency

- **Status:** Accepted
- **Date:** 2026-10-29

## Decision

**Error shape** for every non-2xx response: `{ "error": { "code": string, "message": string, "details"?: unknown } }`.

| Case | Status | `code` |
|---|---|---|
| Zod validation failure | 400 | `VALIDATION_ERROR` (issues for each field in `details`) |
| Task missing **or owned by someone else** | 404 | `NOT_FOUND` (never 403, so the API doesn't reveal the task exists) |
| `version` mismatch | 409 | `CONFLICT` |
| Over the 500 active-task cap | 422 | `TASK_LIMIT_REACHED` |
| Missing or invalid origin-verify header | 403 | `FORBIDDEN` |
| Body with a Content-Type other than `application/json` on a write | 415 | `UNSUPPORTED_MEDIA_TYPE` |
| JSON body over 16 KB | 413 | `PAYLOAD_TOO_LARGE` |
| Anything unexpected | 500 | `INTERNAL` (generic message; details go only to CloudWatch) |

Bodiless writes (archive, delete, restore) send no Content-Type and are not rejected. Only a write that carries a body must be JSON. The 415 is reported before the body is read.

**Optimistic concurrency:** every PATCH carries the `version` the client read. The update filters on `{ _id, ownerId, version }` and increments `version`. If nothing matches but the task exists, the API returns 409. The UI then reloads the task and shows a "changed elsewhere" toast.

## Consequences

- Stale tabs and devices never silently overwrite newer edits. This is the honest counterpart to cutting realtime sync.
- The client handles errors through one code path.
