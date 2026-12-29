# Architecture Note — CollabDocs

## 1. What We Prioritized (and Why)

The prompt rewards a **coherent, trustworthy product slice** over broad feature parity. I prioritized depth in five areas:

1. **Coherent rich-text authoring:** Tiptap v3 (ProseMirror) storing structured JSON (`jsonb`) rather than raw `contentEditable` HTML. Formatting survives refreshes identically and eliminates stored-XSS surfaces.
2. **Real authorization inside Postgres:** Rather than mocking permissions on the client, every access check (stranger blocked, viewer read-only, editor edit-only, owner full control) is enforced at the database layer via RLS, column-level `GRANT`s, triggers, and non-exposed `private` helpers.
3. **Concurrency safety without CRDT complexity:** Real-time multi-cursor co-editing was intentionally skipped. To keep two editors from silently overwriting each other, every document has an integer `version` enforced by a `BEFORE UPDATE` trigger and a single-flight debounced autosave state machine.
4. **Safe, zero-friction file import:** `.txt`, `.md`, and `.docx` (≤ 2 MB) parse directly into editable ProseMirror JSON in the browser, with `DOMPurify` allowlist sanitization before conversion and explicit Word underline preservation (`u => u`).
5. **Reviewer experience:** One-click sign-in buttons backed by real Supabase Auth users, pre-seeded documents covering every role state, quick-add collaborator chips, and a clean static deploy.

---

## 2. System Architecture: Light SPA + Supabase Backend

```text
Browser (Vite + React 19 + TypeScript + Material UI v9 + Tiptap v3)
   │  uses ONLY VITE_SUPABASE_PUBLISHABLE_KEY (sb_publishable_...)
   ▼
Supabase Auth ──► JWT carrying authenticated user id (auth.uid())
   │
   ▼
Supabase Data API (PostgREST, exposed schema: public only)
   │
   ├── Grants (least privilege: anon revoked; column-scoped INSERT/UPDATE)
   ├── Row Level Security (TO authenticated, initPlan-wrapped (select auth.uid()))
   ├── private.* SECURITY DEFINER helpers (non-exposed schema, search_path = '')
   ├── RPC (public.create_document_snapshot, SECURITY INVOKER)
   └── Triggers (0001: auto profile, title trim, immutable metadata, version + 1, owner self-share guard;
                 0002: versions_before_insert, comments_before_insert, comments_before_update)
   │
   ▼
PostgreSQL (profiles, documents, document_shares, document_versions, document_comments)
```

### Why no separate Express/Node server?
For an internal tool behind login with no SSR/SEO needs, a separate Express server would add duplicate hosting, CORS/cookie plumbing, and cold starts without improving security. With Supabase, **Auth + Postgres RLS + grants + triggers** form a stronger, smaller server-side boundary.

---

## 3. Data Model & Security Boundaries

| Table | Purpose | Key Constraints |
| --- | --- | --- |
| `public.profiles` | Workspace identity for display & email sharing | PK → `auth.users(id)` cascade; lowercase unique email; trimmed, control-char-free `full_name` |
| `public.documents` | Owned & shared rich-text docs | `content` JSONB validated (`type = 'doc'`, array `content`, `<= 5 MB` uncompressed); `title` trimmed & `<= 200` chars; `version >= 1`; `source_type` `CHECK` constraint (`created`, `txt`, `md`, `docx`) |
| `public.document_shares` | Many-to-many sharing permissions | `unique (document_id, user_id)`; `role in ('viewer', 'editor')`; cascades on doc/user delete |
| `public.document_versions` | Immutable version snapshots & restore history | `unique (document_id, version)`; `content` validated (`<= 5 MB`); snapshots created via `create_document_snapshot` `SECURITY INVOKER` RPC; `versions_before_insert` stamps `created_by` & sanitizes `note`; Owner/Editor insert, collaborators read |
| `public.document_comments` | Doc-level collaborative comments | `body` trimmed (`1..2000` chars); `comments_before_insert` clears resolution fields; all collaborators can post; author/editor/owner can update `resolved` (`comments_before_update` stamps `resolved_by`/`resolved_at`); author/owner can delete |

### Key Security Design Choices
- **Non-exposed `private` schema:** `documents` policies check `document_shares`, and `document_shares` policies check `documents`. Direct cross-table queries under RLS cause infinite recursion. Helpers (`private.is_document_owner`, `private.is_shared_with_user`, `private.is_document_editor`) live in `private` (omitted from PostgREST Exposed Schemas), pin `set search_path = ''`, and derive identity solely from `(select auth.uid())`. Confirmed live that `/rest/v1/rpc/is_document_owner` returns `404`.
- **Least-privilege column grants:** `anon` has zero grants. `authenticated` gets:
  - `documents`: `INSERT (title, content, source_type)` (cannot spoof `owner_id` or `version`); `UPDATE (title, content, version)` (cannot mutate `owner_id`, `id`, `created_at`, `source_type`, or `updated_at`).
  - `document_shares`: `INSERT (document_id, user_id, role)`; `UPDATE (role)` (cannot retarget `document_id` or `user_id`).
- **`AFTER` trigger for self-share prevention:** Running `trg_shares_prevent_owner_share` `AFTER INSERT OR UPDATE OF document_id, user_id` ensures RLS `WITH CHECK` runs *first* (returning `42501` to unauthorized callers instead of leaking ownership via `22023`), and skips checking on role-only updates.
- **`ShareDialog` explicit `INSERT` / `UPDATE (role)`:** PostgREST `.upsert()` expands into `DO UPDATE SET document_id, user_id, role`, which fails with `42501` under column-scoped `UPDATE (role)`. `ShareDialog` branches explicitly and falls back to `UPDATE (role)` on concurrent `23505` duplicate inserts.
- **2026 Supabase key format:** Client uses only `sb_publishable_...` (`src/lib/supabase.ts` explicitly refuses to boot if an `sb_secret_...` key is mistakenly placed in `VITE_SUPABASE_PUBLISHABLE_KEY`).
- **Pre-deploy index hygiene:** `document_shares(document_id)` and `lower(profiles.email)` were dropped because they duplicated the leading key of `unique (document_id, user_id)` and the lowercase unique constraint on `profiles.email`. Added `documents (updated_at desc)` for dashboard ordering.

---

## 4. Concurrency & Save Engine (`src/lib/saveCoordinator.ts`)

Without CRDT co-editing, two failure modes matter:
1. **User conflicting with themselves** (rapid typing fires overlapping autosaves).
   - Solved via a **single-flight loop**: at most one `UPDATE` is in flight at a time. Edits arriving during a save are coalesced into one follow-up save using the server-returned `version`.
2. **Two users silently overwriting each other.**
   - Solved via **optimistic locking**: client writes `version: expectedVersion + 1` with `.eq('version', expectedVersion)` and `BEFORE UPDATE` enforces `NEW.version = OLD.version + 1`. When zero rows return, the app re-fetches `documents` + the caller's `document_shares` row to distinguish:
     - **Stale-version conflict** (pauses autosave; offers Copy draft / Download `.md` / Reload latest)
     - **Access revoked or downgraded from Editor → Viewer** (switches UI to read-only / access-lost notice)

---

## 5. File Import & Sanitization Pipeline (`src/lib/importFile.ts`)

- Runs client-side (zero server memory limits, instant feedback), with `mammoth` dynamically imported into a separate chunk so the initial login/dashboard bundle stays small.
- Strict extension allowlist (`.txt`, `.md`, `.docx`), empty-file rejection, and 2 MB cap.
- **`.md` (`marked`) and `.docx` (`mammoth` with `styleMap: ['u => u']` + Heading 4–6 → `h3`)** pass through `DOMPurify` (stripping `<script>`, `<style>`, `<iframe>`, `<img>`, all attributes, `aria-*`, and `data-*`, with `KEEP_CONTENT: false`), then normalize `h4`–`h6` → `h3`, convert tables to `|`-separated paragraphs, and unwrap link text (with non-fatal formatting notes) before parsing into ProseMirror JSON via `@tiptap/core`'s `getSchema` + `@tiptap/pm/model`'s `DOMParser`.
- **`.txt`** strips `\u0000` null bytes (rejected by Postgres JSONB) and constructs ProseMirror paragraphs directly without HTML parsing.

---

## 6. Explicit Tradeoffs

| Decision | Benefit | Tradeoff / Production Upgrade |
| --- | --- | --- |
| Supabase BaaS (no Express server) | Single static deploy, zero CORS, strong Postgres security | All authorization lives in SQL; mitigated with automated live RLS tests |
| `profiles` `SELECT` `USING (true)` for `authenticated` | Smooth single-workspace email sharing & quick-pick chips | Open self-signup lets any signed-up user read emails; anonymous sign-ins stay disabled. Multi-tenant prod would restrict `profiles` to self + shared collaborators and use a rate-limited exact-email lookup RPC |
| Optimistic locking (no CRDT) | Simple, deterministic, zero WebSocket infra | Simultaneous editors must manually reload/merge on conflict |
| Browser-side `.docx` parsing | Fast, no upload bucket or backend runtime | Malicious/unusual zip payloads consume client memory; mitigated by 2 MB cap and 5 MB server JSONB check |
| Supabase Free Tier + GitHub Actions cron | Zero cost for reviewers | Free projects pause after 7 days idle; mitigated by `.github/workflows/keepalive.yml` |
| Collaborators see full share list | Matches Google Docs mental model & accurate share counts | Discloses fellow collaborators' names/emails on that doc |
| Public Realtime Presence channel (`doc-presence:<id>`) | Zero extra channel auth setup; instant viewer avatar stack | A user who knows a doc UUID could observe viewer names/emails/roles; harden to `config: { private: true }` with `realtime.messages` RLS policies in production |

---

## 7. Performance, Caching & When We'd Add Redis

### Implemented Now (Zero Extra Infra / Zero RLS Risk)
- **Route & drawer code-splitting (`App.tsx`, `vite.config.ts`):** Lazy-loaded pages and drawers (`ShareDialog`, `CommentsDrawer`, `VersionHistoryDrawer`), dynamic `import('../lib/importFile')` + code-split `mammoth`, and Rollup `manualChunks` (`vendor-react`, `vendor-mui`, `vendor-supabase`, `vendor-tiptap`, `vendor-sanitize`). Dropped the app entry chunk from `1.15 MB` to `13.4 kB` (`5.4 kB` gzip; CSS `4.1 kB`) with **zero** Vite chunk or circular-dependency warnings, plus a `vite:preloadError` reload-once guard in `main.tsx` for stale open tabs across redeploys.
- **User-scoped client cache (`src/lib/cache.ts`):**
  - `profilesDirectoryCache` (30s TTL + single-flight dedupe) shared across Dashboard, Share, Comments, and History drawers.
  - `dashboardListCache` (20s TTL, keyed by `userId`, stale-while-revalidate) renders `/` immediately on back-navigation and invalidates on mutations.
  - **Safety invariant:** All caches clear on `signOut` / account switch, and **document body `content` + `version` are never cached stale** when opening `/doc/:id` so optimistic locking stays airtight.
- **HTTP asset caching (`vercel.json`):** `public, max-age=31536000, immutable` on `/assets/*` and `no-cache` on `/index.html`.
- **Write-traffic & query bounds:** Autosave debounce tuned to `1200 ms` (`Ctrl/⌘+S` still flushes immediately); explicit `.limit(100)` bounds Dashboard documents and Version History queries. `document_shares` (`DashboardPage`) and `document_comments` (`CommentsDrawer`) are currently unbounded (acceptable at internal-team scale, and the first pagination target at larger scale). Supabase manages PgBouncer transaction pooling.

### Why Redis Is Intentionally Deferred (and When We'd Add It)
- Our SPA talks straight to Supabase PostgREST—inserting Redis would require a separate server/Edge proxy, extra credentials, and careful cache-key scoping to avoid **bypassing Postgres RLS** or serving stale `version` numbers.
- Postgres handles this scale in ~1–5 ms; the real bottleneck was JS bundle size and redundant client metadata fetches.
- **At 10k+ concurrent users, we'd add Redis (e.g. Upstash behind an API/Edge layer) for:** distributed rate limiting (signup/import/comment mutations), hot read-only metadata caching (keyed by `user_id` + role/permission epoch and invalidated on `document_shares` events), and background job queues. Ephemeral presence is already handled in memory by Supabase Realtime Presence.

---

## 8. What Is Working, Incomplete, and Next (2–4 Hours)

### Working End-to-End
- Real Supabase Auth (sign in, sign up, friendly rate-limit/error mapping, deduplicated profile fetch, one-click demo accounts, session persistence, account switcher).
- Document CRUD, title search, **All / Owned / Shared** tabs, **Recent** strip, **Sort**, inline IME-safe rename, MUI `<Dialog>` destructive confirmation (Cancel autofocused), unified `*Outlined` icons (including `SendOutlined`), post-delete confirmation banner, client-side UUID guard.
- Tiptap v3 rich-text editing (H1–H3, bold, italic, underline, lists, blockquote, code block, divider, undo/redo) with accessible `role="toolbar"`, `aria-readonly="true"` for viewers, and `Paragraph` active-state fix.
- Single-flight debounced autosave (`1200 ms`), manual `Ctrl/⌘+S`, optimistic-locking conflict banner, and Editor → Viewer live downgrade handling.
- **Live Presence indicators** (Supabase Realtime Presence avatar stack showing who else is viewing/editing; currently on public `doc-presence:<id>` channel—see hardening note below).
- **Version History & Restore** (`document_versions`, `create_document_snapshot` RPC, preview, safety backup `"Before restoring v<N>"`).
- **Document Comments** (`document_comments`, Open/Resolved/All tabs, Resolve/Reopen with server-stamped `resolved_by`, owner/author Delete).
- `.txt`, `.md`, `.docx` (≤ 2 MB) upload/drag-and-drop import with sanitization, Word underline & link/table text preservation.
- Role-based sharing (`Owner`, `Editor`, `Viewer`), role switching, immediate revocation, Markdown export, and Print / Save as PDF stylesheet.
- Verified with `tsc --noEmit && vite build` (`0` warnings), **43/43 Vitest unit tests** (including real `.docx` ZIP, `TtlCache` post-sign-out race, `SaveCoordinator` edge cases, Markdown export, and control-char title tests), **`8`-test `tests/rls.integration.test.ts` suite** (requires all 3 env vars: `VITE_SUPABASE_URL` or `SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`), **`0 DB/RLS` Security Advisor lints** (only the Pro-plan `auth_leaked_password_protection` warning and 3 `INFO` `unused_index` notices on `document_versions` / `document_comments` FK indexes while empty), **12+ direct live RLS/concurrency checks** across `0001` & `0002`, and **3 concurrent live Chrome QA sessions** (Alice, Bob, Charlie) including real stale-edit conflict banner, `Reload latest`, and snapshot restore. The live Supabase project currently retains the 3 demo users (4 seeded docs, with *Q1 Product Roadmap* updated from QA) plus the owner's own test session profile/docs left untouched.

### Intentionally Incomplete / Out of Scope
- Real-time CRDT multi-cursor text co-editing & inline text-anchored suggestions.
- Nested folders, attachments, embedded images, and Playwright CI E2E suite.
- `document_shares` self-removal ("Leave document") — share removal is owner-only.

### With Another 2–4 Hours, I Would Build
1. **Playwright E2E suite in CI** automating the 3-user conflict, import, comment, and snapshot-restore flows we verified manually in Chrome.
2. **Private Realtime Presence RLS** (`config: { private: true }` on `doc-presence:<id>` with `realtime.messages` RLS policies) so viewer metadata cannot be observed by knowing a doc UUID.
3. **Scoped `profiles` exact-email RPC** (`find_profile_by_email`) plus workspace/org table for multi-tenancy.
4. **`last_edited_by` server-stamped column** displayed on dashboard rows ("Edited by Bob · 2m ago"), plus pagination bounds on `document_shares` and `document_comments`.
5. **Redis-backed rate limiting & hot metadata cache** behind a thin Edge/API layer once traffic justifies it.
