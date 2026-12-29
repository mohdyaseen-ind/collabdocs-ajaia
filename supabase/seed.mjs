import { existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

// Load local env files if present (Node 20.12+/22+/25 supports loadEnvFile)
for (const envFile of ['.env.seed', '.env.local', '.env']) {
  if (existsSync(envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  }
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !secretKey) {
  console.error(
    'Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SECRET_KEY.\n' +
      'Set them in your shell or .env.local (never prefix SUPABASE_SECRET_KEY with VITE_).',
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, secretKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DEMO_USERS = [
  {
    email: 'alice@ajaia.demo',
    password: 'DemoPass123!',
    fullName: 'Alice Chen',
    avatarColor: '#1D4ED8',
  },
  {
    email: 'bob@ajaia.demo',
    password: 'DemoPass123!',
    fullName: 'Bob Patel',
    avatarColor: '#0F766E',
  },
  {
    email: 'charlie@ajaia.demo',
    password: 'DemoPass123!',
    fullName: 'Charlie Kim',
    avatarColor: '#7C3AED',
  },
];

function paragraph(nodes) {
  return {
    type: 'paragraph',
    content: typeof nodes === 'string' ? [{ type: 'text', text: nodes }] : nodes,
  };
}

function heading(level, text) {
  return {
    type: 'heading',
    attrs: { level },
    content: [{ type: 'text', text }],
  };
}

function bulletList(items) {
  return {
    type: 'bulletList',
    content: items.map((item) => ({
      type: 'listItem',
      content: [paragraph(item)],
    })),
  };
}

function orderedList(items) {
  return {
    type: 'orderedList',
    content: items.map((item) => ({
      type: 'listItem',
      content: [paragraph(item)],
    })),
  };
}

const SEED_DOCS = [
  {
    ownerEmail: 'alice@ajaia.demo',
    title: 'Q1 Product Roadmap',
    sourceType: 'created',
    content: {
      type: 'doc',
      content: [
        heading(1, 'Q1 Product Roadmap'),
        paragraph([
          { type: 'text', text: 'Working draft for the ' },
          { type: 'text', marks: [{ type: 'bold' }], text: 'internal productivity suite' },
          { type: 'text', text: '. Last reviewed with design and engineering.' },
        ]),
        heading(2, 'Core Priorities'),
        bulletList([
          [
            { type: 'text', marks: [{ type: 'bold' }], text: 'Fast document authoring: ' },
            { type: 'text', text: 'Rich-text formatting, autosave, and optimistic concurrency.' },
          ],
          [
            { type: 'text', marks: [{ type: 'bold' }], text: 'Frictionless file import: ' },
            { type: 'text', text: 'Turn .txt, .md, and .docx files directly into editable docs.' },
          ],
          [
            { type: 'text', marks: [{ type: 'bold' }], text: 'Clear sharing boundaries: ' },
            { type: 'text', marks: [{ type: 'underline' }], text: 'Viewer and Editor roles' },
            { type: 'text', text: ' enforced by Postgres Row Level Security.' },
          ],
        ]),
        heading(2, 'Milestones'),
        orderedList([
          'Week 1: Ship core workspace, editor, and optimistic locking.',
          'Week 2: Enable role-based sharing and file import validation.',
          'Week 3: Collect internal dogfood feedback and evaluate export workflows.',
        ]),
        paragraph([
          { type: 'text', marks: [{ type: 'italic' }], text: 'Note: Real-time multi-cursor editing is intentionally deferred until core reliability is proven.' },
        ]),
      ],
    },
    shares: [
      { email: 'bob@ajaia.demo', role: 'editor' },
      { email: 'charlie@ajaia.demo', role: 'viewer' },
    ],
  },
  {
    ownerEmail: 'alice@ajaia.demo',
    title: 'Private Scratchpad',
    sourceType: 'created',
    content: {
      type: 'doc',
      content: [
        heading(1, 'Private Scratchpad'),
        paragraph('This document is intentionally unshared to verify strict access isolation.'),
        bulletList([
          'Follow up with hiring panel on Friday rubric.',
          'Draft talking points for next week product review.',
        ]),
      ],
    },
    shares: [],
  },
  {
    ownerEmail: 'bob@ajaia.demo',
    title: 'Onboarding Checklist',
    sourceType: 'md',
    content: {
      type: 'doc',
      content: [
        heading(1, 'New Engineer Onboarding Checklist'),
        paragraph('Welcome to the team! Complete these steps during your first week.'),
        heading(2, 'Day 1 Setup'),
        orderedList([
          'Request access to GitHub, Supabase, and deployment dashboards.',
          'Clone the workspace repo and run the local dev server.',
          'Read ARCHITECTURE.md for security boundaries and tradeoffs.',
        ]),
        heading(2, 'Key Norms'),
        bulletList([
          [
            { type: 'text', marks: [{ type: 'italic' }], text: 'Small PRs: ' },
            { type: 'text', text: 'Keep scope tight and explain what you intentionally left out.' },
          ],
          [
            { type: 'text', marks: [{ type: 'underline' }], text: 'Verify access rules: ' },
            { type: 'text', text: 'Every new table ships with RLS enabled and tested.' },
          ],
        ]),
      ],
    },
    shares: [{ email: 'alice@ajaia.demo', role: 'viewer' }],
  },
  {
    ownerEmail: 'charlie@ajaia.demo',
    title: 'API Design Notes',
    sourceType: 'txt',
    content: {
      type: 'doc',
      content: [
        heading(1, 'API Design Notes'),
        paragraph('Unshared technical notes owned by Charlie Kim.'),
        heading(2, 'Optimistic Locking Contract'),
        paragraph('Clients send version = expectedVersion + 1 with a WHERE version = expectedVersion guard. Zero affected rows means a stale write conflict or revoked access—never a silent overwrite.'),
      ],
    },
    shares: [],
  },
];

async function findUserByEmail(email) {
  let page = 1;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw error;
    const match = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (match) return match;
    if (data.users.length < 100) return null;
    page += 1;
  }
}

async function ensureUser(spec) {
  let user = await findUserByEmail(spec.email);
  if (!user) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: spec.email,
      password: spec.password,
      email_confirm: true,
      user_metadata: { full_name: spec.fullName },
    });
    if (error) throw error;
    user = data.user;
    console.log(`Created user: ${spec.email}`);
  } else {
    const { error } = await supabase.auth.admin.updateUserById(user.id, {
      password: spec.password,
      email_confirm: true,
      user_metadata: { full_name: spec.fullName },
    });
    if (error) throw error;
    console.log(`Updated user: ${spec.email}`);
  }

  // Ensure profile fields match expected demo metadata
  const { error: profileError } = await supabase.from('profiles').upsert(
    {
      id: user.id,
      email: spec.email.toLowerCase(),
      full_name: spec.fullName,
      avatar_color: spec.avatarColor,
    },
    { onConflict: 'id' },
  );
  if (profileError) throw profileError;

  return user;
}

async function main() {
  const userIdsByEmail = new Map();
  for (const spec of DEMO_USERS) {
    const user = await ensureUser(spec);
    userIdsByEmail.set(spec.email, user.id);
  }

  for (const docSpec of SEED_DOCS) {
    const ownerId = userIdsByEmail.get(docSpec.ownerEmail);
    const { data: existingRows, error: fetchError } = await supabase
      .from('documents')
      .select('id, title')
      .eq('owner_id', ownerId)
      .eq('title', docSpec.title)
      .limit(1);

    if (fetchError) throw fetchError;
    const existing = existingRows?.[0] ?? null;

    let docId;
    if (existing) {
      docId = existing.id;
      console.log(`Document already exists: "${docSpec.title}" (${docSpec.ownerEmail})`);
    } else {
      const { data: inserted, error: insertError } = await supabase
        .from('documents')
        .insert({
          owner_id: ownerId,
          title: docSpec.title,
          content: docSpec.content,
          source_type: docSpec.sourceType,
          version: 1,
        })
        .select('id')
        .single();
      if (insertError) throw insertError;
      docId = inserted.id;
      console.log(`Created document: "${docSpec.title}" (${docSpec.ownerEmail})`);
    }

    for (const share of docSpec.shares) {
      const targetId = userIdsByEmail.get(share.email);
      const { error: shareError } = await supabase.from('document_shares').upsert(
        {
          document_id: docId,
          user_id: targetId,
          role: share.role,
        },
        { onConflict: 'document_id,user_id' },
      );
      if (shareError) throw shareError;
      console.log(`  Shared "${docSpec.title}" -> ${share.email} (${share.role})`);
    }
  }

  console.log('Seed completed successfully.');
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
