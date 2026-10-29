# ADR-0007: UI direction, "Precision" Workbench

- **Status:** Accepted
- **Date:** 2026-10-29
- **Prototype:** branch `prototype/board-ui` (`prototypes/board-ui/`, `?variant=D`). It's the primary source for this decision; don't merge it.

## Context

ADR-0004 fixed the behaviour: Kanban board, Archive and Trash views, client-side filters, and a drawer or modal editor. A UI prototype compared three structures: A "Workbench", B "Focus" and C "Split". The user picked A's **structure** but rejected its visuals. Three visual directions for A were proposed (Precision, Soft tactile and Colour-blocked), and the user chose **Precision**, built as variant D.

## Decision

**Structure (from A):**
- An icon rail for Board / Archive / Trash, which becomes a bottom tab bar on mobile
- A header with the view name, its count, search and a "New task" button
- One row of grouped filter chips (priority, due, tags), synced to the URL
- Three columns. On mobile they become full-width columns you swipe between.
- Create and edit happen in a **drawer on the right**, laid out as an inspector with one row per property

**Visual language:**
- **Tokens** (Tailwind v4 `@theme`):

  | Token | Value |
  |---|---|
  | canvas | `#F7F7F8` |
  | surface | `#FFFFFF` |
  | line | `#E6E6EA` |
  | line-strong | `#D3D4DA` |
  | ink | `#23252B` |
  | muted | `#70737D` |
  | faint | `#A3A6AF` |
  | accent (cobalt) | `#3355E0` |
  | status: to do | `#9AA0AA` |
  | status: in progress | `#E0A100` (glyphs only) |
  | status: in progress, text | `#946200` (ticket 09: amber text such as "Today" must reach 4.5:1 on white, and `#E0A100` is 2.3:1) |
  | status: done | `#2F9E5B` |
  | danger | `#D93B3B` |

- **Type:** Geist only. 13px for body, 12px for meta, 14px for headings and 18px for the drawer title; weights 400/500/600; tabular figures for counts. No monospace labels and no all-caps.
- **Status glyph:** the one bold element. An empty circle for To do, half-filled for In progress, a filled check for Done. It's used in column headers, on Done cards, in the drawer's status picker, in the Archive and Trash rows, and as the logo mark.
- **Priority** is shown as signal bars (1–3); High is drawn in ink.
- **Tags** are a coloured dot plus muted text, not filled chips.
- **Colour only where it means something:** status glyphs, overdue (red) and due-today (amber) dates, and cobalt for the primary action, selected filters and focus.
- **Columns** are separated by thin lines. Cards have a thin border and 6px corners, with a shadow only while being dragged. Column actions ("+", "Archive all") appear on hover on desktop and are always visible on mobile.

**Keyboard:** `/` or `⌘K` focuses search, `C` creates a task, `Esc` closes the drawer, `⌘↵` saves. Visible focus rings everywhere. Respect `prefers-reduced-motion`.

**Feedback** (from the prototype's simulators): an Undo toast after archive, delete and archive-all; an error toast plus rollback when an optimistic move fails; an amber "changed in another tab" toast plus reload on a 409.

## Consequences

- **Production self-hosts Geist** (`@fontsource-variable/geist`) instead of loading Google Fonts. That keeps the Content-Security-Policy from ADR-0006 to `'self'`, with no third-party requests.
- The prototype's `@theme` block and the `StatusGlyph` / `PriorityBars` SVGs can be copied as-is. Everything else gets rewritten properly; prototype code isn't promoted.
- **Due labels (decided, ticket 06):** `dueLabel(dueDate, today)` in `shared/` returns `{ text, tone }`.
  - Overdue: "Yesterday" for one day late, then "N days overdue" (tone `overdue`, danger red).
  - Today: "Today" (tone `today`, amber).
  - Soon, 1 to 6 days ahead: "Tomorrow" for one day, then a short weekday such as "Fri" (tone `soon`).
  - Later, 7 or more days ahead: "Nov 12", or "Nov 12, 2027" in another year (tone `later`).
  - The table tests in `shared/src/dates.test.ts` pin the boundaries and the month and year rollovers.

## Pushback recorded

- The AI recommended a plain list in ADR-0004, and the user chose a board. In the prototype, the user liked A's structure but called the UI "bad" and asked for modern alternatives. That led to this restyle rather than one of the AI's other structural variants.

## Alternatives considered

- **B "Focus":** sidebar filters, dense rows and a modal.
- **C "Split":** board plus a detail panel that's always visible, saving as you leave each field.
- **"Soft tactile"** (rounded, airy, tap-to-complete checkbox) and **"Colour-blocked"** (a colour field per status, oversized numerals): restyles of A that weren't chosen.
