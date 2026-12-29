// @vitest-environment node
import { existsSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/types/database';

for (const envFile of ['.env.seed', '.env.local', '.env']) {
  if (existsSync(envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  }
}

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
const secretKey = process.env.SUPABASE_SECRET_KEY || '';

const canRun = Boolean(supabaseUrl && publishableKey && secretKey);

function makeAnonClient(): SupabaseClient<Database> {
  return createClient<Database>(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

describe.skipIf(!canRun)('Supabase RLS & concurrency integration', () => {
  let admin: SupabaseClient<Database>;
  let anon: SupabaseClient<Database>;
  let alice: SupabaseClient<Database>;
  let bob: SupabaseClient<Database>;
  let charlie: SupabaseClient<Database>;

  let aliceId = '';
  let bobId = '';
  let charlieId = '';
  let sharedDocId = '';
  let privateDocId = '';

  beforeAll(async () => {
    admin = createClient<Database>(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    anon = makeAnonClient();
    alice = makeAnonClient();
    bob = makeAnonClient();
    charlie = makeAnonClient();

    const [aRes, bRes, cRes] = await Promise.all([
      alice.auth.signInWithPassword({ email: 'alice@ajaia.demo', password: 'DemoPass123!' }),
      bob.auth.signInWithPassword({ email: 'bob@ajaia.demo', password: 'DemoPass123!' }),
      charlie.auth.signInWithPassword({ email: 'charlie@ajaia.demo', password: 'DemoPass123!' }),
    ]);

    if (aRes.error || bRes.error || cRes.error) {
      throw new Error('Demo users not seeded. Run `npm run seed` before `npm run test:rls`.');
    }

    aliceId = aRes.data.user.id;
    bobId = bRes.data.user.id;
    charlieId = cRes.data.user.id;

    // Create isolated temporary docs for this test run so seeded demo docs remain clean.
    const { data: shared, error: sharedErr } = await alice
      .from('documents')
      .insert({
        title: '__RLS_TEST_SHARED__',
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'v1' }] }] },
        source_type: 'created',
      })
      .select('id')
      .single();
    if (sharedErr) throw sharedErr;
    sharedDocId = shared.id;

    const { data: priv, error: privErr } = await alice
      .from('documents')
      .insert({
        title: '__RLS_TEST_PRIVATE__',
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'secret' }] }] },
        source_type: 'created',
      })
      .select('id')
      .single();
    if (privErr) throw privErr;
    privateDocId = priv.id;

    const { error: shareErr } = await alice.from('document_shares').insert([
      { document_id: sharedDocId, user_id: bobId, role: 'editor' },
      { document_id: sharedDocId, user_id: charlieId, role: 'viewer' },
    ]);
    if (shareErr) throw shareErr;
  });

  afterAll(async () => {
    if (!admin) return;
    const ids = [sharedDocId, privateDocId].filter(Boolean);
    if (ids.length > 0) {
      await admin.from('documents').delete().in('id', ids);
    }
  });

  it('blocks unauthenticated anon role from reading any app table', async () => {
    const [docs, shares, profs, versions, comments] = await Promise.all([
      anon.from('documents').select('id'),
      anon.from('document_shares').select('id'),
      anon.from('profiles').select('id'),
      anon.from('document_versions').select('id'),
      anon.from('document_comments').select('id'),
    ]);
    expect(docs.error).not.toBeNull();
    expect(shares.error).not.toBeNull();
    expect(profs.error).not.toBeNull();
    expect(versions.error).not.toBeNull();
    expect(comments.error).not.toBeNull();
  });

  it('enforces RLS on document_versions and document_comments', async () => {
    // Owner can snapshot via RPC; viewer cannot snapshot
    const snapOwner = await alice.rpc('create_document_snapshot', {
      p_doc_id: sharedDocId,
      p_note: 'Initial baseline',
    });
    expect(snapOwner.error).toBeNull();

    const snapViewer = await charlie.rpc('create_document_snapshot', {
      p_doc_id: sharedDocId,
      p_note: 'Should fail',
    });
    expect(snapViewer.error?.code).toBe('42501');

    // Viewer can read version list & post a comment, cannot delete owner's comment or resolve another's unless owner/editor/author
    const readVersions = await charlie
      .from('document_versions')
      .select('version, note')
      .eq('document_id', sharedDocId);
    expect(readVersions.data?.length).toBeGreaterThanOrEqual(1);

    const charlieComment = await charlie
      .from('document_comments')
      .insert({ document_id: sharedDocId, body: 'Looks good from viewer side!' })
      .select('id, resolved')
      .single();
    expect(charlieComment.error).toBeNull();
    expect(charlieComment.data?.resolved).toBe(false);

    const aliceComment = await alice
      .from('document_comments')
      .insert({ document_id: sharedDocId, body: 'Owner note' })
      .select('id')
      .single();
    expect(aliceComment.error).toBeNull();

    // Viewer cannot resolve or delete owner's comment
    const viewerResolve = await charlie
      .from('document_comments')
      .update({ resolved: true })
      .eq('id', aliceComment.data!.id)
      .select('id');
    expect(viewerResolve.data ?? []).toHaveLength(0);

    const viewerDelete = await charlie
      .from('document_comments')
      .delete()
      .eq('id', aliceComment.data!.id)
      .select('id');
    expect(viewerDelete.data ?? []).toHaveLength(0);

    // Editor (Bob) CAN resolve Alice's comment and trigger stamps resolved_by
    const editorResolve = await bob
      .from('document_comments')
      .update({ resolved: true })
      .eq('id', aliceComment.data!.id)
      .select('resolved, resolved_by')
      .single();
    expect(editorResolve.error).toBeNull();
    expect(editorResolve.data?.resolved).toBe(true);
    expect(editorResolve.data?.resolved_by).toBe(bobId);

    // Updating comment body is blocked by column grants
    const bodyTamper = await charlie
      .from('document_comments')
      .update({ body: 'Tampered' } as never)
      .eq('id', charlieComment.data!.id);
    expect(bodyTamper.error).not.toBeNull();
  });

  it('prevents stranger (Charlie) from reading, updating, deleting, or probing owner of private doc', async () => {
    const read = await charlie.from('documents').select('id, title').eq('id', privateDocId).maybeSingle();
    expect(read.data).toBeNull();

    const upd = await charlie
      .from('documents')
      .update({ title: 'Stolen', version: 2 })
      .eq('id', privateDocId)
      .eq('version', 1)
      .select('id')
      .maybeSingle();
    expect(upd.data).toBeNull();

    const del = await charlie.from('documents').delete().eq('id', privateDocId).select('id');
    expect(del.data ?? []).toHaveLength(0);

    // AFTER trigger ensures RLS WITH CHECK rejects first with 42501 (not 22023 owner oracle)
    const probe = await charlie.from('document_shares').insert({
      document_id: privateDocId,
      user_id: aliceId,
      role: 'viewer',
    });
    expect(probe.error?.code).toBe('42501');
  });

  it('allows viewer (Charlie) to read shared doc & collaborator list, but blocks edits, deletes, and share mutations', async () => {
    const read = await charlie.from('documents').select('id, title').eq('id', sharedDocId).maybeSingle();
    expect(read.data?.id).toBe(sharedDocId);

    const collabList = await charlie
      .from('document_shares')
      .select('user_id, role')
      .eq('document_id', sharedDocId);
    expect(collabList.data).toHaveLength(2);

    const upd = await charlie
      .from('documents')
      .update({ title: 'Viewer Hack', version: 2 })
      .eq('id', sharedDocId)
      .eq('version', 1)
      .select('id')
      .maybeSingle();
    expect(upd.data).toBeNull();

    const del = await charlie.from('documents').delete().eq('id', sharedDocId).select('id');
    expect(del.data ?? []).toHaveLength(0);

    const addShare = await charlie.from('document_shares').insert({
      document_id: sharedDocId,
      user_id: charlieId,
      role: 'editor',
    });
    expect(addShare.error?.code).toBe('42501');
  });

  it('allows editor (Bob) matching-version updates, rejects stale/invalid versions, and blocks immutable column & share edits', async () => {
    // Valid version 1 -> 2 update
    const okUpd = await bob
      .from('documents')
      .update({ title: '__RLS_TEST_SHARED_EDITED__', version: 2 })
      .eq('id', sharedDocId)
      .eq('version', 1)
      .select('id, version')
      .maybeSingle();
    expect(okUpd.error).toBeNull();
    expect(okUpd.data?.version).toBe(2);

    // Stale version 1 -> 2 affects 0 rows
    const staleUpd = await alice
      .from('documents')
      .update({ title: 'Stale Overwrite', version: 2 })
      .eq('id', sharedDocId)
      .eq('version', 1)
      .select('id')
      .maybeSingle();
    expect(staleUpd.data).toBeNull();

    // Skipping / repeating version rejected by BEFORE UPDATE trigger (40001)
    const jumpUpd = await bob
      .from('documents')
      .update({ title: 'Version Jump', version: 99 })
      .eq('id', sharedDocId)
      .eq('version', 2);
    expect(jumpUpd.error?.code).toBe('40001');

    const repeatUpd = await bob
      .from('documents')
      .update({ title: 'Repeat Version', version: 2 })
      .eq('id', sharedDocId)
      .eq('version', 2);
    expect(repeatUpd.error?.code).toBe('40001');

    // Immutable metadata rejected by column grants
    const ownerSwap = await bob
      .from('documents')
      .update({ owner_id: bobId, version: 3 } as never)
      .eq('id', sharedDocId)
      .eq('version', 2);
    expect(ownerSwap.error).not.toBeNull();

    const sourceSwap = await bob
      .from('documents')
      .update({ source_type: 'docx', version: 3 } as never)
      .eq('id', sharedDocId)
      .eq('version', 2);
    expect(sourceSwap.error).not.toBeNull();

    // Editor cannot delete or manage shares
    const del = await bob.from('documents').delete().eq('id', sharedDocId).select('id');
    expect(del.data ?? []).toHaveLength(0);

    const shareAttempt = await bob
      .from('document_shares')
      .update({ role: 'editor' })
      .eq('document_id', sharedDocId)
      .eq('user_id', charlieId)
      .select('id');
    expect(shareAttempt.data ?? []).toHaveLength(0);
  });

  it('rejects malformed content, spoofed owner_id, and explicit version on INSERT', async () => {
    const spoof = await charlie.from('documents').insert({
      owner_id: aliceId,
      title: 'Spoofed',
      source_type: 'created',
    } as never);
    expect(spoof.error).not.toBeNull();

    const badVersion = await charlie.from('documents').insert({
      title: 'Bad Version',
      version: 99,
      source_type: 'created',
    } as never);
    expect(badVersion.error).not.toBeNull();

    const badContent = await charlie.from('documents').insert({
      title: 'Bad Content',
      content: { type: 'doc', content: 'not-an-array' as never },
      source_type: 'created',
    });
    expect(badContent.error).not.toBeNull();
  });

  it('blocks cross-user profile updates and restricted profile columns', async () => {
    const crossUpdate = await charlie
      .from('profiles')
      .update({ full_name: 'Hacked Alice' })
      .eq('id', aliceId)
      .select('id');
    expect(crossUpdate.data ?? []).toHaveLength(0);

    const emailChange = await charlie
      .from('profiles')
      .update({ email: 'spoof@example.com' } as never)
      .eq('id', charlieId);
    expect(emailChange.error).not.toBeNull();
  });

  it('rejects self-share, enforces editor->viewer downgrade, revokes access, and cascades on delete', async () => {
    const selfShare = await alice.from('document_shares').insert({
      document_id: sharedDocId,
      user_id: aliceId,
      role: 'viewer',
    });
    expect(selfShare.error?.code).toBe('22023');

    // Duplicate share insert returns 23505 (ShareDialog falls back to UPDATE (role)).
    const dupShare = await alice.from('document_shares').insert({
      document_id: sharedDocId,
      user_id: bobId,
      role: 'editor',
    });
    expect(dupShare.error?.code).toBe('23505');

    // Confirm .upsert() is rejected by column-level UPDATE (role) grant (why ShareDialog branches explicitly).
    const upsertShare = await alice
      .from('document_shares')
      .upsert({ document_id: sharedDocId, user_id: bobId, role: 'editor' }, { onConflict: 'document_id,user_id' });
    expect(upsertShare.error?.code).toBe('42501');

    // Downgrade Bob from editor -> viewer
    const downgrade = await alice
      .from('document_shares')
      .update({ role: 'viewer' })
      .eq('document_id', sharedDocId)
      .eq('user_id', bobId);
    expect(downgrade.error).toBeNull();

    const bobEditAfterDowngrade = await bob
      .from('documents')
      .update({ title: 'Should Fail', version: 3 })
      .eq('id', sharedDocId)
      .eq('version', 2)
      .select('id')
      .maybeSingle();
    expect(bobEditAfterDowngrade.data).toBeNull();

    // Revoke Charlie
    const revoke = await alice
      .from('document_shares')
      .delete()
      .eq('document_id', sharedDocId)
      .eq('user_id', charlieId);
    expect(revoke.error).toBeNull();

    const afterRevoke = await charlie
      .from('documents')
      .select('id')
      .eq('id', sharedDocId)
      .maybeSingle();
    expect(afterRevoke.data).toBeNull();

    // Cascade delete check
    const { error: delErr } = await alice.from('documents').delete().eq('id', sharedDocId);
    expect(delErr).toBeNull();
    const { data: leftoverShares } = await admin
      .from('document_shares')
      .select('id')
      .eq('document_id', sharedDocId);
    expect(leftoverShares ?? []).toHaveLength(0);
    sharedDocId = '';
  });
});
