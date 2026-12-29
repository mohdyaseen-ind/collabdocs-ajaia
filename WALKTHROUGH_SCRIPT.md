# Walkthrough Video Script (3–5 minutes)

Target pace: calm, direct, ~4 minutes. Record in one take on the live Vercel URL.

## 0:00–0:25 — Intro & Scope Framing
- Show `/login`.
- *"Hi team, I'm Mohammed Yaseen. This is CollabDocs, a lightweight internal document editor built for the Ajaia assignment."*
- *"I intentionally skipped real-time multi-cursor CRDT editing, comments, and folders to go deep on what matters most for a reliable v1: rich-text persistence, safe file import, real database-enforced sharing, and optimistic concurrency."*

## 0:25–1:40 — Core User Flow (Sign In → Create → Edit → Refresh → Export)
- Click **Alice Chen** demo button (real Supabase Auth, zero reviewer friction).
- Briefly point out **All / Owned by me / Shared with me** tabs, badges, search, and inline rename.
- Open **Q1 Product Roadmap** (or click **New document**), type a heading, bold/italic/underline text, and a bulleted list.
- Point out the status indicator moving **Unsaved changes → Saving… → Saved · Just now** (with `v2` shown beside it).
- **Refresh the page** to prove rich-text structure persists cleanly in Postgres `jsonb`.
- Briefly click **Export .md** (and mention **PDF** print view).

## 1:40–2:20 — File Import (`.txt`, `.md`, `.docx`, max 2 MB)
- Go back to `/` and drag-and-drop (or click **Import file**) a `.md` or `.docx` file containing a heading, bold, and underline.
- Mention: *"Client-side parsing via `marked` and code-split `mammoth` with `u => u` to preserve Word underlines, strictly sanitized with `DOMPurify` before converting to ProseMirror JSON."*
- Drop/select a `.pdf` quickly to show clean validation error messaging.

## 2:20–3:15 — Role-Based Sharing & Conflict Safety
- Open **Share** on **Q1 Product Roadmap** — show **Bob (Editor)** and **Charlie (Viewer)**, quick-add chips, role selector, and remove action.
- Switch account (top-right menu) to **Charlie Kim** → open **Q1 Product Roadmap**: show **View only** banner and disabled editor.
- Try opening Alice's **Private Scratchpad** URL directly (optional quick paste) → clean *"Document not found or you don't have access"* screen.
- *(Optional awesome moment)* Show two browser tabs (Alice + Bob as Editor) on **Q1 Product Roadmap**: save an edit in Bob's tab, then save a stale edit in Alice's tab → show the **conflict banner** with **Copy my draft / Download .md / Reload latest** instead of a silent overwrite.

## 3:15–3:55 — Key Implementation & Architecture Decisions
- *"Two decisions saved complexity without weakening security:"*
  1. *"No separate Express server—Vite + React 19 + Material UI v9 + Tiptap v3 talk directly to Supabase using the modern `sb_publishable_` key. Security lives inside Postgres: RLS on every table, column-level `INSERT`/`UPDATE` grants so editors can't mutate `owner_id`, non-exposed `private` schema helpers to avoid recursive RLS, and triggers enforcing `version = old.version + 1`."*
  2. *"Single-flight autosave state machine so rapid typing never conflicts with itself, plus a GitHub Actions keepalive cron so Supabase's 7-day free-tier pause doesn't kill the demo link."*

## 3:55–4:30 — AI Workflow & Verification + Next Steps
- *"I used Antigravity with Supabase MCP and two parallel read-only audit subagents to review the SQL schema before deploying. Real catches included adding a 5 MB uncompressed JSONB check, turning the self-share trigger into an `AFTER` trigger to close an owner-existence error oracle, dropping `@tiptap/html` when Vitest hit its `happy-dom` Node export, and dropping two redundant indexes."*
- *"Verified with `13/13` Vitest unit tests (including a real in-memory `.docx` ZIP test), `0` Supabase Security Advisor lints, and `10` direct live RLS/concurrency assertions (plus a `7`-test Vitest RLS suite)."*
- *"With 2–4 more hours I'd add a Playwright two-tab E2E test, version snapshots, and a scoped exact-email lookup RPC for multi-tenancy. Thanks!"*
