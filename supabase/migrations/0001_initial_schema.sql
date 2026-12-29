-- CollabDocs initial schema, least-privilege grants, triggers, and RLS policies.
-- Incorporates pre-deploy security & requirements review improvements:
--   * Non-exposed `private` schema SECURITY DEFINER helpers (no recursion, no RPC exposure)
--   * Column-level grants (no owner_id on INSERT, only title/content/version on UPDATE)
--   * AFTER INSERT/UPDATE OF (document_id, user_id) owner-share trigger (prevents RLS oracle)
--   * Server-side JSONB size (5 MB uncompressed) & shape check + untrimmed/control-char guards
--   * INT_MIN-safe avatar color hashing in handle_new_user()
--   * Minimal non-redundant indexes covering all FKs & dashboard sort

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique
    check (email = lower(trim(email)) and char_length(email) between 3 and 320),
  full_name text not null
    check (
      full_name = trim(full_name)
      and char_length(full_name) between 1 and 120
      and full_name !~ '[[:cntrl:]]'
    ),
  avatar_color text not null default '#1D4ED8'
    check (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null default 'Untitled Document'
    check (
      title = trim(title)
      and char_length(title) between 1 and 200
      and title !~ '[[:cntrl:]]'
    ),
  content jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb
    check (
      jsonb_typeof(content) = 'object'
      and content ->> 'type' = 'doc'
      and (not (content ? 'content') or jsonb_typeof(content -> 'content') = 'array')
      and octet_length(content::text) <= 5242880
    ),
  version integer not null default 1 check (version >= 1),
  source_type text not null default 'created' check (source_type in ('created', 'txt', 'md', 'docx')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.document_shares (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  created_at timestamptz not null default now(),
  unique (document_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 2. Indexes (FK columns & dashboard sort; omits duplicates of unique constraints)
-- ---------------------------------------------------------------------------

-- Covers FK public.documents(owner_id) and owner-scoped updated_at ordering.
create index documents_owner_updated_idx
  on public.documents (owner_id, updated_at desc);

-- Covers global Dashboard order by updated_at desc.
create index documents_updated_at_idx
  on public.documents (updated_at desc);

-- Covers FK public.document_shares(user_id) and recipient lookups.
-- (document_id FK is already covered by unique (document_id, user_id).)
create index document_shares_user_doc_idx
  on public.document_shares (user_id, document_id);

-- ---------------------------------------------------------------------------
-- 3. Private SECURITY DEFINER helpers (never exposed via PostgREST)
-- ---------------------------------------------------------------------------

create or replace function private.is_document_owner(p_doc_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.documents d
    where d.id = p_doc_id
      and d.owner_id = (select auth.uid())
  );
$$;

-- Slim share-only helpers avoid redundantly re-querying public.documents when
-- policies already short-circuit `owner_id = (select auth.uid())`.
create or replace function private.is_shared_with_user(p_doc_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.document_shares s
    where s.document_id = p_doc_id
      and s.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_document_editor(p_doc_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.document_shares s
    where s.document_id = p_doc_id
      and s.user_id = (select auth.uid())
      and s.role = 'editor'
  );
$$;

revoke all on function private.is_document_owner(uuid) from public, anon, authenticated;
revoke all on function private.is_shared_with_user(uuid) from public, anon, authenticated;
revoke all on function private.is_document_editor(uuid) from public, anon, authenticated;

grant usage on schema private to authenticated;
grant execute on function private.is_document_owner(uuid) to authenticated;
grant execute on function private.is_shared_with_user(uuid) to authenticated;
grant execute on function private.is_document_editor(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Triggers
-- ---------------------------------------------------------------------------

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_name text;
  v_palette text[] := array['#1D4ED8', '#0F766E', '#7C3AED', '#B45309', '#BE123C', '#0369A1'];
  v_color text;
begin
  v_email := lower(trim(coalesce(new.email, '')));
  v_name := nullif(
    trim(regexp_replace(coalesce(new.raw_user_meta_data ->> 'full_name', ''), '[[:cntrl:]]+', ' ', 'g')),
    ''
  );
  if v_name is null then
    v_name := nullif(
      trim(regexp_replace(split_part(v_email, '@', 1), '[[:cntrl:]]+', ' ', 'g')),
      ''
    );
  end if;
  v_name := trim(left(coalesce(v_name, 'Member'), 120));
  -- Cast hashtext() to bigint before abs() to avoid INT_MIN (-2147483648) overflow.
  v_color := v_palette[1 + (abs(hashtext(v_email)::bigint) % array_length(v_palette, 1))::integer];

  insert into public.profiles (id, email, full_name, avatar_color)
  values (new.id, v_email, coalesce(nullif(v_name, ''), 'Member'), v_color)
  on conflict (id) do update
    set email = excluded.email;

  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.documents_before_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.title := trim(regexp_replace(new.title, '[[:cntrl:]]+', ' ', 'g'));
  return new;
end;
$$;

revoke all on function private.documents_before_insert() from public, anon, authenticated;

create trigger trg_documents_before_insert
  before insert on public.documents
  for each row execute function private.documents_before_insert();

create or replace function private.documents_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'Document id cannot be changed' using errcode = '42501';
  end if;
  if new.owner_id is distinct from old.owner_id then
    raise exception 'Document owner cannot be changed' using errcode = '42501';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'Document created_at cannot be changed' using errcode = '42501';
  end if;
  if new.source_type is distinct from old.source_type then
    raise exception 'Document source_type cannot be changed' using errcode = '42501';
  end if;
  if new.version is distinct from (old.version + 1) then
    raise exception 'Version conflict: expected %, received %', old.version + 1, new.version
      using errcode = '40001';
  end if;

  new.title := trim(regexp_replace(new.title, '[[:cntrl:]]+', ' ', 'g'));
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.documents_before_update() from public, anon, authenticated;

create trigger trg_documents_before_update
  before update on public.documents
  for each row execute function private.documents_before_update();

-- Runs AFTER INSERT/UPDATE so RLS WITH CHECK executes first, preventing an
-- error-code oracle leaking (document_id, owner_id) pairs to unauthorized callers.
-- Scoped to (document_id, user_id) so role-only updates skip the documents lookup.
create or replace function private.shares_prevent_owner_share()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid;
begin
  select d.owner_id into v_owner_id
  from public.documents d
  where d.id = new.document_id;

  if v_owner_id = new.user_id then
    raise exception 'Cannot share a document with its owner' using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function private.shares_prevent_owner_share() from public, anon, authenticated;

create trigger trg_shares_prevent_owner_share
  after insert or update of document_id, user_id on public.document_shares
  for each row execute function private.shares_prevent_owner_share();

-- ---------------------------------------------------------------------------
-- 5. Least-privilege grants
-- ---------------------------------------------------------------------------

revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.documents from public, anon, authenticated;
revoke all on table public.document_shares from public, anon, authenticated;

grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;

-- owner_id omitted from INSERT grant so Postgres always fills default auth.uid().
-- (Seed script uses SUPABASE_SECRET_KEY / service_role which bypasses these grants.)
grant select, delete on table public.documents to authenticated;
grant insert (title, content, source_type) on table public.documents to authenticated;
grant update (title, content, version) on table public.documents to authenticated;

grant select, delete on table public.document_shares to authenticated;
grant insert (document_id, user_id, role) on table public.document_shares to authenticated;
grant update (role) on table public.document_shares to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Row Level Security policies (explicit TO authenticated, initPlan-safe)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.document_shares enable row level security;

-- profiles: intentional single-workspace directory for email sharing & quick-pick chips.
-- Keep anonymous sign-ins disabled in Supabase Auth. (Multi-tenant prod would swap this
-- for a scoped relation policy + exact-email lookup RPC.)
create policy profiles_select_authenticated
  on public.profiles
  for select
  to authenticated
  using (true);

create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- documents
create policy documents_select_accessible
  on public.documents
  for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    or private.is_shared_with_user(id)
  );

create policy documents_insert_own
  on public.documents
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and version = 1
  );

create policy documents_update_editor
  on public.documents
  for update
  to authenticated
  using (
    owner_id = (select auth.uid())
    or private.is_document_editor(id)
  )
  with check (
    owner_id = (select auth.uid())
    or private.is_document_editor(id)
  );

create policy documents_delete_owner
  on public.documents
  for delete
  to authenticated
  using (owner_id = (select auth.uid()));

-- document_shares: owner manages all; collaborators can view the read-only collaborator list.
create policy shares_select_accessible
  on public.document_shares
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_document_owner(document_id)
    or private.is_shared_with_user(document_id)
  );

create policy shares_insert_owner
  on public.document_shares
  for insert
  to authenticated
  with check (private.is_document_owner(document_id));

create policy shares_update_owner
  on public.document_shares
  for update
  to authenticated
  using (private.is_document_owner(document_id))
  with check (private.is_document_owner(document_id));

create policy shares_delete_owner
  on public.document_shares
  for delete
  to authenticated
  using (private.is_document_owner(document_id));
