-- CollabDocs migration 0002: Document version snapshots & collaborative comments.
-- Preserves least-privilege security model:
--   * RLS enabled on every table; anon completely revoked.
--   * Reuses non-exposed `private.*` SECURITY DEFINER helpers.
--   * Snapshots created via SECURITY INVOKER RPC reading the real persisted doc row.
--   * Comments use column-scoped INSERT/UPDATE and server-stamped resolution trigger.

-- ---------------------------------------------------------------------------
-- 1. document_versions (immutable snapshots)
-- ---------------------------------------------------------------------------

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  version integer not null check (version >= 1),
  title text not null
    check (
      title = trim(title)
      and char_length(title) between 1 and 200
      and title !~ '[[:cntrl:]]'
    ),
  content jsonb not null
    check (
      jsonb_typeof(content) = 'object'
      and content ->> 'type' = 'doc'
      and (not (content ? 'content') or jsonb_typeof(content -> 'content') = 'array')
      and octet_length(content::text) <= 5242880
    ),
  note text
    check (note is null or (char_length(note) between 1 and 120 and note !~ '[[:cntrl:]]')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

create index document_versions_doc_ver_idx
  on public.document_versions (document_id, version desc);

create index document_versions_created_by_idx
  on public.document_versions (created_by);

revoke all on table public.document_versions from public, anon, authenticated;
grant select on table public.document_versions to authenticated;
grant insert (document_id, version, title, content, note) on table public.document_versions to authenticated;

alter table public.document_versions enable row level security;

create policy versions_select_accessible
  on public.document_versions
  for select
  to authenticated
  using (
    private.is_document_owner(document_id)
    or private.is_shared_with_user(document_id)
  );

create policy versions_insert_editor
  on public.document_versions
  for insert
  to authenticated
  with check (
    (private.is_document_owner(document_id) or private.is_document_editor(document_id))
  );

create or replace function private.versions_before_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.created_by := (select auth.uid());
  if new.note is not null then
    new.note := nullif(trim(regexp_replace(new.note, '[[:cntrl:]]+', ' ', 'g')), '');
  end if;
  return new;
end;
$$;

revoke all on function private.versions_before_insert() from public, anon, authenticated;

create trigger trg_versions_before_insert
  before insert on public.document_versions
  for each row execute function private.versions_before_insert();

-- Safe SECURITY INVOKER RPC: reads the real persisted document row under caller RLS
-- so snapshots cannot spoof mismatched title/content/version.
create or replace function public.create_document_snapshot(p_doc_id uuid, p_note text default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_doc record;
  v_id uuid;
  v_note text;
begin
  select id, version, title, content into v_doc
  from public.documents
  where id = p_doc_id;

  if v_doc.id is null then
    raise exception 'Document not found or access denied' using errcode = '42501';
  end if;

  if not (private.is_document_owner(p_doc_id) or private.is_document_editor(p_doc_id)) then
    raise exception 'Only owners and editors can save version snapshots' using errcode = '42501';
  end if;

  v_note := nullif(trim(regexp_replace(coalesce(p_note, ''), '[[:cntrl:]]+', ' ', 'g')), '');
  if v_note is not null then
    v_note := left(v_note, 120);
  end if;

  insert into public.document_versions (document_id, version, title, content, note)
  values (v_doc.id, v_doc.version, v_doc.title, v_doc.content, v_note)
  on conflict (document_id, version) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id
    from public.document_versions
    where document_id = v_doc.id and version = v_doc.version;
  end if;

  return v_id;
end;
$$;

revoke all on function public.create_document_snapshot(uuid, text) from public, anon, authenticated;
grant execute on function public.create_document_snapshot(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. document_comments (collaborative doc-level threads)
-- ---------------------------------------------------------------------------

create table public.document_comments (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null
    check (
      body = trim(body)
      and char_length(body) between 1 and 2000
    ),
  resolved boolean not null default false,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index document_comments_doc_created_idx
  on public.document_comments (document_id, created_at asc);

create index document_comments_author_idx
  on public.document_comments (author_id);

create index document_comments_resolved_by_idx
  on public.document_comments (resolved_by);

create or replace function private.comments_before_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.body := trim(new.body);
  new.resolved := false;
  new.resolved_by := null;
  new.resolved_at := null;
  return new;
end;
$$;

revoke all on function private.comments_before_insert() from public, anon, authenticated;

create trigger trg_comments_before_insert
  before insert on public.document_comments
  for each row execute function private.comments_before_insert();

create or replace function private.comments_before_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.document_id is distinct from old.document_id
     or new.author_id is distinct from old.author_id
     or new.body is distinct from old.body
     or new.created_at is distinct from old.created_at then
    raise exception 'Only comment resolved status can be changed' using errcode = '42501';
  end if;

  if new.resolved is true and old.resolved is false then
    new.resolved_by := (select auth.uid());
    new.resolved_at := now();
  elsif new.resolved is false and old.resolved is true then
    new.resolved_by := null;
    new.resolved_at := null;
  end if;

  return new;
end;
$$;

revoke all on function private.comments_before_update() from public, anon, authenticated;

create trigger trg_comments_before_update
  before update on public.document_comments
  for each row execute function private.comments_before_update();

revoke all on table public.document_comments from public, anon, authenticated;
grant select, delete on table public.document_comments to authenticated;
grant insert (document_id, body) on table public.document_comments to authenticated;
grant update (resolved) on table public.document_comments to authenticated;

alter table public.document_comments enable row level security;

create policy comments_select_accessible
  on public.document_comments
  for select
  to authenticated
  using (
    private.is_document_owner(document_id)
    or private.is_shared_with_user(document_id)
  );

create policy comments_insert_accessible
  on public.document_comments
  for insert
  to authenticated
  with check (
    author_id = (select auth.uid())
    and (
      private.is_document_owner(document_id)
      or private.is_shared_with_user(document_id)
    )
  );

create policy comments_update_resolver
  on public.document_comments
  for update
  to authenticated
  using (
    author_id = (select auth.uid())
    or private.is_document_owner(document_id)
    or private.is_document_editor(document_id)
  )
  with check (
    author_id = (select auth.uid())
    or private.is_document_owner(document_id)
    or private.is_document_editor(document_id)
  );

create policy comments_delete_author_or_owner
  on public.document_comments
  for delete
  to authenticated
  using (
    author_id = (select auth.uid())
    or private.is_document_owner(document_id)
  );
