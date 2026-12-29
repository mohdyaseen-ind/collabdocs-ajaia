# Submission Inventory — CollabDocs (Ajaia AI Assignment)

## Live Deployment
- **Live Product URL:** *(Add your Vercel URL after deploying — e.g. `https://collabdocs-ajaia.vercel.app`)*
- **Walkthrough Video URL:** Also saved in `VIDEO_LINK.txt` *(add your unlisted Loom / YouTube URL)*

---

## Demo Accounts for Reviewers
All three accounts use real Supabase Auth and come pre-seeded to demonstrate every access state immediately:

| Name | Email | Password | What to Test |
| --- | --- | --- | --- |
| **Alice Chen** | `alice@ajaia.demo` | `DemoPass123!` | Owner of *Q1 Product Roadmap* (shared w/ Bob as Editor, Charlie as Viewer) & *Private Scratchpad* (unshared). Viewer on *Onboarding Checklist*. |
| **Bob Patel** | `bob@ajaia.demo` | `DemoPass123!` | Editor on *Q1 Product Roadmap*. Owner of *Onboarding Checklist*. |
| **Charlie Kim** | `charlie@ajaia.demo` | `DemoPass123!` | Viewer on *Q1 Product Roadmap* (read-only banner). Cannot open Alice's *Private Scratchpad*. Owner of *API Design Notes*. |

> Click any one-click demo button on `/login`, or switch accounts directly from the top-right profile menu.

---

## Google Drive Folder Contents
- `source/` (or repo archive excluding `node_modules/`, `dist/`, and `.env.local`) — full Vite + React 19 + TypeScript + Tiptap v3 + Supabase SQL migration + seed script + Vitest unit & RLS tests + `.github/workflows/keepalive.yml`
- `README.md` — local setup, environment variables, seeded users, supported file formats (`.txt`, `.md`, `.docx`, max 2 MB), testing, Vercel deploy & keepalive instructions
- `ARCHITECTURE.md` — priorities, system design, RLS/grants/trigger model, optimistic locking, tradeoffs, working vs. incomplete summary, next 2–4 hours
- `AI_WORKFLOW.md` — tools used, speedups, concrete rejected/changed AI outputs (including post-build audit fixes), and verification steps
- `SUBMISSION.md` — this inventory file
- `VIDEO_LINK.txt` — *(create before uploading: paste unlisted Loom or YouTube URL)*
- `screenshots/` — Material UI v9 screenshots (`01-login.png`, `02-dashboard.png`, `03-editor.png`, `04-share-dialog.png`, `05-comments-drawer.png`, `06-version-history.png`)

*(Excluded from Drive submission: `AGENTS.md` internal working spec, `WALKTHROUGH_SCRIPT.md` speaker script, `node_modules/`, `dist/`, and `.env.local`.)*

---

## Quick Status Summary
- **Working:** Material UI v9 workspace (`DESIGN_RULES.md` — zero AI/sparkle icons, unified `Outlined` icons), Auth + demo accounts (with friendly rate-limit/error mapping & deduplicated profile fetch), dashboard (**Recent** strip, tabs, **Sort**, search, inline rename, delete + SWR cache), Tiptap v3 editor (headings, bold, italic, underline, lists, blockquote, code, divider, undo/redo, `aria-readonly="true"`, word/reading-time footer), single-flight autosave (`1200 ms`) + optimistic locking conflict recovery, **Live Presence indicators**, **Version History & Restore** (with safety backups), **Document Comments** (Open/Resolved/All, server-stamped `resolved_by`), `.txt`/`.md`/`.docx` import (≤ 2 MB) with sanitization & Word underline/link/table text preservation, Owner/Editor/Viewer sharing enforced by Postgres RLS, Markdown export & Print/PDF stylesheet, code-split build (`12.8 kB` entry chunk, `4.1 kB` CSS, `0` warnings), Vitest unit tests (`23/23`), `8` RLS Vitest tests in `tests/rls.integration.test.ts` (requires `SUPABASE_SECRET_KEY`), `0` DB/RLS Security Advisor lints, and 3-user live Chrome QA (including real conflict banner, restore, and cleanup).
- **Intentionally Incomplete / Out of Scope:** Real-time CRDT multi-cursor text co-editing, inline suggestion mode, folders/attachments, Playwright CI E2E suite, collaborator "Leave document" action, Redis (deferred until 10k+ scale; see `ARCHITECTURE.md` §7).
- **Next 2–4 Hours:** Playwright CI E2E suite automating the 3-user flows verified in Chrome, scoped `profiles` exact-email RPC for multi-tenancy, server-stamped `last_edited_by` indicator on dashboard rows, and Redis rate limiting/metadata caching behind an Edge/API layer if traffic warrants it.
