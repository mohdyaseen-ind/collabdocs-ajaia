import type { JSONContent } from '@tiptap/core';

export type ShareRole = 'viewer' | 'editor';
export type DocumentRole = 'owner' | ShareRole;
export type SourceType = 'created' | 'txt' | 'md' | 'docx';

export type ProseMirrorDoc = JSONContent;

export const EMPTY_DOC: ProseMirrorDoc = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

export type ProfileRow = {
  id: string;
  email: string;
  full_name: string;
  avatar_color: string;
  created_at: string;
};

export type DocumentRow = {
  id: string;
  owner_id: string;
  title: string;
  content: ProseMirrorDoc;
  version: number;
  source_type: SourceType;
  created_at: string;
  updated_at: string;
};

export type DocumentShareRow = {
  id: string;
  document_id: string;
  user_id: string;
  role: ShareRole;
  created_at: string;
};

export type DocumentVersionRow = {
  id: string;
  document_id: string;
  version: number;
  title: string;
  content: ProseMirrorDoc;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

export type DocumentCommentRow = {
  id: string;
  document_id: string;
  author_id: string;
  body: string;
  resolved: boolean;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
};

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          email: string;
          full_name: string;
          avatar_color?: string;
          created_at?: string;
        };
        Update: {
          full_name?: string;
        };
        Relationships: [];
      };
      documents: {
        Row: DocumentRow;
        Insert: {
          title?: string;
          content?: ProseMirrorDoc;
          source_type?: SourceType;
        };
        Update: {
          title?: string;
          content?: ProseMirrorDoc;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'documents_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      document_shares: {
        Row: DocumentShareRow;
        Insert: {
          id?: string;
          document_id: string;
          user_id: string;
          role: ShareRole;
          created_at?: string;
        };
        Update: {
          role?: ShareRole;
        };
        Relationships: [
          {
            foreignKeyName: 'document_shares_document_id_fkey';
            columns: ['document_id'];
            isOneToOne: false;
            referencedRelation: 'documents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'document_shares_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      document_versions: {
        Row: DocumentVersionRow;
        Insert: {
          document_id: string;
          version: number;
          title: string;
          content: ProseMirrorDoc;
          note?: string | null;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'document_versions_document_id_fkey';
            columns: ['document_id'];
            isOneToOne: false;
            referencedRelation: 'documents';
            referencedColumns: ['id'];
          },
        ];
      };
      document_comments: {
        Row: DocumentCommentRow;
        Insert: {
          document_id: string;
          body: string;
        };
        Update: {
          resolved?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'document_comments_document_id_fkey';
            columns: ['document_id'];
            isOneToOne: false;
            referencedRelation: 'documents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'document_comments_author_id_fkey';
            columns: ['author_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      create_document_snapshot: {
        Args: {
          p_doc_id: string;
          p_note?: string | null;
        };
        Returns: string;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export interface DemoAccount {
  name: string;
  email: string;
  password: string;
  avatarColor: string;
  summary: string;
}

// Public demo-only seeded accounts created by `npm run seed`.
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    name: 'Alice Chen',
    email: 'alice@ajaia.demo',
    password: 'DemoPass123!',
    avatarColor: '#1D4ED8',
    summary: 'Owns Roadmap (shared) & Private Scratchpad',
  },
  {
    name: 'Bob Patel',
    email: 'bob@ajaia.demo',
    password: 'DemoPass123!',
    avatarColor: '#0F766E',
    summary: 'Editor on Roadmap · Owns Onboarding Checklist',
  },
  {
    name: 'Charlie Kim',
    email: 'charlie@ajaia.demo',
    password: 'DemoPass123!',
    avatarColor: '#7C3AED',
    summary: 'Viewer on Roadmap · Owns API Design Notes',
  },
] as const;
