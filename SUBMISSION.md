# Submission Inventory — CollabDocs (Ajaia AI Assignment)

## Links & Deployment
- **GitHub Repository:** [mohdyaseen-ind/collabdocs-ajaia](https://github.com/mohdyaseen-ind/collabdocs-ajaia) (`main`)
- **Live Product URL:** *(Pending user fill-in after Vercel deploy — e.g. `https://collabdocs-ajaia.vercel.app`)*
- **Walkthrough Video URL:** *(Pending user fill-in — save unlisted Loom / YouTube URL in `VIDEO_LINK.txt`)*

---

## Deliverables Checklist (1-to-1 with Brief)

| Brief Deliverable | File / Location | Status |
| --- | --- | --- |
| Source code | GitHub repo `https://github.com/mohdyaseen-ind/collabdocs-ajaia` (`main`) & `source/` Drive copy (Vite + React 19 + TypeScript + Material UI v9 + Tiptap v3 + Supabase SQL migrations `0001_initial_schema.sql`, `0002_versions_and_comments.sql` + `supabase/seed.mjs` + Vitest unit & RLS tests + `.github/workflows/keepalive.yml`; excluding `node_modules/`, `dist/`, and `.env*` except `.env.example`) | Ready (push verified) |
| Setup & run instructions | `README.md` (env vars, migrations, seeded users, supported `.txt`/`.md`/`.docx` ≤ 2 MB, scripts & 3-env-var RLS gating, Vercel deploy & keepalive) | Ready |
| Architecture note | `ARCHITECTURE.md` (priorities, system design, 5-table RLS/grants/triggers/RPC model, optimistic locking, import sanitization, tradeoffs incl. public presence channel, performance/caching & Redis deferral, next 2–4 hrs) | Ready |
| AI-native workflow note | `AI_WORKFLOW.md` (tools used, speedups, concrete changed/rejected AI outputs incl. visual & doc-drift audit fixes, verification) | Ready |
| Submission inventory | `SUBMISSION.md` (this file) | Ready |
| Live deployed product URL | Fill in under **Links & Deployment** above after Vercel deploy | Pending |
| Walkthrough video link | `VIDEO_LINK.txt` (paste unlisted Loom or YouTube URL; script kept outside Drive in `WALKTHROUGH_SCRIPT.md`) | Pending |
| UI screenshots | `screenshots/` (`01-login.png`, `02-dashboard.png`, `03-editor.png`, `04-share-dialog.png`, `05-comments-drawer.png`, `06-version-history.png`) | Included |

*(Excluded from Drive submission: `AGENTS.md` internal working spec, `WALKTHROUGH_SCRIPT.md` speaker script, `node_modules/`, `dist/`, and `.env*` except `.env.example`.)*

---

## Demo Accounts for Reviewers
All three accounts use real Supabase Auth and come pre-seeded (via idempotent SQL matching `npm run seed`) to demonstrate every access state immediately:

| Name | Email | Password | What to Test |
| --- | --- | --- | --- |
| **Alice Chen** | `alice@ajaia.demo` | `DemoPass123!` | Owner of *Q1 Product Roadmap* (shared w/ Bob as Editor, Charlie as Viewer) & *Private Scratchpad* (unshared). Viewer on *Onboarding Checklist*. |
| **Bob Patel** | `bob@ajaia.demo` | `DemoPass123!` | Editor on *Q1 Product Roadmap*. Owner of *Onboarding Checklist*. |
| **Charlie Kim** | `charlie@ajaia.demo` | `DemoPass123!` | Viewer on *Q1 Product Roadmap* (read-only banner). Cannot open Alice's *Private Scratchpad*. Owner of *API Design Notes*. |

> Click any one-click demo button on `/login`, or switch accounts directly from the top-right profile menu.

---

## Working, Incomplete, and Next 2–4 Hours

### Working End-to-End
- **UI & Design System:** Material UI v9 (`@mui/material@9.6.0`, `@mui/icons-material@9.6.0`, `@emotion/*`) following `DESIGN_RULES.md` — MUI `<Dialog>` modals (Cancel autofocused on destructive confirmations), zero AI/sparkle icons, unified `*Outlined` icons including `SendOutlined`.
- **Auth & Sessions:** Real Supabase Auth (sign in, sign up, friendly rate-limit/error mapping, deduplicated profile fetch, one-click demo accounts, session persistence, account switcher).
- **Dashboard (`/`):** **Recent** strip, **All / Owned / Shared** tabs, **Sort** (`Last updated` / `Title A–Z`), live search, inline IME-safe rename, delete with post-delete confirmation banner, and user-scoped SWR dashboard cache (`.limit(100)` on documents).
- **Rich-Text Editor (`/doc/:id`):** Tiptap v3 (H1–H3, bold, italic, underline, lists, blockquote, code block, divider, undo/redo including `Ctrl/⌘+Shift+Z`, `aria-readonly="true"` for viewers, word/reading-time footer, accessible `role="toolbar"`).
- **Persistence & Concurrency:** Single-flight debounced autosave (`1200 ms`) + manual `Ctrl/⌘+S`, optimistic locking (`version = old.version + 1`), conflict recovery banner (**Copy draft / Download `.md` / Reload latest**), and live Editor → Viewer downgrade handling.
- **Collaboration & Export:** **Live Presence indicators** (Supabase Realtime Presence), **Version History & Restore** (`document_versions`, `create_document_snapshot` RPC, `"Before restoring v<N>"` safety backup), **Document Comments** (`document_comments`, Open/Resolved/All, server-stamped `resolved_by`), `.txt`/`.md`/`.docx` import (≤ 2 MB) with `DOMPurify` allowlist & Word underline/link/table text preservation, Markdown (`.md`) export, and Print / Save as PDF stylesheet.
- **Database Security:** Migrations `0001_initial_schema.sql` & `0002_versions_and_comments.sql` (5 tables: `profiles`, `documents`, `document_shares`, `document_versions`, `document_comments`; non-exposed `private` schema helpers; column-level `GRANT`s; `versions_before_insert`, `comments_before_insert`, `comments_before_update` triggers).
- **Build & Verification:** Code-split build (`13.4 kB` / `5.4 kB` gzip entry chunk, `4.1 kB` CSS, `0` warnings), **43/43 offline Vitest unit tests**, **`8`-test `tests/rls.integration.test.ts` suite** (requires all 3 env vars: `VITE_SUPABASE_URL` or `SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`), **`0 DB/RLS` Security Advisor issues** (only Pro-plan `auth_leaked_password_protection` warning + 3 `INFO` `unused_index` notices on `document_versions`/`document_comments` FK indexes while empty), **`12+` direct live RLS/concurrency checks** across `0001` & `0002`, and **3-user live Chrome QA** (real conflict banner & snapshot restore). The live Supabase project retains the 3 demo users (4 seeded docs, with *Q1 Product Roadmap* updated from QA) plus the owner's own test session profile/docs left untouched.

### Intentionally Incomplete / Out of Scope
- Real-time CRDT multi-cursor text co-editing (Yjs / WebSockets).
- Inline text-anchored suggestion mode / `@mentions`.
- Nested folders, tags, page pagination, embedded image uploads, enterprise SSO/billing.
- Collaborator "Leave document" self-removal (share removal is owner-only).
- Playwright CI E2E suite (3-user flows were verified manually in Chrome).
- Redis caching / rate limiting (deferred until 10k+ scale; see `ARCHITECTURE.md` §7).

### Next 2–4 Hours
1. **Playwright E2E suite in CI** automating the 3-user conflict, import, comment, and snapshot-restore flows verified in Chrome.
2. **Private Realtime Presence channel RLS** (`config: { private: true }` on `doc-presence:<id>` + `realtime.messages` policies).
3. **Scoped `profiles` exact-email RPC** (`find_profile_by_email`) plus workspace/org scoping for multi-tenancy.
4. **Server-stamped `last_edited_by` column** on dashboard rows, plus pagination bounds on `document_shares` and `document_comments`.
5. **Redis rate limiting & hot metadata cache** behind a thin Edge/API layer once traffic justifies it.
