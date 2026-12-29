# CollabDocs

A lightweight internal collaborative document editor built for the **Ajaia AI** product-engineering assignment.

Focused on a rock-solid core loop rather than Google Docs bloat: **create, format, autosave, import (`.txt`, `.md`, `.docx`), share with database-enforced Viewer/Editor roles, handle edit conflicts safely, and export to Markdown or PDF.**

---

## Features

- **Authentication & zero-friction review:** Real Supabase Auth (email/password Sign In & Sign Up) plus one-click demo buttons on `/login` for three pre-seeded workspace users.
- **Document workspace (`/`):** **Recent** cards strip (top 3 docs), **All / Owned by me / Shared with me** filter tabs, **Sort** (`Last updated` / `Title A–Z`), live title search, role & source chips (`Owned`, `Shared · Editor`, `Shared · Viewer`, `TXT`, `MD`, `DOCX`), inline IME-safe rename, and owner-only share & delete confirmation.
- **Rich-text editor (`/doc/:id`):** Built with **Material UI v9** (`DESIGN_RULES.md`; MUI `<Dialog>` modals, unified `*Outlined` icons including `SendOutlined`) + **Tiptap v3** (ProseMirror JSON stored in `jsonb`, never raw HTML):
  - Normal text, **H1 / H2 / H3**
  - **Bold**, *Italic*, <u>Underline</u>
  - Bulleted & ordered lists, Blockquote, Code block, Horizontal divider
  - Undo / Redo & keyboard shortcuts (`Ctrl/⌘+B`, `I`, `U`, `Z` Undo, `Ctrl/⌘+Shift+Z` Redo, `S` Save)
  - Accessible `role="toolbar"` with `focusgroup` + roving-tabindex fallback and screen-reader status announcements
- **Single-flight autosave & optimistic locking:** Debounced autosave (`1200 ms`) + manual Save (`Ctrl/⌘+S`). At most one save request is in flight at a time, edits during a save coalesce into one follow-up write using the returned `version`, and stale writes (`WHERE version = expectedVersion`) pause autosave with **Copy draft / Download .md / Reload latest** actions instead of silently overwriting.
- **Collaboration & polish (stretch):**
  - **Live Presence indicators** via Supabase Realtime Presence (overlapping avatar chips showing who else is viewing/editing)
  - **Document Comments drawer** (`Open` / `Resolved` / `All` tabs; all collaborators can comment; author/editor/owner can resolve/reopen; author/owner can delete)
  - **Version History & Restore drawer** (immutable snapshots created via `create_document_snapshot` RPC, safe plain-text preview, automatic `"Before restoring v<N>"` safety backup)
  - **Markdown (`.md`) & Print / Save as PDF** export (`@media print` hides chrome and toolbars)
  - **Performance & caching:** Route/drawer code splitting (`13.4 kB` entry chunk, `4.1 kB` CSS, `0` warnings), `vite:preloadError` stale-chunk reload recovery, user-scoped SWR dashboard cache & profiles dedupe cache (cleared on sign-out; doc body/version always fetched fresh), and immutable Vercel `/assets/*` caching headers.
- **File import (max 2 MB):** Upload button or drag-and-drop overlay supporting:
  - **`.txt`** — converted directly to ProseMirror paragraphs (no HTML parsing)
  - **`.md`** — parsed with `marked` (GFM) → sanitized with `DOMPurify` → ProseMirror JSON
  - **`.docx`** — parsed with code-split `mammoth` (`styleMap: ["u => u"]` to preserve Word underlines) → sanitized with `DOMPurify` → ProseMirror JSON
  - Unsupported types (e.g. `.pdf`, `.doc`), empty files, oversized files (> 2 MB), and corrupt `.docx` archives show clear validation errors.
- **Role-based sharing (`Owner` / `Editor` / `Viewer`):**
  - Enforced server-side inside **Postgres Row Level Security (RLS)**, column-level `GRANT`s, triggers, and non-exposed `private` schema helpers.
  - Viewers see a calm read-only banner with the editor disabled.
  - Editors can edit and rename, cannot delete or modify sharing, and cannot reassign `owner_id`.
  - Owners manage sharing, role changes (`Viewer` ↔ `Editor`), revocation, and deletion.

### Intentionally Out of Scope

- Real-time multi-cursor CRDT co-editing (Yjs / WebSockets)
- Inline text-anchored suggestion mode / `@mentions`
- Nested folders, tags, page pagination, embedded image uploads
- Enterprise SSO / OAuth / org billing

---

## Seeded Demo Accounts (Public Demo Only)

| Name | Email | Password | Seeded Documents |
| --- | --- | --- | --- |
| **Alice Chen** | `alice@ajaia.demo` | `DemoPass123!` | *Q1 Product Roadmap* (shared w/ Bob as **editor**, Charlie as **viewer**), *Private Scratchpad* (unshared) |
| **Bob Patel** | `bob@ajaia.demo` | `DemoPass123!` | *Onboarding Checklist* (shared w/ Alice as **viewer**) |
| **Charlie Kim** | `charlie@ajaia.demo` | `DemoPass123!` | *API Design Notes* (unshared) |

> **Note:** Supabase Cloud's public signup validator rejects `.demo` TLDs. The live demo accounts were seeded via idempotent SQL (matching `npm run seed`, which uses the Admin API with `email_confirm: true`) so reviewers can sign in immediately without email verification.

---

## Local Setup & Run Instructions

### Prerequisites
- Node.js 20.12+ (tested on Node v25.2.1) and npm
- A free-tier **Supabase** project (or use the provided live deployment URL to review without setting up a DB)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```
Fill in your Supabase project values (using Supabase's modern key format):
```env
# Safe for browser (governed by Postgres grants & RLS)
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY

# Optional: script-only (NEVER prefix with VITE_ or commit to git)
# Required only for `npm run seed` and `npm run test:rls`
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SECRET_KEY=sb_secret_YOUR_SECRET_KEY
```

### 3. Apply schema migration
Run [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql) and then [`supabase/migrations/0002_versions_and_comments.sql`](supabase/migrations/0002_versions_and_comments.sql) in the Supabase **SQL Editor** (or via Supabase CLI after `supabase init` / `supabase link`).

Verify these **Supabase Dashboard settings** (avoids the most common free-tier deployment failures):
- **Data API → Exposed Schemas:** Keep `public` exposed and **exclude** `private`.
- **Authentication → Providers → Email:** For a demo project without custom SMTP, **turn OFF "Confirm email"** (or connect free custom SMTP such as Resend). Supabase's built-in mailer caps at ~2 confirmation emails/hour and throws `429: email rate limit exceeded` (`over_email_send_rate_limit`) on public signups.
- **Authentication → Sign In / Providers:** Keep **Anonymous Sign-Ins** disabled.
- **Authentication → URL Configuration:** Set **Site URL** and add your live Vercel URL (e.g. `https://collabdocs-ajaia.vercel.app/**`) under **Redirect URLs** so email links don't redirect to `localhost:3000`.
- **Password Protection (optional, Pro plan):** Supabase Security Advisor emits a warning when HaveIBeenPwned leaked-password protection is off (available on Pro).

### 4. Seed demo users & documents (optional, idempotent)
```bash
npm run seed
```

### 5. Start the dev server
```bash
npm run dev
```
Open the printed local URL (default `http://localhost:5173`).

---

## Scripts & Tests

```bash
npm run dev        # Start Vite dev server
npm run typecheck  # Run TypeScript check (tsc --noEmit)
npm run build      # Typecheck + production Vite build
npm test           # Runs offline Vitest unit tests (43 tests). Also runs rls.integration.test.ts only if VITE_SUPABASE_URL (or SUPABASE_URL), VITE_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY are all set; skips otherwise.
npm run test:watch # Watch mode for local development
npm run test:rls   # Runs 8 live Supabase RLS & concurrency tests (requires all 3 env vars: VITE_SUPABASE_URL or SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY; skips exit 0 if unset)
npm run seed       # Idempotently seed demo users & sample documents (requires SUPABASE_SECRET_KEY)
npm run preview    # Preview the built dist/ bundle locally
```

---

## Deployment (Vercel + Supabase Cloud)

1. Repository is live on GitHub at [mohdyaseen-ind/collabdocs-ajaia](https://github.com/mohdyaseen-ind/collabdocs-ajaia) (`main`); `.gitignore` excludes `.env*` except `.env.example`.
2. Import the repo into **Vercel** (auto-detects Vite; `vercel.json` handles SPA rewrites and security headers).
3. Add Vercel environment variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
4. Deploy.

### Preventing Supabase Free-Tier Inactivity Pauses

Supabase pauses free-tier projects after **7 days** of low database activity (emails are sent before pausing, and projects can be restored for up to 1 year).

This repo includes [`.github/workflows/keepalive.yml`](.github/workflows/keepalive.yml), which performs a lightweight Postgres read every 3 days (sending `sb_secret_...` via the `apikey` header only, not `Authorization: Bearer`). To activate it on GitHub, add two **repository secrets**:
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
