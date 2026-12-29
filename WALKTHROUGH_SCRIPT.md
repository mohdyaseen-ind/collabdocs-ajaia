# Walkthrough Video Script (~4 Minutes)

Target pace: calm, direct, ~140 words/minute (**~550 spoken words**). Record in one take on the live Vercel URL.

## Pre-Recording Checklist
- [ ] Open the live Vercel URL in an **incognito window** (signed out at `/login`), with DevTools closed.
- [ ] Have a second browser window/profile ready (optional, for the two-tab **Bob + Alice** conflict & Live Presence moment).
- [ ] Put a small sample `.md` or `.docx` (with heading, **bold**, and <u>underline</u>) and a `.pdf` on your Desktop for the import demo.
- [ ] Reset/check **Q1 Product Roadmap** so Bob is **Editor** and Charlie is **Viewer**.
- [ ] Mute desktop notifications; zoom browser to 100% (1440×900 or 1280×720 looks crisp).

---

## [0:00–0:30] Intro & Scope Framing
*[On screen: `/login` page showing email/password form and the 3 one-click demo buttons]*

Hi team, I'm Mohammed Yaseen, and this is **CollabDocs** — a lightweight internal collaborative document editor built for the Ajaia AI product-engineering assignment.

Rather than chasing Google Docs feature parity, I intentionally deprioritized real-time multi-cursor CRDT editing, inline text-anchored suggestions and `@mentions`, folders, tags, embedded images, enterprise SSO, and Redis caching. Instead, I went deep on one trustworthy end-to-end loop: rich-text persistence, safe file import, database-enforced sharing, optimistic concurrency, comments, and version history.

## [0:30–1:45] Core Flow: Auth, Dashboard, Editing & Autosave
*[On screen: Click **Alice Chen** demo button → land on `/` Dashboard]*

Reviewers can sign in with one click using real Supabase Auth accounts — Alice, Bob, and Charlie — pre-seeded to show every access role immediately.

On the dashboard, you have a **Recent** cards strip, **All / Owned by me / Shared with me** filter tabs, **Sort** by last updated or title, live search, and clear role and import-source chips. Inline rename is IME-safe, and delete uses an MUI confirmation dialog with Cancel autofocused.

*[On screen: Click **New document** → type a title, an H2 heading, bold/italic/underline text, and a bulleted list]*

Opening the editor gives you Tiptap v3 backed by ProseMirror JSON in Postgres `jsonb` — never raw HTML. As I type, watch the status indicator move from unsaved changes, to saving, to saved with an incremented version number. My single-flight autosave debounces writes at 1200 milliseconds and coalesces rapid edits so a user never conflicts with themselves.

*[On screen: Refresh the page; show formatting intact → click **Export .md**]*

When I refresh, every heading, mark, and list comes back identically. From the same toolbar, you can also export clean Markdown or print to PDF.

## [1:45–2:20] Safe File Import
*[On screen: Return to `/` → import sample `.md` or `.docx` file → briefly try importing a `.pdf`]*

For importing existing docs, I support `.txt`, `.md`, and `.docx` up to 2 megabytes. Parsing runs right in the browser using `marked` and code-split `mammoth` — with Word underline preservation enabled — and passes through a strict `DOMPurify` allowlist before converting to ProseMirror JSON. If someone drops an unsupported file like a `.pdf`, they get a clear validation error immediately.

## [2:20–3:10] Sharing, Role Enforcement, Presence, Comments & History
*[On screen: Open **Q1 Product Roadmap** → open **Share** dialog → point out Bob (Editor) & Charlie (Viewer)]*

On **Q1 Product Roadmap**, Bob is an Editor and Charlie is a Viewer, and Alice can change roles or revoke access right here.

*[On screen: Briefly show Live Presence avatar stack (if 2nd window open), open **Comments** drawer, then **Version History** drawer]*

Collaborators also get live presence avatars via Supabase Realtime Presence, a doc-level Comments drawer with server-stamped resolution, and Version History backed by an immutable snapshot RPC — restoring automatically saves a safety backup first.

*[On screen: Switch account to **Charlie Kim** → open **Q1 Product Roadmap** → optionally trigger stale-edit conflict banner between Alice and Bob]*

Switching to Charlie proves read-only enforcement: he gets a View-only banner and a disabled editor, and opening Alice's private doc URL shows a safe access-denied screen. When two editors — Alice and Bob — save against the same version, Postgres rejects the stale write and pauses autosave with Copy Draft, Download Markdown, and Reload Latest instead of silently overwriting.

## [3:10–4:00] Architecture, AI Workflow & Verification
*[On screen: Show dashboard or brief split with `0001_initial_schema.sql` / `ARCHITECTURE.md` if handy]*

Under the hood, I skipped a separate Express server. Vite, React 19, Material UI v9, and Tiptap v3 talk directly to Supabase using the modern `sb_publishable_` key. Security lives inside Postgres across two migrations and five tables — RLS on every table, column-level grants, non-exposed `private` schema helpers, and triggers enforcing `version = old.version + 1`. Code splitting and a user-scoped SWR cache keep the entry chunk at 12.8 kilobytes without adding Redis prematurely.

I used Antigravity with Supabase MCP and parallel audit subagents to speed up scaffolding and SQL reviews, while never trusting output blindly. Audits and visual checks caught real bugs — like `InputLabel` cutting through MUI Select borders, `.upsert()` failing column-level grants, a false icon-variant claim, and cross-doc drift. Everything is verified with 43 offline unit tests, an 8-test live RLS suite, zero DB/RLS Advisor issues, and three-user Chrome QA. Thanks for watching!
