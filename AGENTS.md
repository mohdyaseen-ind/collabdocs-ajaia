# AGENTS.md — CollabDocs (Ajaia AI Full-Stack Assignment)

> **Status:** Shipped locally, pushed to GitHub (`https://github.com/mohdyaseen-ind/collabdocs-ajaia`), and verified on live Supabase (`collabdocs-ajaia`, `zalqrcaxlevwfqvyhxxc`). Built on Material UI v9; see `DESIGN_RULES.md` for UI rules and `README.md`, `ARCHITECTURE.md`, `AI_WORKFLOW.md`, and `SUBMISSION.md` for reviewer documentation.

---

## 1. Objective & Product Principles

Build a **lightweight internal collaborative document editor** for the Ajaia AI product-engineering assignment. Reviewers evaluate **product judgment, full-stack execution, clear prioritization, tradeoffs, and practical AI usage**—not Google Docs feature parity.

### Core Product Loop (rock-solid end to end)
1. Sign in as a seeded user (or create an account) with zero reviewer friction.
2. Create, rename, open, edit (rich text), autosave, manually save, and delete documents.
3. Import `.txt`, `.md`, or `.docx` (≤ 2 MB) directly into a new editable document.
4. Share a document with another user as **Viewer** or **Editor**, revoke access, change roles, and visibly distinguish **Owned by me** vs. **Shared with me**.
5. Persist documents, rich-text structure, sharing permissions, version snapshots, and comments across refreshes and deployments.
6. Handle concurrency safely without real-time co-editing (optimistic locking with version numbers + single-flight autosave), enhanced with lightweight Realtime Presence avatars.

### Explicitly Out of Scope (document in `README.md` & `ARCHITECTURE.md`)
- Real-time multi-cursor CRDT collaboration (Yjs / WebSockets)
- Inline text-anchored suggestion mode / track changes
- `@mentions`
- Nested folders, tags, complex page pagination, embedded image uploads
- Enterprise SSO / OAuth / org billing

*(Doc-level comments, immutable version history snapshots with restore, Markdown export, Print/PDF, and Realtime Presence viewer/editor avatars are implemented.)*

---

## 2. Architecture Decision: Light Frontend + Supabase Backend

| Layer | Choice | Why |
| --- | --- | --- |
| **Frontend** | **Vite + React 19 + TypeScript + Material UI v9** (`@mui/material@9.6.0`, `@mui/icons-material@9.6.0`, `@emotion/react`, `@emotion/styled`) | Lightweight static SPA behind login; no SSR/SEO needed, fast HMR, single static deploy on Vercel, cohesive Material 3 component system (replaced Tailwind CSS v4). |
| **Editor** | **Tiptap v3** (`@tiptap/core`, `@tiptap/pm`, `@tiptap/react`, `@tiptap/starter-kit`) | ProseMirror-based structured rich text; `Underline` is bundled in `@tiptap/starter-kit` v3. Stores JSON (`jsonb`)—no raw untrusted HTML stored or rendered. |
| **Backend & DB** | **Supabase (Auth + Postgres + RLS + SQL RPCs + Triggers + Realtime Presence)** | Eliminates a separate Express/Node server, CORS config, extra host, and server cold starts. **RLS + column grants + triggers + RPCs** act as the real server-side authorization layer. |
| **File Parsing** | Browser-side **`mammoth`** (lazy-loaded, `.docx`), **`marked`** (`.md`), plain text (`.txt`), sanitized with **`DOMPurify`** → **`@tiptap/core` `getSchema()` + `@tiptap/pm/model` `DOMParser`** | Fast, zero server memory/upload limits, strict allowlist before converting directly to ProseMirror JSON (dropped `@tiptap/html` / `generateJSON()` to avoid pulling `happy-dom` into Node). |
| **Testing** | **Vitest** (5 offline unit test files + 1 live Supabase RLS integration suite) | Proves security boundaries (RLS), concurrency rejection, cache dedupe/isolation, import parsing/sanitization, Markdown export, and autosave state machine. |
| **Hosting** | **Vercel** (static Vite build + SPA rewrite via `vercel.json`) + **Supabase Cloud (Free Tier)** | Zero-cost reviewable live URL. GitHub Actions cron mitigates Supabase's 7-day inactivity pause. |

> **Note on "light backend":** Because Supabase provides Auth, Postgres, and the Data API directly, we intentionally dropped a separate custom Express/Node server (see Section 13). Security runs strictly on the server inside Postgres (RLS, private `SECURITY DEFINER` helpers, column grants, and triggers).

---

## 3. Verified 2026 Platform Notes & Security Invariants

1. **Supabase API Keys (new key format):**
   - Legacy `anon` and `service_role` JWT keys are deprecated (removal targeted early 2027).
   - Frontend uses **only** `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). Safe to expose in browser; strictly constrained by PostgreSQL grants and RLS.
   - `SUPABASE_SECRET_KEY` (`sb_secret_...`) bypasses RLS and is used **only** in local/CI scripts (`supabase/seed.mjs`, keepalive GitHub Action, RLS test cleanup). Send opaque `sb_secret_` keys via the `apikey` header only (not `Authorization: Bearer`). **Never** prefix it with `VITE_` or commit it.
2. **Defense-in-Depth (Grants + RLS + Triggers):**
   - Enable RLS on **every** table in `public`.
   - Revoke default privileges from `PUBLIC`, `anon`, and `authenticated` on all app tables and functions, then grant only the required operations and columns to `authenticated`.
   - Grant **column-level `UPDATE (title, content, version)`** and omit `owner_id` from `INSERT` on `public.documents` so editors cannot mutate `owner_id`, `id`, `created_at`, or `source_type` and callers cannot spoof `owner_id` on insert.
   - Reinforce immutability, trimming, control-char stripping, and optimistic locking with `BEFORE INSERT` / `BEFORE UPDATE` triggers.
3. **Avoid Infinite RLS Recursion Safely:**
   - `documents` policies need to check `document_shares`; `document_shares` policies need to check `documents`. Cross-table queries under RLS cause infinite recursion.
   - Put `SECURITY DEFINER` helpers in a **non-exposed `private` schema** (excluded from PostgREST Exposed Schemas so they are **never** callable via `/rest/v1/rpc/...`).
   - Always pin `SET search_path = ''`, fully qualify object names (`public.documents`, `auth.uid()`), `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated`, then `GRANT USAGE ON SCHEMA private TO authenticated` and `GRANT EXECUTE` on only the required helpers to `authenticated`.
   - Wrap `auth.uid()` as `(select auth.uid())` inside RLS policies for Postgres initPlan caching.
4. **Supabase Free-Tier Pause Mitigation:**
   - Free-tier projects pause after **7 days** of low database activity (emails sent ~1 week before and on pause; restorable for 1 year).
   - `.github/workflows/keepalive.yml` runs every 3 days to perform a lightweight Postgres read against `/rest/v1/profiles?select=id&limit=1` via `SUPABASE_URL` + `SUPABASE_SECRET_KEY` (using `apikey` header only) stored in GitHub repository secrets.
5. **Tiptap v3 & Mammoth Notes:**
   - Tiptap v3 bundles `Underline` inside `@tiptap/starter-kit` (no separate `@tiptap/extension-underline` needed).
   - `mammoth.convertToHtml` drops Word underlines unless given `styleMap: ['u => u']` (we also map `Heading 4`–`6` to `h3:fresh`).
   - Mammoth's Node entrypoint expects `{ buffer }` whereas its browser build expects `{ arrayBuffer }`; `parseDocxBufferToDoc()` guards on runtime environment.
6. **UI & Accessibility Standards:**
   - **Modals & Drawers:** MUI `<Dialog>` and `<Drawer>` (not native `<dialog>`, no `showModal()`, no `closedby`). Put `autoFocus` on **Cancel** in destructive confirmations; rely on MUI's built-in focus trap, backdrop close, and `Esc` handling.
   - **Toolbar:** Native `<button className="toolbar-btn">` inside `role="toolbar"`, `focusgroup="toolbar wrap"`, `aria-label="Text formatting"`, `role="group"` per section, `role="separator" aria-orientation="vertical"`, `aria-pressed` only on stateful toggles, `aria-disabled="true"` for disabled controls, roving-tabindex fallback when `!('focusGroup' in HTMLElement.prototype)`, `min-inline-size`/`min-block-size` ≥ 2rem (enlarged under `@media (pointer: coarse)`), visible `:focus-visible` outline, and an external `sr-only` `<p role="status">` live region for save/copy/import announcements.
   - **IME-safe Enter submit:** Inline rename, email-share, and snapshot note inputs listening to `Enter` check `event.isComposing || event.keyCode === 229` before submitting. Always keep an explicit submit button.
   - **HTML Sanitization:** Sanitize `.md` and `.docx` HTML with `DOMPurify` (`KEEP_CONTENT: false`, `ALLOW_ARIA_ATTR: false`, `ALLOW_DATA_ATTR: false`, `ALLOWED_ATTR: []`) using Tiptap `StarterKit` tags plus `UNWRAP_SAFE_TAGS` (`h4`–`h6`, `a`, `span`, `div`, `table`, `thead`, `tbody`, `tfoot`, `tr`, `th`, `td`) solely to remap `h4`–`h6` → `h3` and unwrap table/link/container text before converting to ProseMirror JSON via `@tiptap/core` `getSchema()` + `@tiptap/pm/model` `DOMParser`. Active tags (`<script>`, `<style>`, `<iframe>`, `<svg>`, `<object>`, etc.) are excluded and destroyed. Never persist or render raw HTML via `dangerouslySetInnerHTML`.

---

## 4. Database Schema, RLS, Grants & Triggers

Two versioned migrations:
- `supabase/migrations/0001_initial_schema.sql`
- `supabase/migrations/0002_versions_and_comments.sql`

### Tables
- **`public.profiles`** (`0001`)
  - `id uuid primary key references auth.users(id) on delete cascade`
  - `email text not null unique` (`email = lower(trim(email))` and length 3–320)
  - `full_name text not null` (trimmed, length 1–120, `!~ '[[:cntrl:]]'`)
  - `avatar_color text not null default '#1D4ED8'` (`^#[0-9A-Fa-f]{6}$`)
  - `created_at timestamptz not null default now()`
- **`public.documents`** (`0001`)
  - `id uuid primary key default gen_random_uuid()`
  - `owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade`
  - `title text not null default 'Untitled Document'` (`title = trim(title)`, length 1–200, `!~ '[[:cntrl:]]'`)
  - `content jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb` (`jsonb_typeof(content) = 'object'`, `content ->> 'type' = 'doc'`, optional `content` key must be `'array'`, `octet_length(content::text) <= 5242880`)
  - `version integer not null default 1 check (version >= 1)`
  - `source_type text not null default 'created' check (source_type in ('created', 'txt', 'md', 'docx'))`
  - `created_at timestamptz not null default now()`
  - `updated_at timestamptz not null default now()`
- **`public.document_shares`** (`0001`)
  - `id uuid primary key default gen_random_uuid()`
  - `document_id uuid not null references public.documents(id) on delete cascade`
  - `user_id uuid not null references public.profiles(id) on delete cascade`
  - `role text not null check (role in ('viewer', 'editor'))`
  - `created_at timestamptz not null default now()`
  - `unique (document_id, user_id)`
- **`public.document_versions`** (`0002`, immutable snapshots)
  - `id uuid primary key default gen_random_uuid()`
  - `document_id uuid not null references public.documents(id) on delete cascade`
  - `version integer not null check (version >= 1)`
  - `title text not null` (same trim / length 1–200 / `!~ '[[:cntrl:]]'` check)
  - `content jsonb not null` (same object / `'doc'` / array / ≤ 5 MB check)
  - `note text` (nullable, length 1–120, `!~ '[[:cntrl:]]'`)
  - `created_by uuid references public.profiles(id) on delete set null`
  - `created_at timestamptz not null default now()`
  - `unique (document_id, version)`
- **`public.document_comments`** (`0002`, doc-level threads)
  - `id uuid primary key default gen_random_uuid()`
  - `document_id uuid not null references public.documents(id) on delete cascade`
  - `author_id uuid not null default auth.uid() references public.profiles(id) on delete cascade`
  - `body text not null` (`body = trim(body)`, length 1–2000)
  - `resolved boolean not null default false`
  - `resolved_by uuid references public.profiles(id) on delete set null`
  - `resolved_at timestamptz`
  - `created_at timestamptz not null default now()`

### Indexes
- `0001`:
  - `documents_owner_updated_idx on public.documents (owner_id, updated_at desc)`
  - `documents_updated_at_idx on public.documents (updated_at desc)`
  - `document_shares_user_doc_idx on public.document_shares (user_id, document_id)` *(redundant `document_shares_doc_idx` and `profiles_email_lower_idx` were dropped; `document_id` FK is covered by `unique (document_id, user_id)`)*
- `0002`:
  - `document_versions_doc_ver_idx on public.document_versions (document_id, version desc)`
  - `document_versions_created_by_idx on public.document_versions (created_by)`
  - `document_comments_doc_created_idx on public.document_comments (document_id, created_at asc)`
  - `document_comments_author_idx on public.document_comments (author_id)`
  - `document_comments_resolved_by_idx on public.document_comments (resolved_by)`

### Private `SECURITY DEFINER` Helpers (non-exposed schema `private`)
- `private.is_document_owner(p_doc_id uuid) returns boolean`
- `private.is_shared_with_user(p_doc_id uuid) returns boolean` *(slim share-only check; policies short-circuit `owner_id = (select auth.uid())` where possible)*
- `private.is_document_editor(p_doc_id uuid) returns boolean` *(share-only check for `role = 'editor'`)*
- All three use `security definer`, `stable`, `set search_path = ''`, check `(select auth.uid())` internally (no caller-supplied `user_id`), and have `EXECUTE` revoked from `PUBLIC, anon, authenticated` and granted only to `authenticated`.

### RPCs (`public`)
- `public.create_document_snapshot(p_doc_id uuid, p_note text default null) returns uuid` (`0002`): `SECURITY INVOKER`, `set search_path = ''`. Reads the real persisted row from `public.documents` under caller RLS, verifies owner or editor access, trims/clamps `p_note` to 120 chars, and inserts idempotently (`on conflict (document_id, version) do nothing`, returning existing id if already snapshotted).

### Triggers
- `on_auth_user_created` (`AFTER INSERT ON auth.users`): `private.handle_new_user()` (`SECURITY DEFINER`, `set search_path = ''`) — inserts row into `public.profiles` (lowercase email, sanitized `full_name`, `INT_MIN`-safe `abs(hashtext(v_email)::bigint)` avatar palette hash).
- `trg_documents_before_insert` (`BEFORE INSERT ON public.documents`): `private.documents_before_insert()` (`SECURITY INVOKER`, `set search_path = ''`) — trims `title` and replaces `[[:cntrl:]]+` with spaces.
- `trg_documents_before_update` (`BEFORE UPDATE ON public.documents`): `private.documents_before_update()` (`SECURITY INVOKER`, `set search_path = ''`):
  - Rejects changes to `id`, `owner_id`, `created_at`, `source_type` (`42501`)
  - Enforces `NEW.version = OLD.version + 1` (`40001`)
  - Trims `title` / replaces `[[:cntrl:]]+` with spaces and sets `NEW.updated_at := now()`
- `trg_shares_prevent_owner_share` (`AFTER INSERT OR UPDATE OF document_id, user_id ON public.document_shares`): `private.shares_prevent_owner_share()` (`SECURITY DEFINER`, `set search_path = ''`) — runs **after** RLS `WITH CHECK` to prevent an error-code oracle leaking `(document_id, owner_id)` to unauthorized callers, and scopes to `(document_id, user_id)` so role-only updates skip the `documents` lookup.
- `trg_versions_before_insert` (`BEFORE INSERT ON public.document_versions`): `private.versions_before_insert()` (`SECURITY INVOKER`) — stamps `created_by := (select auth.uid())` and normalizes `note`.
- `trg_comments_before_insert` (`BEFORE INSERT ON public.document_comments`): `private.comments_before_insert()` (`SECURITY INVOKER`) — trims `body` and forces `resolved := false`, `resolved_by := null`, `resolved_at := null`.
- `trg_comments_before_update` (`BEFORE UPDATE ON public.document_comments`): `private.comments_before_update()` (`SECURITY INVOKER`) — rejects edits to any column except `resolved` and server-stamps `resolved_by` / `resolved_at`.

### Grants & RLS Matrix

| Table | `anon` | `authenticated` Grants | `SELECT` | `INSERT` | `UPDATE` | `DELETE` |
| --- | --- | --- | --- | --- | --- | --- |
| `profiles` | none | `SELECT`, `UPDATE (full_name)` | Any authenticated user (workspace directory for sharing) | Trigger only | Own row (`(select auth.uid()) = id`) | none |
| `documents` | none | `SELECT`, `INSERT (title, content, source_type)`, `UPDATE (title, content, version)`, `DELETE` | `owner_id = (select auth.uid())` OR `private.is_shared_with_user(id)` | `owner_id = (select auth.uid()) and version = 1` | `owner_id = (select auth.uid())` OR `private.is_document_editor(id)` | Owner only |
| `document_shares` | none | `SELECT`, `INSERT (document_id, user_id, role)`, `UPDATE (role)`, `DELETE` | `user_id = (select auth.uid())` OR `private.is_document_owner(document_id)` OR `private.is_shared_with_user(document_id)` | Doc owner only | Doc owner only | Doc owner only |
| `document_versions` | none | `SELECT`, `INSERT (document_id, version, title, content, note)` | Doc owner OR `private.is_shared_with_user(document_id)` | Doc owner OR `private.is_document_editor(document_id)` | none (immutable) | none (cascade on doc delete) |
| `document_comments` | none | `SELECT`, `INSERT (document_id, body)`, `UPDATE (resolved)`, `DELETE` | Doc owner OR `private.is_shared_with_user(document_id)` | `author_id = (select auth.uid())` AND (owner OR shared) | Author OR doc owner OR doc editor | Author OR doc owner |

> **Important PostgREST details:**
> - `owner_id` is intentionally omitted from `documents` `INSERT` grants so Postgres always fills `default auth.uid()` (note: `(select auth.uid())` initPlan wrapping is for RLS policies, not column `DEFAULT` expressions). Explicitly supplying `owner_id` or `version` on `INSERT` is rejected by column privilege.
> - Because `document_shares` grants `UPDATE (role)` only, PostgREST `.upsert()` fails with `42501`; `ShareDialog` branches explicitly on `23505` (duplicate insert → `UPDATE (role)`).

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
- Authenticated user menu in app header showing name, email, avatar, **Sign Out**, and quick demo-account switcher.
- Session persists across page refreshes via Supabase Auth client.
- If a signed-in user opens `/doc/:id` they don't own and aren't shared on, show a clean **"Document not found or you don't have access"** screen (never leak title or existence!).

### 5.2 Workspace Dashboard (`/`)
- Filter tabs: **All**, **Owned by me**, **Shared with me** + live title search input.
- Clear visual distinction: **Owned** vs **Shared · Editor** / **Shared · Viewer** chips, owner avatar & name, imported source pill (`TXT`, `MD`, `DOCX`), relative timestamp (`Intl.RelativeTimeFormat`).
- Primary actions: **New document** and **Import file** button + drag-and-drop overlay supporting `.txt`, `.md`, and `.docx` (≤ 2 MB).
- Row actions: Open, Rename, Share (owner only), Delete (owner only, MUI `<Dialog>` confirmation with `autoFocus` on **Cancel**).
- Uses in-memory session-scoped TTL cache (`src/lib/cache.ts`) with stale-while-revalidate and single-flight dedupe, cleared on sign-out / account switch.

### 5.3 Document Editor (`/doc/:id`)
- **Formatting (via Tiptap v3 `StarterKit`):** Paragraph, H1, H2, H3, Bold, Italic, Underline, Bulleted list, Ordered list, Blockquote, Code block, Horizontal rule, Undo/Redo, keyboard shortcuts (`Cmd/Ctrl+B`, `I`, `U`, `S`).
- **Inline Rename:** MUI `InputBase` for Owner & Editor; read-only heading for Viewer. IME-safe Enter commit, Escape revert, trim & validation.
- **Role Enforcement in UI (mirroring RLS):**
  - **Viewer:** Tiptap `editable: false` + `aria-readonly="true"`, calm read-only banner. No Save or Delete buttons.
  - **Editor:** Full editing, rename, autosave, Save, Version snapshots & restore, Comments & resolve, Export. Cannot Delete or alter Sharing permissions.
  - **Owner:** Full access including Share management & Delete.
- **Persistence & Optimistic Concurrency Save Engine (`src/lib/saveCoordinator.ts`):**
  - Pure, unit-testable state machine with states: `saved` | `dirty` | `saving` | `conflict` | `error` | `readonly`.
  - Debounced autosave (**1200 ms** after last edit or title change) + immediate flush on `Cmd/Ctrl+S` or **Save** button.
  - **Single-flight guarantee:** At most **one** `UPDATE` request in flight at a time. Edits arriving while saving are coalesced into a single follow-up save using the new `version`.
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
  - If `data === null` and no error: re-fetch `id, version` to distinguish stale version conflict (pause autosave, show conflict banner with *"Reload latest"* and *"Copy my draft"* / *"Download .md"*) from lost access / deletion.
  - Warns via `beforeunload` when leaving while `dirty`, `saving`, or `conflict`.
- **Collaboration & History:**
  - Live presence avatars via Supabase Realtime Presence (`src/hooks/useDocumentPresence.ts` + `PresenceAvatars.tsx`).
  - Version History drawer (`VersionHistoryDrawer.tsx`): immutable snapshots via `create_document_snapshot` RPC with optional note, plus restore-to-editor (creating a new incremented version rather than rewriting history).
  - Comments drawer (`CommentsDrawer.tsx`): doc-level comments with resolve/reopen (`resolved_by` server-stamped) and author/owner delete.

### 5.4 File Upload / Import Pipeline (`src/lib/importFile.ts`)
- Supported formats: **`.txt`**, **`.md`**, **`.docx`** (max **2 MB** / `2 * 1024 * 1024` bytes).
- Validates extension, non-empty size, and max size; handles corrupt `.docx` archives with `ImportValidationError`.
- Conversion:
  - `.txt` → strips `\u0000`, normalizes line endings, builds ProseMirror JSON paragraphs directly (no HTML parsing).
  - `.md` → `marked.parse(text, { gfm: true, breaks: true, async: false })` → `DOMPurify` → `normalizeSanitizedDom()` → `@tiptap/core` `getSchema()` + `@tiptap/pm/model` `DOMParser`.
  - `.docx` → lazy-loaded `mammoth.convertToHtml(input, { styleMap: ['u => u', "p[style-name='Heading 4'] => h3:fresh", ...] })` (passing `{ buffer }` in Node or `{ arrayBuffer }` in browsers) → `DOMPurify` → `normalizeSanitizedDom()` → `@tiptap/core` `getSchema()` + `@tiptap/pm/model` `DOMParser`.
- `UNWRAP_SAFE_TAGS` (`h4`–`h6`, `a`, `span`, `div`, `table`, `thead`, `tbody`, `tfoot`, `tr`, `th`, `td`) survive DOMPurify solely so `h4`–`h6` remap to `h3`, tables flatten to `" | "` text rows, and hyperlinks/containers unwrap without losing readable prose.

### 5.5 Sharing Dialog (`src/components/ShareDialog.tsx`)
- MUI `<Dialog>` listing the owner and all collaborators with role selector (`Viewer` / `Editor`) and **Remove** button (owner only).
- Add collaborator form: lowercase/trimmed email input + Role `Select` (`inputProps={{ 'aria-label': ... }}`) + **Share** button, plus quick-pick chips for known workspace users not yet added.
- Handles `23505` duplicate inserts via explicit `UPDATE (role)` (because column-level grants reject `.upsert()`).
- Non-owner viewing collaborators sees a read-only list with note: *"Only the owner can change sharing settings."*

### 5.6 Export & Print
- `src/lib/exportMarkdown.ts`: walks ProseMirror JSON → Markdown download with safe kebab-case filenames.
- Print / Save as PDF via `window.print()` and `@media print` rules in `src/index.css` (`.no-print`, `.print-paper`, `.print-title`).

---

## 6. UI & Visual Design Direction

- Design system is enforced by **`DESIGN_RULES.md`** and implemented in **`src/theme.ts`** (Material UI v9 light theme, `shape.borderRadius: 10`).
- Warm editorial palette: canvas `#F8F7F4`, paper `#FFFFFF`, divider `#E5E3DC`, primary ink `#18181B`, secondary ink `#57534E`, brand accent `#1D4ED8` (hover `#1E40AF`, soft `#EFF6FF`), semantic status hues (`#15803D`, `#B45309`, `#B91C1C`).
- Consistent `*Outlined` icons from `@mui/icons-material` (tree-shakable path imports), zero AI gimmicks/emojis/gradients.
- Responsive layout with horizontally scrollable editor toolbar on narrow viewports, `@media (prefers-reduced-motion: no-preference)`, `@media (pointer: coarse)`, and `@media print`.

---

## 7. Repository Structure

```text
Ajaia-Assignment-MohammedYaseen/
├── AGENTS.md                        # Spec, schema, security invariants & AI workflow log
├── DESIGN_RULES.md                  # Material UI v9 design system & icon/a11y rules
├── README.md                        # Setup, env vars, seeded users, supported files, deploy & keepalive
├── ARCHITECTURE.md                  # Priorities, schema/RLS design, tradeoffs, incomplete items, next 2–4 hrs
├── AI_WORKFLOW.md                   # Authentic AI-native workflow note
├── SUBMISSION.md                    # Exact inventory of Drive deliverables + live URL + credentials
├── WALKTHROUGH_SCRIPT.md            # Tight 3–5 min Loom/YouTube script
├── .env.example                     # VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, (script-only) SUPABASE_SECRET_KEY
├── .gitignore                       # .env*, node_modules, dist, etc.
├── .github/workflows/keepalive.yml  # Scheduled 3-day ping preventing Supabase free-tier pause
├── vercel.json                      # SPA fallback rewrite + basic security headers
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── screenshots/
│   ├── 01-login.png
│   ├── 02-dashboard.png
│   ├── 03-editor.png
│   ├── 04-share-dialog.png
│   ├── 05-comments-drawer.png
│   └── 06-version-history.png
├── supabase/
│   ├── migrations/
│   │   ├── 0001_initial_schema.sql      # Core tables, indexes, private helpers, triggers, grants, RLS
│   │   └── 0002_versions_and_comments.sql # document_versions, document_comments, create_document_snapshot RPC
│   └── seed.mjs                     # Idempotent demo user + sample docs seeder (uses SUPABASE_SECRET_KEY)
├── src/
│   ├── main.tsx
│   ├── App.tsx                      # MUI ThemeProvider + Auth gate + BrowserRouter (/login, /, /doc/:id)
│   ├── theme.ts                     # Material UI v9 editorial theme (palette, typography, component overrides)
│   ├── index.css                    # CSS tokens, .editor-toolbar/.toolbar-btn, .ProseMirror, .sr-only, @media print
│   ├── types/
│   │   └── database.ts              # Typed Row/Insert/Update types & ProseMirror doc type
│   ├── hooks/
│   │   └── useDocumentPresence.ts   # Supabase Realtime Presence hook per document
│   ├── lib/
│   │   ├── supabase.ts              # Typed Supabase client (env validation)
│   │   ├── cache.ts                 # Session-scoped TTL cache with SWR & single-flight dedupe
│   │   ├── extensions.ts            # Shared Tiptap StarterKit extension config (editor + importer)
│   │   ├── importFile.ts            # .txt / .md / .docx validation, DOMPurify + UNWRAP_SAFE_TAGS, getSchema() + DOMParser, Node/browser mammoth guard
│   │   ├── exportMarkdown.ts        # ProseMirror JSON → .md serializer & download helper
│   │   ├── saveCoordinator.ts       # Pure single-flight debounced (1200 ms) autosave + conflict state machine
│   │   └── format.ts                # Relative time, UUID validation & filename/title sanitization helpers
│   ├── contexts/
│   │   └── AuthContext.tsx          # Session, profile, signIn/signUp/signOut, demo user helper
│   ├── components/
│   │   ├── AppHeader.tsx
│   │   ├── Avatar.tsx               # Reusable initials avatar chip
│   │   ├── PresenceAvatars.tsx      # Active collaborator avatars in editor header
│   │   ├── EditorToolbar.tsx        # Accessible role="toolbar" with focusgroup + roving-tabindex fallback
│   │   ├── RichTextEditor.tsx       # Tiptap v3 wrapper (aria-readonly when viewing)
│   │   ├── ShareDialog.tsx          # MUI <Dialog> sharing manager (23505 → UPDATE role fallback)
│   │   ├── ConfirmDialog.tsx        # MUI <Dialog> destructive confirm (autoFocus on Cancel)
│   │   ├── CommentsDrawer.tsx       # MUI <Drawer> doc-level comments & resolve workflow
│   │   ├── VersionHistoryDrawer.tsx # MUI <Drawer> immutable snapshots & restore workflow
│   │   └── ImportDropzone.tsx       # Semantic file input + drag-and-drop overlay (lazy-imports parser)
│   └── pages/
│       ├── LoginPage.tsx
│       ├── DashboardPage.tsx
│       └── DocumentPage.tsx
└── tests/
    ├── cache.test.ts                # Unit: in-flight dedupe, TTL/SWR expiry, per-user isolation & sign-out clear
    ├── exportMarkdown.test.ts       # Unit: ProseMirror JSON → Markdown & safe kebab-case filenames
    ├── features.test.ts             # Unit: UUID validation, title sanitization, email validation
    ├── importFile.test.ts           # Unit: .txt/.md/real in-memory .docx ZIP parsing, underline preservation, H4→H3/unwrap, XSS stripping, size/type errors
    ├── saveCoordinator.test.ts      # Unit: 1200 ms debounce, single-flight coalescing, conflict detection, error retry, readonly safety
    └── rls.integration.test.ts      # Live Supabase RLS & concurrency suite (8 tests; requires URL + publishable key + SUPABASE_SECRET_KEY)
```

---

## 8. Test Plan (What Must Pass Before Submission)

### Automated Unit Tests (always run offline via `npm test`)
1. **`tests/cache.test.ts`:** Deduplicates concurrent in-flight loads, serves stale entries after TTL expiry (`isFresh: false`), isolates entries by `userId`, and clears all on sign-out.
2. **`tests/exportMarkdown.test.ts`:** Serializes Tiptap JSON nodes/marks to readable Markdown and generates safe kebab-case filenames.
3. **`tests/features.test.ts`:** Validates UUID inputs (rejecting malformed / injection attempts), trims/sanitizes/clamps titles, strips extensions, and validates emails.
4. **`tests/importFile.test.ts`:** Validates extensions, empty files, and 2 MB cap; parses `.txt` (stripping `\u0000`); parses `.md` (H4→H3, link/table text preservation, XSS stripping); strips attributes/`aria-*`/`data-*`/disallowed element contents; parses a **real in-memory `.docx` ZIP archive** via `mammoth` preserving Word underlines (`<u>`); throws `ImportValidationError` on corrupt `.docx` archives.
5. **`tests/saveCoordinator.test.ts`:** Debounces rapid edits (`1200 ms`), guarantees at most 1 in-flight request, coalesces edits with incremented versions, pauses autosave on conflict while preserving draft, recovers from transient errors, never saves in `readonly`, and stays `readonly` if downgraded mid-flight.

### Automated RLS Security Integration Tests (`tests/rls.integration.test.ts`, 8 tests)
Runs against the live Supabase project (`npm run test:rls`; skipped cleanly when `VITE_SUPABASE_URL`/`SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, or `SUPABASE_SECRET_KEY` is absent):
1. Blocks unauthenticated `anon` from reading `documents`, `document_shares`, `profiles`, `document_versions`, and `document_comments`.
2. Enforces RLS on `document_versions` and `document_comments` (owner/editor snapshot RPC vs viewer `42501`, viewer can comment but cannot resolve/delete owner comment, editor resolve server-stamps `resolved_by`, column grant blocks `body` edits).
3. Prevents stranger (Charlie) from reading, updating, deleting, or probing owner of private doc (`42501`, not `22023` oracle).
4. Allows viewer (Charlie) to read shared doc & collaborator list, while blocking edits, deletes, and share mutations.
5. Allows editor (Bob) matching-version updates, rejects stale/skipped/repeated versions (`40001`), blocks immutable metadata (`owner_id`, `source_type`), deletes, and share updates.
6. Rejects malformed `content`, spoofed `owner_id`, and explicit `version` on `INSERT`.
7. Blocks cross-user `profiles` updates and restricted columns (`email`).
8. Rejects self-share (`22023`), confirms duplicate insert `23505` and `.upsert()` rejection `42501`, verifies editor→viewer downgrade, access revocation, and cascade delete of shares.

### Manual Smoke Checklist (before recording video)
- Fresh incognito tab on live Vercel URL → login as Alice → create doc → format H1/H2/bold/italic/underline/bullets/numbers → refresh → verify formatting survives.
- Upload `.txt`, `.md`, and `.docx` (with underline) → verify editable + persisted; try `.pdf` and > 2 MB → verify friendly error.
- Share doc with Bob as Viewer → switch to Bob → verify read-only banner + cannot edit → switch to Alice → upgrade Bob to Editor → open two tabs (Alice & Bob) → save in tab 1 → save in tab 2 → verify conflict banner appears instead of silent overwrite.
- Test Version History snapshot + restore and Comments create + resolve across Alice & Bob.
- Check browser console (0 errors) & Supabase Security Advisor (0 DB/RLS issues).

---

## 9. Build Order *(Completed — Historical Snapshot)*

All implementation phases below are complete locally and verified against the live Supabase project (`collabdocs-ajaia`):
1. ~~Draft & approve `AGENTS.md`.~~
2. ~~Scaffold Vite + React 19 + TS + Tiptap v3, `vercel.json`, and `.env.example`.~~
3. ~~Write `0001_initial_schema.sql`, `seed.mjs`, and `.github/workflows/keepalive.yml`; apply & verify on Supabase.~~
4. ~~Build Auth & Workspace Dashboard (`AuthContext`, `LoginPage`, `DashboardPage`, `ConfirmDialog`).~~
5. ~~Build Editor & Save Coordinator (`extensions.ts`, `saveCoordinator.ts`, `EditorToolbar`, `RichTextEditor`, `DocumentPage`).~~
6. ~~Build Sharing Flow (`ShareDialog`).~~
7. ~~Build File Import Pipeline (`importFile.ts`, `ImportDropzone`, Mammoth `u => u`).~~
8. ~~Add Export `.md` + Print/PDF, `0002_versions_and_comments.sql` (version history + comments), Realtime Presence, and in-memory TTL cache.~~
9. ~~Migrate UI to Material UI v9 (`src/theme.ts`, `DESIGN_RULES.md`) and capture screenshots.~~
10. ~~Run Vitest unit tests + live Supabase RLS integration tests, `tsc --noEmit && vite build`, and push to GitHub.~~
11. ~~Finalize reviewer docs (`README.md`, `ARCHITECTURE.md`, `AI_WORKFLOW.md`, `SUBMISSION.md`, `WALKTHROUGH_SCRIPT.md`, `AGENTS.md`, `DESIGN_RULES.md`).~~

---

## 10. Manual Steps Checklist

- [x] **Create Supabase project** (`collabdocs-ajaia`, `zalqrcaxlevwfqvyhxxc`) and configure `.env.local` with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and script-only `SUPABASE_SECRET_KEY`.
- [x] **Verify PostgREST Exposed Schemas** excludes `private` (only `public` / default exposed).
- [x] **Apply `0001_initial_schema.sql` & `0002_versions_and_comments.sql`** and seed the 3 demo users + 4 sample docs.
- [x] **Create GitHub repo & push `main`** (`https://github.com/mohdyaseen-ind/collabdocs-ajaia`).
- [ ] **Connect GitHub repo → Vercel** and set `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY`.
- [ ] **Add GitHub repo secrets** `SUPABASE_URL` and `SUPABASE_SECRET_KEY` for `.github/workflows/keepalive.yml`.
- [ ] **Check Supabase Auth URL & Confirm-email settings** (add live Vercel URL to Site URL / Redirect URLs; confirm email confirmation matches demo signup expectations).
- [ ] **Record the 3–5 minute Loom/YouTube walkthrough video** (using `WALKTHROUGH_SCRIPT.md`) and save the link in `VIDEO_LINK.txt`.
- [ ] **Package the single Google Drive folder** matching `SUBMISSION.md` (exclude `node_modules` and `.env*`).

---

## 11. Submission Deliverables Mapping (Google Drive Folder)

- Source code (clean repo zip or GitHub link — exclude `node_modules` / `.env*`)
- `README.md` (local setup, seeded users, supported file types, deploy & keepalive)
- `ARCHITECTURE.md` (priorities, data model, RLS, concurrency, tradeoffs, working vs incomplete, next 2–4 hours)
- `AI_WORKFLOW.md` (tools used, speedups, changed/rejected AI output, verification steps)
- `SUBMISSION.md` (inventory of folder, live URL, demo credentials)
- `VIDEO_LINK.txt` (unlisted Loom/YouTube URL)
- `screenshots/` (`01-login.png`, `02-dashboard.png`, `03-editor.png`, `04-share-dialog.png`, `05-comments-drawer.png`, `06-version-history.png`)

---

## 12. AI Workflow Log

> *Rows 1–5 are historical entries from the initial Tailwind v4 / pre-`0002` build snapshot; later rows record subsequent shipped passes.*

| Phase | Tool | What AI Helped With | What We Changed / Rejected | How We Verified |
| --- | --- | --- | --- | --- |
| Planning *(historical)* | Antigravity | Researched 2026 Supabase key/RLS changes, Tiptap v3 `StarterKit` bundling, `modern-web-guidance` patterns, drafted `AGENTS.md` | Dropped a separate custom Express backend in favor of Supabase BaaS + RLS + private schema helpers; replaced legacy `anon`/`service_role` terminology with `sb_publishable_`/`sb_secret_`; fixed `DEFAULT (select auth.uid())` to `DEFAULT auth.uid()` | Official Supabase docs search, Tiptap v3 docs search, `modern-web-guidance` guides |
| Scaffolding & Build *(historical)* | Antigravity | Scaffolded Vite + React 19 + TS + Tailwind v4 + Tiptap v3 app, SQL migration, seed script, UI components, and Vitest suites | Switched `Database` row definitions from `interface` to `type` aliases (`@supabase/supabase-js` v2.121.0 `GenericTable`); dropped `@tiptap/html` in favor of `@tiptap/core` `getSchema` + `@tiptap/pm/model` `DOMParser`; lazy-loaded `mammoth`; removed redundant `@types/dompurify` stub; fixed `ImportValidationError` constructor options | `tsc --noEmit`, `vite build` (mammoth split to separate chunk), `vitest run` (12/12 unit tests at that snapshot) |
| Schema Audit *(historical)* | Antigravity + 2 `research` subagents | Parallel security/RLS audit and requirements review of `0001_initial_schema.sql` vs `seed.mjs` and frontend queries | Added 5 MB `content` size & array check; tightened untrimmed/control-char checks + `documents_before_insert` trigger; switched `trg_shares_prevent_owner_share` to `AFTER INSERT OR UPDATE OF (document_id, user_id)`; dropped `owner_id` from `INSERT` grant; fixed `abs(hashtext(...)::bigint)` INT_MIN overflow; slimmed RLS helpers; aligned `document_shares` `SELECT` policy; dropped 2 redundant indexes; added `documents_updated_at_idx`; removed `content` from dashboard query; fixed editor→viewer downgrade detection | Applied via Supabase MCP `apply_migration` |
| Live DB Verification & Docs *(historical)* | Antigravity + Supabase MCP | Provisioned `collabdocs-ajaia`, seeded 3 demo accounts & 4 docs, ran advisors, live RLS tests, and initial docs | Seeded `.demo` accounts via idempotent SQL/Admin API because public `signUp()` rejected `.demo` TLD and rate-limited; verified real `signInWithPassword` works for all 3 | Security Advisor: 0 DB/RLS lints; live RLS checks passed; `tsc --noEmit && vite build`; `vitest run` (13/13 unit at that snapshot) |
| Post-Build 3-Subagent Audit *(historical)* | Antigravity + 3 `research` subagents | Audited prompt requirements, code quality, secret hygiene, and doc accuracy | Fixed `ShareDialog` `.upsert()` vs `UPDATE (role)` grant bug (`42501`), removed `Authorization: Bearer` from `keepalive.yml`, fixed `TOKEN_REFRESHED` reset, added doc-switch race guard, fixed `EditorToolbar` roving-tabindex deps, preserved link/table text & H4–H6 on import, stripped `\u0000` in `.txt`, replaced mocked `mammoth` spy with real in-memory `.docx` ZIP test, fixed `SaveCoordinator` mid-flight readonly, hardened `.gitignore` | `tsc --noEmit && vite build`, `vitest run`, live `ShareDialog` `insert`/`update`/`23505`/`upsert->42501` verification |
| `0002` Stretch Features | Antigravity + Supabase MCP | Added `0002_versions_and_comments.sql` (`document_versions`, `document_comments`, `create_document_snapshot` RPC), `VersionHistoryDrawer.tsx`, `CommentsDrawer.tsx`, and Realtime Presence (`useDocumentPresence.ts`, `PresenceAvatars.tsx`) | Used `SECURITY INVOKER` snapshot RPC reading the real persisted row to prevent spoofing; scoped comment updates strictly to `resolved` with server-stamped `resolved_by`/`resolved_at`; expanded `rls.integration.test.ts` to 8 tests | Applied migration via Supabase MCP; verified `rls.integration.test.ts` (8 tests) covering versions, comments, and RPC authorization |
| Perf & Cache Pass | Antigravity | Added session-scoped `TtlCache` (`src/lib/cache.ts`) with SWR lookup, single-flight dedupe, per-user isolation, and sign-out clear; inlined `SUPPORTED_FILE_ACCEPT` in `ImportDropzone.tsx` so `marked`/`DOMPurify`/`mammoth` stay out of the dashboard bundle | Scoped cache strictly in memory per active user session (no `localStorage` persistence of document bodies); added `tests/cache.test.ts` and `tests/features.test.ts` | Unit tests for cache/format helpers and Vite bundle check |
| MUI v9 Migration | Antigravity | Replaced Tailwind CSS v4 and native `<dialog>` modals with Material UI v9 (`@mui/material@9.6.0`, `@mui/icons-material@9.6.0`, `@emotion/*`), authored `src/theme.ts` and `DESIGN_RULES.md`, captured 6 updated UI screenshots | Kept native `<button className="toolbar-btn">` in `EditorToolbar.tsx` for `focusgroup` roving-tabindex semantics, ProseMirror CSS in `src/index.css`, and MUI `InputBase` for inline title editing | Typecheck, build, and visual review across all 6 screenshots (`01-login.png`–`06-version-history.png`) |
| Doc-Drift, Icon & A11y Polish | Antigravity + parallel subagents | Pushed `main` to `https://github.com/mohdyaseen-ind/collabdocs-ajaia`, standardized `*Outlined` icons across drawers/dialogs/dashboard, removed leaking `<InputLabel className="sr-only">` from MUI `Select` borders (replaced with `inputProps={{ 'aria-label': ... }}`), expanded unit tests, and synced `AGENTS.md` & `DESIGN_RULES.md` | Verified all checked icons publish `*Outlined.js` in `@mui/icons-material@9.6.0` (corrected false claim in `DESIGN_RULES.md`); kept `inputProps` on MUI `<Select>` rather than `slotProps.input` | Supabase Advisors: `0` DB/RLS issues (only Pro-plan `auth_leaked_password_protection` Auth warning + 3 `INFO` `unused_index` notices on low-row demo DB); run `npm test` + `npm run build` after sibling edits land |

---

## 13. Decisions *(All Resolved)*

1. **Custom backend vs. Supabase-only:** **Resolved** — Supabase-only BaaS (Auth + Postgres + RLS + triggers + RPCs + Realtime Presence); no custom Express/Node server.
2. **Optional stretch:** **Resolved** — Included Export to `.md` + Print/PDF, Version History snapshots & restore (`0002`), doc-level Comments (`0002`), and Realtime Presence avatars.
3. **Leaving a shared document:** **Resolved** — Kept share removal owner-only for simplicity.
4. **Supabase project readiness:** **Resolved** — Provisioned `collabdocs-ajaia` (`zalqrcaxlevwfqvyhxxc`), applied `0001` & `0002`, and seeded demo accounts & documents.
5. **Visual style:** **Resolved** — Warm editorial light mode (`#FFFFFF` paper on `#F8F7F4` canvas, `#1D4ED8` accent) implemented in Material UI v9 (`src/theme.ts`).
