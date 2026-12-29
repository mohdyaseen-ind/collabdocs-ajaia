# AGENTS.md — CollabDocs (Ajaia AI Full-Stack Assignment)

> **Status:** Complete locally & verified on live Supabase (`collabdocs-ajaia`, `zalqrcaxlevwfqvyhxxc`). Migrated to Material UI v9; see `DESIGN_RULES.md` for UI rules and `README.md`, `ARCHITECTURE.md`, `AI_WORKFLOW.md`, and `SUBMISSION.md` for reviewer documentation.

---

## 1. Objective & Product Principles

Build a **lightweight internal collaborative document editor** for the Ajaia AI product-engineering assignment. Reviewers evaluate **product judgment, full-stack execution, clear prioritization, tradeoffs, and practical AI usage**—not Google Docs feature parity.

### Core Product Loop (must be rock-solid end to end)
1. Sign in as a seeded user (or create an account) with zero reviewer friction.
2. Create, rename, open, edit (rich text), autosave, manually save, and delete documents.
3. Import `.txt`, `.md`, or `.docx` (≤ 2 MB) directly into a new editable document.
4. Share a document with another user as **Viewer** or **Editor**, revoke access, change roles, and visibly distinguish **Owned by me** vs. **Shared with me**.
5. Persist documents, rich-text structure, and sharing permissions across refreshes and deployments.
6. Handle concurrency safely without real-time co-editing (optimistic locking with version numbers + single-flight autosave).

### Explicitly Out of Scope (document in `README.md` & `ARCHITECTURE.md`)
- Real-time multi-cursor CRDT collaboration (Yjs / WebSockets)
- Comments, suggestion mode, `@mentions`
- Document version history UI (DB keeps an integer `version` for concurrency only)
- Nested folders, tags, complex page pagination, embedded image uploads
- Enterprise SSO / OAuth / org billing

---

## 2. Architecture Decision: Light Frontend + Supabase Backend

| Layer | Choice | Why |
| --- | --- | --- |
| **Frontend** | **Vite + React 19 + TypeScript + Tailwind CSS v4** | Lightweight static SPA behind login; no SSR/SEO needed, fast HMR, single static deploy on Vercel/Netlify. |
| **Editor** | **Tiptap v3** (`@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/pm`) | ProseMirror-based structured rich text; `Underline` is bundled in `@tiptap/starter-kit` v3. Stores JSON (`jsonb`)—no raw untrusted HTML stored or rendered. |
| **Backend & DB** | **Supabase (Auth + Postgres + RLS + SQL RPCs + Triggers)** | Eliminates a separate Express/Node server, CORS config, extra host, and server cold starts. **RLS + column grants + triggers + RPCs** act as the real server-side authorization layer. |
| **File Parsing** | Browser-side **`mammoth`** (`.docx`), **`marked`** (`.md`), plain text (`.txt`), sanitized with **`DOMPurify`** | Fast, zero server memory/upload limits, strict allowlist before converting to Tiptap JSON via `generateJSON()`. |
| **Testing** | **Vitest** (unit tests + live/local Supabase RLS integration tests) | Proves security boundaries (RLS), concurrency rejection, import parsing/sanitization, and autosave state machine. |
| **Hosting** | **Vercel** (static Vite build + SPA rewrite via `vercel.json`) + **Supabase Cloud (Free Tier)** | Zero-cost reviewable live URL. GitHub Actions cron mitigates Supabase's 7-day inactivity pause. |

> **Note on "light backend":** Because Supabase provides Auth, Postgres, and the Data API directly, we intentionally **drop a separate custom Express/Node server** unless you explicitly want one (see Section 13). Security still runs strictly on the server inside Postgres (RLS, private `SECURITY DEFINER` helpers, column grants, and triggers).

---

## 3. Verified 2026 Platform Notes & Security Invariants

1. **Supabase API Keys (new key format):**
   - Legacy `anon` and `service_role` JWT keys are deprecated (removal targeted early 2027).
   - Frontend uses **only** `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). Safe to expose in browser; strictly constrained by PostgreSQL grants and RLS.
   - `SUPABASE_SECRET_KEY` (`sb_secret_...`) bypasses RLS and is used **only** in local/CI scripts (`supabase/seed.mjs`, keepalive GitHub Action, optional admin test cleanup). **Never** prefix it with `VITE_` or commit it.
2. **Defense-in-Depth (Grants + RLS + Triggers):**
   - Enable RLS on **every** table in `public`.
   - Revoke default privileges from `PUBLIC` and `anon` on all app tables and functions.
   - Grant **column-level `UPDATE (title, content, version)`** on `public.documents` to `authenticated` so an editor cannot mutate `owner_id`, `id`, or `created_at` (RLS controls rows, not columns).
   - Reinforce immutability and optimistic locking with a `BEFORE UPDATE` trigger.
3. **Avoid Infinite RLS Recursion Safely:**
   - `documents` policies need to check `document_shares`; `document_shares` policies need to check `documents`. Cross-table queries under RLS cause infinite recursion.
   - Put `SECURITY DEFINER` helpers in a **non-exposed `private` schema** (excluded from PostgREST Exposed Schemas so they are **never** callable via `/rest/v1/rpc/...`).
   - Always pin `SET search_path = ''`, fully qualify object names (`public.documents`, `auth.uid()`), `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated`, then `GRANT USAGE ON SCHEMA private TO authenticated` and `GRANT EXECUTE` on only the required helpers to `authenticated`.
   - Wrap `auth.uid()` as `(select auth.uid())` inside RLS policies for Postgres initPlan caching.
4. **Supabase Free-Tier Pause Mitigation:**
   - Free-tier projects pause after **7 days** of low database activity (emails sent ~1 week before and on pause; restorable for 1 year).
   - Include `.github/workflows/keepalive.yml` running every 3 days to perform a lightweight Postgres read against Supabase via `SUPABASE_URL` + `SUPABASE_SECRET_KEY` stored in GitHub repository secrets. Document this clearly in `README.md`.
5. **Tiptap v3 & Mammoth Notes:**
   - Tiptap v3 bundles `Underline` inside `@tiptap/starter-kit` (no separate `@tiptap/extension-underline` needed; verify during install).
   - `mammoth.convertToHtml` drops Word underlines unless given `styleMap: ["u => u"]`.
6. **Modern Web Guidance Standards:**
   - **Modals:** Native `<dialog>` via `showModal()` (no `role="dialog"`, `aria-modal`, custom focus trap, or manual `Esc` handler). Add `overscroll-behavior: contain` on `dialog:modal` and `overflow: hidden; overscroll-behavior: contain` on `dialog::backdrop`. Put `autofocus` on **Cancel** in destructive confirmations; reset `dialog.returnValue = ''` on close. Progressive-enhance `closedby="any"` with pointer-outside fallback if needed for Safari.
   - **Toolbar:** `role="toolbar"`, `focusgroup="toolbar wrap"`, `aria-label="Text formatting"`, `role="group"` per section, `role="separator" aria-orientation="vertical"`, `aria-pressed` only on stateful toggles (bold/italic/underline/heading/lists), `aria-disabled="true"` (not `disabled`) for disabled controls, roving-tabindex fallback when `!('focusGroup' in HTMLElement.prototype)`, `min-inline-size`/`min-block-size` ≥ 24px (enlarged under `@media (pointer: coarse)`), visible `:focus-visible` outline, and an external `<p role="status">` live region for save/copy/import announcements.
   - **IME-safe Enter submit:** Inline rename and email-share inputs listening to `Enter` check `event.isComposing || event.keyCode === 229` before submitting (handles Safari WebKit ordering bug). Always keep an explicit submit button.
   - **HTML Sanitization:** Sanitize `.md` and `.docx` HTML with `DOMPurify` using an explicit allowlist matching Tiptap `StarterKit` tags (`KEEP_CONTENT: false`, `ALLOW_ARIA_ATTR: false`, `ALLOW_DATA_ATTR: false`, `ALLOWED_ATTR: []`) before converting to ProseMirror JSON via `generateJSON()`. Never persist or render raw HTML via `dangerouslySetInnerHTML`.

---

## 4. Database Schema, RLS, Grants & Triggers

Single versioned migration: `supabase/migrations/0001_initial_schema.sql`

### Tables
- **`public.profiles`**
  - `id uuid primary key references auth.users(id) on delete cascade`
  - `email text not null unique` (stored lowercase)
  - `full_name text not null`
  - `avatar_color text not null default '#2563EB'`
  - `created_at timestamptz not null default now()`
- **`public.documents`**
  - `id uuid primary key default gen_random_uuid()`
  - `owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade`
  - `title text not null default 'Untitled Document' check (char_length(title) between 1 and 200)`
  - `content jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb check (jsonb_typeof(content) = 'object' and content->>'type' = 'doc')`
  - `version integer not null default 1 check (version >= 1)`
  - `source_type text not null default 'created' check (source_type in ('created', 'txt', 'md', 'docx'))`
  - `created_at timestamptz not null default now()`
  - `updated_at timestamptz not null default now()`
- **`public.document_shares`**
  - `id uuid primary key default gen_random_uuid()`
  - `document_id uuid not null references public.documents(id) on delete cascade`
  - `user_id uuid not null references public.profiles(id) on delete cascade`
  - `role text not null check (role in ('viewer', 'editor'))`
  - `created_at timestamptz not null default now()`
  - `unique (document_id, user_id)`

### Indexes
- `documents_owner_updated_idx on public.documents (owner_id, updated_at desc)`
- `document_shares_user_idx on public.document_shares (user_id, document_id)`
- `document_shares_doc_idx on public.document_shares (document_id)`
- `profiles_email_lower_idx on public.profiles (lower(email))`

### Private `SECURITY DEFINER` Helpers (non-exposed schema `private`)
- `private.is_document_owner(p_doc_id uuid) returns boolean`
- `private.has_document_access(p_doc_id uuid) returns boolean` (true if owner OR share exists)
- `private.has_editor_access(p_doc_id uuid) returns boolean` (true if owner OR share with `role = 'editor'`)
- All three use `security definer`, `stable`, `set search_path = ''`, check `(select auth.uid())` internally (no caller-supplied `user_id`), and have `EXECUTE` revoked from `PUBLIC, anon` and granted only to `authenticated`.

### Triggers
- `on_auth_user_created` (`AFTER INSERT ON auth.users`): `SECURITY DEFINER`, `set search_path = ''` — inserts row into `public.profiles` (lowercase email, `raw_user_meta_data->>'full_name'` fallback to email prefix).
- `trg_documents_before_update` (`BEFORE UPDATE ON public.documents`): `SECURITY INVOKER`, `set search_path = ''`:
  - Rejects changes to `id`, `owner_id`, `created_at`, `source_type`
  - Enforces `NEW.version = OLD.version + 1` (prevents silent overwrites or arbitrary version jumps)
  - Sets `NEW.updated_at := now()`
- `trg_shares_prevent_owner_share` (`BEFORE INSERT OR UPDATE ON public.document_shares`): `SECURITY DEFINER`, `set search_path = ''` — rejects sharing a document with its own owner.

### Grants & RLS Matrix

| Table | `anon` | `authenticated` Grants | `SELECT` | `INSERT` | `UPDATE` | `DELETE` |
| --- | --- | --- | --- | --- | --- | --- |
| `profiles` | none | `SELECT` (own profile update optional: `full_name`) | Any authenticated user (enables email sharing & owner display) | Trigger only | Own row (`full_name`) or none | none |
| `documents` | none | `SELECT`, `INSERT (title, content, source_type, owner_id)`, `UPDATE (title, content, version)`, `DELETE` | Owner OR shared user (`private.has_document_access`) | `owner_id = (select auth.uid())` | Owner OR editor (`private.has_editor_access`) | Owner only |
| `document_shares` | none | `SELECT`, `INSERT (document_id, user_id, role)`, `UPDATE (role)`, `DELETE` | Doc owner OR `user_id = (select auth.uid())` | Doc owner only | Doc owner only | Doc owner only (or recipient leaving—decide cleanly) |

> **Important PostgREST detail:** When `documents.owner_id` is omitted on `INSERT`, Postgres fills `default auth.uid()` (note: `(select auth.uid())` initPlan wrapping is for RLS policies, not column `DEFAULT` expressions). Verify during RLS integration test that `INSERT` with `title, content, source_type` works and that explicitly supplying someone else's `owner_id` is rejected.

### Seeded Accounts (`supabase/seed.mjs`, idempotent, run with `SUPABASE_SECRET_KEY`)
| Name | Email | Password | Seeded Docs |
| --- | --- | --- | --- |
| **Alice Chen** | `alice@ajaia.demo` | `DemoPass123!` | "Q1 Product Roadmap" (shared w/ Bob as **editor**, Charlie as **viewer**), "Private Scratchpad" (unshared) |
| **Bob Patel** | `bob@ajaia.demo` | `DemoPass123!` | "Onboarding Checklist" (shared w/ Alice as **viewer**) |
| **Charlie Kim** | `charlie@ajaia.demo` | `DemoPass123!` | "API Design Notes" (unshared) |

> Seeded docs demonstrate every access state immediately upon first sign-in: **Owner**, **Editor**, **Viewer**, and **Stranger (blocked)**. Demo passwords are clearly labeled as public demo-only credentials in the UI and `README.md`.

---

## 5. Core Features & Functional Requirements

### 5.1 Auth & Session Flow (`/login`)
- Standard email + password **Sign In** and **Sign Up** form (with validation & friendly Supabase error messages).
- **One-click demo sign-in buttons** for Alice, Bob, and Charlie (calls real `supabase.auth.signInWithPassword` — NOT a mocked local switcher).
- Authenticated user menu in app header showing name, email, avatar, and **Sign Out** (plus quick "Switch demo user" helper optional — signs out and logs into the chosen demo account after warning if unsaved changes exist).
- Session persists across page refreshes via Supabase Auth client.
- If a signed-in user opens `/doc/:id` they don't own and aren't shared on, show a clean **"Document not found or you don't have access"** screen (never leak title or existence!).

### 5.2 Workspace Dashboard (`/`)
- Filter tabs: **All**, **Owned by me**, **Shared with me** + live title search input.
- Clear visual distinction:
  - **Owned** badge vs **Shared · Editor** / **Shared · Viewer** badge
  - Owner name & avatar chip on every row
  - Source pill when imported (`TXT`, `MD`, `DOCX`)
  - Last updated timestamp (`Intl.RelativeTimeFormat`)
- Primary actions:
  - **New Document** → inserts row (`Untitled Document`, empty ProseMirror doc, `version: 1`) and navigates to `/doc/:id`.
  - **Import File** button + drag-and-drop overlay supporting `.txt`, `.md`, `.docx` (≤ 2 MB) with explicit hint text: *"Supports .txt, .md, and .docx (max 2 MB)"*.
- Row actions: Open, Rename (inline or `<dialog>`), Share (owner only), Delete (owner only, native `<dialog>` confirmation with `Cancel` autofocused).
- Clean empty states for each filter tab and search query.

### 5.3 Document Editor (`/doc/:id`)
- **Formatting (via Tiptap v3 `StarterKit`):**
  - Headings: Paragraph, H1, H2, H3
  - Inline marks: **Bold**, *Italic*, <u>Underline</u>
  - Lists: Bulleted list, Ordered list
  - Undo / Redo (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`)
  - Keyboard shortcuts (`Cmd/Ctrl+B`, `I`, `U`, `S`)
  - Safe bonus already in `StarterKit`: Blockquote, Inline code / Code block, Horizontal rule (keep toolbar focused and uncluttered; put only core formatting in primary bar).
- **Inline Rename:**
  - Single-line editable input for Owner & Editor; read-only heading for Viewer.
  - IME-safe Enter commit, Escape revert, trim & fallback if emptied (show validation error instead of saving blank title).
- **Role Enforcement in UI (mirroring RLS):**
  - **Viewer:** Tiptap `editable: false`, formatting toolbar hidden or disabled, calm banner: *"View only — shared by [Owner Name]"*. No Save or Delete buttons.
  - **Editor:** Full editing, rename, autosave, Save, Export. Cannot Delete document or modify Sharing permissions (Share button opens read-only collaborator list or shows "Only owner can manage sharing").
  - **Owner:** Full access including Share management & Delete.
- **Persistence & Optimistic Concurrency Save Engine (`src/lib/saveCoordinator.ts`):**
  - Pure, unit-testable state machine with states: `saved` | `dirty` | `saving` | `conflict` | `error` | `readonly`.
  - Debounced autosave (**800 ms** after last edit or title change) + immediate flush on `Cmd/Ctrl+S` or **Save** button.
  - **Single-flight guarantee:** At most **one** `UPDATE` request in flight at a time. Edits arriving while saving are flagged dirty and trigger exactly one follow-up save after the in-flight request resolves with the new `version`.
  - Exact update query:
    ```ts
    const { data, error } = await supabase
      .from('documents')
      .update({ title, content, version: expectedVersion + 1 })
      .eq('id', docId)
      .eq('version', expectedVersion)
      .select('id, version, updated_at')
      .maybeSingle();
    ```
  - If `data === null` and no error: re-fetch `id, version` to distinguish **409-equivalent stale version conflict** (doc exists, newer version present → pause autosave, show conflict banner with *"Reload latest"* and *"Copy my draft"* / *"Download .md"*) from **access revoked / deleted** (redirect notice).
  - Warn via `beforeunload` if leaving while `dirty`, `saving`, or `conflict`.
  - Confirm `saved` only when Supabase actually returns the updated row.

### 5.4 File Upload / Import Pipeline (`src/lib/importFile.ts`)
- Supported formats (stated clearly in UI & `README.md`): **`.txt`**, **`.md`**, **`.docx`**
- Max file size: **2 MB** (`2 * 1024 * 1024` bytes)
- Validation:
  - Reject unsupported extensions (e.g., `.doc`, `.pdf`, `.png`, `.exe`) with a clear message listing supported types.
  - Reject empty files (0 bytes) and files > 2 MB.
  - Catch corrupt/invalid `.docx` zip archives gracefully without crashing.
- Conversion:
  - `.txt` → normalize line endings, build ProseMirror JSON paragraphs directly (no HTML parsing needed, XSS-impossible).
  - `.md` → `marked.parse(text, { gfm: true, breaks: true })` → `DOMPurify` (strict allowlist) → `generateJSON()`.
  - `.docx` → `mammoth.convertToHtml({ arrayBuffer }, { styleMap: ['u => u'] })` → `DOMPurify` (strict allowlist) → `generateJSON()`. Surface non-fatal Mammoth warnings via a subtle dismissible notice.
- Title derived from filename (strip extension, sanitize whitespace, clamp to 120 chars, fallback `"Imported Document"`).
- Creates a new owned document in Supabase with `source_type` set and opens `/doc/:id`.

### 5.5 Sharing Dialog (`src/components/ShareDialog.tsx`)
- Native `<dialog>` opened via `showModal()`.
- Lists owner (`Owner` pill) and all current collaborators with role selector (`Viewer` / `Editor`) and **Remove** button.
- Add collaborator form:
  - Email input (`type="email"`, normalized lowercase/trimmed) + Role dropdown (`Viewer` default, or `Editor`) + **Share** button.
  - Quick-pick chips for other seeded/known workspace users not yet added (zero-friction review!).
  - Clear errors: invalid email, account not found, already shared (updates role or informs), cannot share with owner.
- Non-owner viewing collaborators sees read-only list with note: *"Only the owner can change sharing settings."*

### 5.6 Optional Stretch (build ONLY after core + tests pass)
- **Export to Markdown (`.md`) & Print / Save as PDF** (clean ~60-line utility walking ProseMirror JSON → Markdown + `window.print()` with `@media print` stylesheet hiding chrome/toolbar). Pairs naturally with `.md` import and avoids bloat.

---

## 6. UI & Visual Design Direction

- **Aesthetic:** Calm, crisp, modern editorial productivity workspace (light mode default, generous breathing room, paper-like reading measure ~720 px max width for the editor body).
- **Palette (semantic CSS custom properties in `src/index.css`):**
  - App background / canvas: `#F8F7F4` (warm off-white)
  - Paper / elevated surfaces: `#FFFFFF`
  - Hairline borders: `#E5E3DC`
  - Primary ink: `#18181B`
  - Secondary / muted ink: `#57534E`
  - Primary accent: `#1D4ED8` (deep crisp blue; hover `#1E40AF`, subtle tint `#EFF6FF`)
  - Status hues: saved `#15803D`, saving `#57534E`, warning/conflict `#B45309`, destructive `#B91C1C`
- **Typography:** Clean sans UI (`Inter` or system UI stack) with strong weight/size hierarchy; editor content uses readable line height (`1.7`) and clear H1/H2/H3/list spacing inside `.ProseMirror`.
- **Responsive:** Sidebar/filter bar collapses gracefully on mobile; editor toolbar scrolls horizontally with hidden scrollbar & edge fade on narrow viewports so buttons remain ≥ 32 px tappable.
- **Accessibility:** Semantic landmarks (`<header>`, `<nav>`, `<main>`), labeled inputs, native `<dialog>`, accessible `role="toolbar"`, keyboard navigation, visible `:focus-visible` rings, `@media (prefers-reduced-motion: no-preference)` transitions, `@media (forced-colors: active)` safe borders.

---

## 7. Repository Structure

```text
Ajaia-Assignment-MohammedYaseen/
├── AGENTS.md                        # This spec & running AI workflow log
├── README.md                        # Setup, env vars, seeded users, supported files, deploy & keepalive
├── ARCHITECTURE.md                  # Priorities, schema/RLS design, tradeoffs, incomplete items, next 2–4 hrs
├── AI_WORKFLOW.md                   # Authentic AI-native workflow note
├── SUBMISSION.md                    # Exact inventory of Drive deliverables + live URL + credentials
├── WALKTHROUGH_SCRIPT.md            # Tight 3–5 min Loom/YouTube script (keep out of Drive or optional)
├── .env.example                     # VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, (script-only) SUPABASE_SECRET_KEY
├── .gitignore                       # .env*, node_modules, dist, etc.
├── .github/workflows/keepalive.yml  # Scheduled 3-day ping preventing Supabase free-tier pause
├── vercel.json                      # SPA fallback rewrite + basic security headers
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── supabase/
│   ├── migrations/
│   │   └── 0001_initial_schema.sql  # Tables, indexes, private helpers, triggers, grants, RLS
│   └── seed.mjs                     # Idempotent demo user + sample docs seeder (uses SUPABASE_SECRET_KEY)
├── src/
│   ├── main.tsx
│   ├── App.tsx                      # Auth gate + BrowserRouter routes (/login, /, /doc/:id)
│   ├── index.css                    # Tailwind v4 + design tokens + .ProseMirror + @media print
│   ├── types/
│   │   └── database.ts              # Typed Row/Insert/Update interfaces & ProseMirror doc type
│   ├── lib/
│   │   ├── supabase.ts              # Typed Supabase client (env validation)
│   │   ├── extensions.ts            # Shared Tiptap StarterKit extension config (editor + importer)
│   │   ├── importFile.ts            # .txt / .md / .docx validation, sanitize, generateJSON
│   │   ├── exportMarkdown.ts        # Optional stretch: ProseMirror JSON → .md download
│   │   ├── saveCoordinator.ts       # Pure single-flight debounced autosave + conflict state machine
│   │   └── format.ts                # Relative time & filename sanitization helpers
│   ├── contexts/
│   │   └── AuthContext.tsx          # Session, profile, signIn/signUp/signOut, demo user helper
│   ├── components/
│   │   ├── AppHeader.tsx
│   │   ├── EditorToolbar.tsx        # Accessible role="toolbar" with focusgroup + fallback
│   │   ├── RichTextEditor.tsx       # Tiptap v3 wrapper
│   │   ├── ShareDialog.tsx          # Native <dialog> sharing manager
│   │   ├── ConfirmDialog.tsx        # Native <dialog> destructive confirm
│   │   └── ImportDropzone.tsx       # File picker + drag-and-drop overlay
│   └── pages/
│       ├── LoginPage.tsx
│       ├── DashboardPage.tsx
│       └── DocumentPage.tsx
└── tests/
    ├── importFile.test.ts           # Unit: .txt/.md/.docx parsing, underline preservation, XSS stripping, size/type errors
    ├── saveCoordinator.test.ts      # Unit: debounce, single-flight coalescing, conflict detection, error retry
    ├── exportMarkdown.test.ts       # Unit (if stretch added)
    └── rls.integration.test.ts      # Live/local Supabase RLS test (skipped cleanly if env absent, run before submit!)
```

---

## 8. Test Plan (What Must Pass Before Submission)

### Automated Unit Tests (always run via `npm test`)
1. **`importFile.test.ts`:**
   - Parses `.txt` into paragraphs (preserves line breaks, strips `\r\n`, escapes HTML-like text like `<script>`).
   - Parses `.md` headings, bold, italic, bullet/ordered lists into Tiptap JSON.
   - Strips `<script>`, `<img onerror=...>`, `onclick`, and disallowed tags during sanitization.
   - Preserves underline `<u>` in `.docx` (via a tiny generated fixture or mocked mammoth output + real `mammoth` buffer test if fixture added).
   - Rejects unsupported extension (`.pdf`), empty file (0 B), and oversized file (> 2 MB).
2. **`saveCoordinator.test.ts`:**
   - Never fires more than **1 save request in flight** simultaneously.
   - Coalesces rapid edits during an in-flight save into a single follow-up save using the **updated version**.
   - Transitions to `conflict` (and pauses autosave) on stale-version miss (`null` returned while doc still exists).
   - Transitions to `error` on transient failure and retries cleanly when user hits Retry or edits again.
   - Never fires saves in `readonly` mode.

### Automated RLS Security Integration Tests (`tests/rls.integration.test.ts`)
Runs against the real Supabase project (gated on env vars so unit tests work offline for reviewers):
1. **Unauthenticated (`anon`)** cannot read `profiles`, `documents`, or `document_shares`.
2. **Stranger (Charlie)** cannot read, update, or delete Alice's unshared `"Private Scratchpad"`.
3. **Viewer (Charlie)** can read Alice's `"Q1 Product Roadmap"`, **cannot** update its title/content/version, **cannot** delete it, **cannot** add/remove shares.
4. **Editor (Bob)** can read and update `"Q1 Product Roadmap"` with matching `version` (bumping `version` + 1), **cannot** update with stale `version` (0 rows affected), **cannot** mutate `owner_id` (rejected by column grant / trigger), **cannot** delete it, **cannot** alter `document_shares`.
5. **Owner (Alice)** can create, update, share, change Bob's role, revoke access (after which Bob loses read/write immediately), and delete a temporary test doc (cascades shares).
6. **Self-share** (Alice sharing with Alice) is rejected.
7. Clean up all temporary rows created during the test.

### Manual Smoke Checklist (before recording video)
- Fresh incognito tab on live Vercel URL → login as Alice → create doc → format H1/H2/bold/italic/underline/bullets/numbers → refresh → verify formatting survives.
- Upload `.txt`, `.md`, and `.docx` (with underline!) → verify editable + persisted; try `.pdf` and >2 MB → verify friendly error.
- Share doc with Bob as Viewer → switch to Bob → verify read-only banner + cannot edit → switch to Alice → upgrade Bob to Editor → open two tabs (Alice & Bob) → save in tab 1 → save in tab 2 → verify **conflict banner** appears instead of silent overwrite!
- Check browser console (0 errors) & Supabase Security Advisor (0 critical RLS lints).

---

## 9. Step-by-Step Build Order

1. **Review & approve `AGENTS.md`** *(current step)*.
2. **Scaffold Vite + React + TS + Tailwind v4 + Tiptap v3 + dependencies**, add `vercel.json` & `.env.example`, verify `npm run build`, and optionally deploy an empty skeleton early.
3. **Write Supabase migration (`0001_initial_schema.sql`) + `seed.mjs` + `keepalive.yml`**, verify schema/grants/RLS on Supabase project.
4. **Build Auth & Workspace Dashboard** (`AuthContext`, `LoginPage` w/ seeded demo buttons, `DashboardPage`, `ConfirmDialog`).
5. **Build Editor & Save Coordinator** (`extensions.ts`, `saveCoordinator.ts`, `EditorToolbar`, `RichTextEditor`, `DocumentPage` w/ inline IME-safe rename + conflict banner).
6. **Build Sharing Flow** (`ShareDialog` w/ owner/editor/viewer, quick-pick chips, role change, revoke).
7. **Build File Import Pipeline** (`importFile.ts`, `ImportDropzone`, validation & Mammoth `u => u`).
8. **Optional Stretch:** `exportMarkdown.ts` + `@media print` PDF export.
9. **Write & run Vitest unit tests + live Supabase RLS integration tests**; fix anything caught; run `npm run build` & `tsc --noEmit`.
10. **Deploy live build to Vercel**, run full incognito smoke checklist, check Supabase Security Advisor.
11. **Write final deliverables:** `README.md`, `ARCHITECTURE.md`, `AI_WORKFLOW.md`, `SUBMISSION.md`, `WALKTHROUGH_SCRIPT.md`, screenshots.

---

## 10. Manual Steps Needed From You

- [ ] **Create a Supabase project** (free tier) and copy:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`)
  - `SUPABASE_SECRET_KEY` (`sb_secret_...` — keep local & in GitHub secrets only)
- [ ] **Verify PostgREST Exposed Schemas** only includes `public` (and `graphql_public` if default) — **not** `private`.
- [ ] **Run `0001_initial_schema.sql`** in Supabase SQL Editor (or via Supabase CLI / Supabase plugin if connected) and run `node supabase/seed.mjs` locally with `.env.seed` / env vars.
- [ ] **Connect GitHub repo → Vercel** and set `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY`.
- [ ] **Add GitHub repo secrets** `SUPABASE_URL` and `SUPABASE_SECRET_KEY` for `.github/workflows/keepalive.yml`.
- [ ] **Record the 3–5 minute Loom/YouTube walkthrough video** (I'll give you a crisp script & talking points) and drop the link into a `.txt` file.
- [ ] **Package the single Google Drive folder** matching `SUBMISSION.md` (exclude `node_modules` and `.env`).

---

## 11. Submission Deliverables Mapping (Google Drive Folder)

- Source code (clean repo zip or folder without `node_modules` / `.env`)
- `README.md` (local setup, seeded users, supported file types, deploy & keepalive)
- `ARCHITECTURE.md` (priorities, data model, RLS, concurrency, tradeoffs, working vs incomplete, next 2–4 hours)
- `AI_WORKFLOW.md` (tools used, speedups, changed/rejected AI output, verification steps)
- `SUBMISSION.md` (inventory of folder, live URL, demo credentials)
- `VIDEO_LINK.txt` (unlisted Loom/YouTube URL)
- `screenshots/` (login, dashboard, editor, share dialog, conflict banner)

---

## 12. AI Workflow Log (Updated Live During Build)

| Phase | Tool | What AI Helped With | What We Changed / Rejected | How We Verified |
| --- | --- | --- | --- | --- |
| Planning | Antigravity | Researched 2026 Supabase key/RLS changes, Tiptap v3 `StarterKit` bundling, `modern-web-guidance` patterns, drafted `AGENTS.md` | Dropped a separate custom Express backend in favor of Supabase BaaS + RLS + private schema helpers; replaced legacy `anon`/`service_role` terminology with `sb_publishable_`/`sb_secret_`; fixed `DEFAULT (select auth.uid())` (invalid subquery in Postgres `DEFAULT`) to `DEFAULT auth.uid()` | Official Supabase docs search, Tiptap v3 docs search, `modern-web-guidance` guides |
| Scaffolding & Build | Antigravity | Scaffolded Vite + React 19 + TS + Tailwind v4 + Tiptap v3 app, SQL migration, seed script, UI components, and Vitest unit/RLS suites | Switched `Database` row definitions from `interface` to `type` aliases (required by `@supabase/supabase-js` v2.121.0 `GenericTable` constraint); dropped `@tiptap/html` (whose Node export pulls in `happy-dom`) in favor of `@tiptap/core`'s `getSchema` + `@tiptap/pm/model` `DOMParser` directly; lazy-loaded `mammoth` into its own chunk; removed redundant `@types/dompurify` stub; fixed `ImportValidationError` constructor options | `tsc --noEmit`, `vite build` (1.82s, mammoth split to 311 kB chunk), `vitest run` (12/12 unit tests passing) |
| Schema Audit (Pre-Deploy) | Antigravity + 2 `research` subagents | Parallel security/RLS audit and requirements/query review of `0001_initial_schema.sql` vs `AGENTS.md`, `seed.mjs`, and frontend queries | Added `octet_length(content::text) <= 5 MB` + array shape check on `documents.content`; tightened untrimmed length & control-char checks + `documents_before_insert` trim trigger; changed `trg_shares_prevent_owner_share` from `BEFORE` to `AFTER INSERT OR UPDATE OF (document_id, user_id)` to close `(doc_id, owner_id)` RLS oracle; dropped `owner_id` from `authenticated` `INSERT` grant; fixed `abs(hashtext(...)::bigint)` INT_MIN overflow; slimmed RLS helpers to share-only checks; aligned `document_shares` `SELECT` policy with collaborator-list UI; dropped 2 redundant indexes (`document_shares_doc_idx`, `profiles_email_lower_idx`); added `documents_updated_at_idx`; removed `content` from `DashboardPage` select; switched `ShareDialog` to `.upsert()`; fixed editor→viewer downgrade detection in `DocumentPage`; tightened `documents.Insert` TS type; fixed `seed.mjs` duplicate-title `.limit(1)` | Applied via Supabase MCP `apply_migration` |
| Live DB Verification & Docs | Antigravity + Supabase MCP | Provisioned `collabdocs-ajaia`, seeded 3 demo accounts & 4 docs, ran advisors, live RLS tests, and wrote final docs | Public `auth.signUp()` rejected `.demo` TLD and hit email rate limits, so seeded demo users via idempotent SQL (matching Admin API `seed.mjs`) and verified real `signInWithPassword` works for all 3 | Security Advisor: 0 lints; 10 live RLS checks PASS (7 Vitest tests in `rls.integration.test.ts`); `tsc --noEmit && vite build`; `vitest run` 13/13 unit tests PASS |
| Post-Build 3-Subagent Audit & Fixes | Antigravity + 3 `research` subagents | Audited every original prompt requirement, Task 5 quality, secret hygiene, and doc accuracy | Fixed critical `ShareDialog` `.upsert()` vs `UPDATE (role)` grant bug (`42501`), removed `Authorization: Bearer` from `keepalive.yml` (opaque `sb_secret_` key), fixed `TOKEN_REFRESHED` reset (`user?.id`), added doc-switch race guard & `shareRow` error check, fixed `EditorToolbar` roving-tabindex deps, preserved link/table text & H4–H6 on import, stripped `\u0000` in `.txt`, replaced mocked `mammoth` spy with real in-memory `.docx` ZIP test, fixed `AppHeader` demo switch & `SaveCoordinator` mid-flight readonly, hardened `.gitignore`, synced all docs | `tsc --noEmit && vite build`, `vitest run` (13/13 unit), live `ShareDialog` `insert`/`update`/`23505`/`upsert->42501` verification |

---

## 13. Open Decisions to Confirm Before Coding

1. **Custom backend vs. Supabase-only:** Confirm you're happy dropping a separate Express/Node server and using Supabase (Auth + Postgres + RLS + triggers + RPCs) as the lightweight backend.
2. **Optional stretch:** Include **Export to `.md` + Print/PDF** after core is done? *(Recommended: tiny footprint, pairs cleanly with `.md` import.)*
3. **Leaving a shared document:** Should a shared user be able to click *"Leave document"* (delete their own share row), or keep share removal owner-only for simplicity? *(Default: owner-only.)*
4. **Supabase project readiness:** Do you already have a Supabase project created, or should we scaffold the frontend + SQL + seed script first while you spin one up?
5. **Visual style:** Confirm warm editorial light mode (paper `#FFFFFF` on `#F8F7F4`, crisp blue `#1D4ED8` accent).
