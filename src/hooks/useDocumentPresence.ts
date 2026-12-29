import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { DocumentRole } from '../types/database';

export interface PresenceParticipant {
  userId: string;
  fullName: string;
  email: string;
  avatarColor: string;
  role: DocumentRole;
  onlineAt: string;
}

interface UseDocumentPresenceParams {
  documentId: string | undefined;
  user: {
    id: string;
    fullName: string;
    email: string;
    avatarColor: string;
    role: DocumentRole;
  } | null;
  enabled: boolean;
}

export function useDocumentPresence({
  documentId,
  user,
  enabled,
}: UseDocumentPresenceParams): PresenceParticipant[] {
  const [participants, setParticipants] = useState<PresenceParticipant[]>([]);

  const userId = user?.id;
  const fullName = user?.fullName;
  const email = user?.email;
  const avatarColor = user?.avatarColor;
  const role = user?.role;

  useEffect(() => {
    if (!supabase || !documentId || !userId || !fullName || !email || !avatarColor || !role || !enabled) {
      setParticipants([]);
      return;
    }

    let cancelled = false;
    const channel = supabase.channel(`doc-presence:${documentId}`, {
      config: { presence: { key: userId } },
    });

    const syncPresence = () => {
      if (cancelled) return;
      const state = channel.presenceState<PresenceParticipant>();
      const byUserId = new Map<string, PresenceParticipant>();

      for (const entries of Object.values(state)) {
        for (const entry of entries) {
          if (!entry || typeof entry.userId !== 'string' || entry.userId === userId) {
            continue;
          }
          const existing = byUserId.get(entry.userId);
          if (!existing || entry.onlineAt > existing.onlineAt) {
            byUserId.set(entry.userId, {
              userId: entry.userId,
              fullName: entry.fullName,
              email: entry.email,
              avatarColor: entry.avatarColor,
              role: entry.role,
              onlineAt: entry.onlineAt,
            });
          }
        }
      }

      const sorted = Array.from(byUserId.values()).sort((a, b) => {
        const nameCmp = a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
        return nameCmp !== 0 ? nameCmp : a.userId.localeCompare(b.userId);
      });

      setParticipants(sorted);
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .subscribe((status) => {
        if (cancelled) return;
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setParticipants([]);
          return;
        }
        if (status !== 'SUBSCRIBED') return;
        void channel
          .track({
            userId,
            fullName,
            email,
            avatarColor,
            role,
            onlineAt: new Date().toISOString(),
          })
          .catch(() => {
            // Presence is best-effort; ignore transient disconnect errors during teardown.
          });
      });

    return () => {
      cancelled = true;
      setParticipants([]);
      void supabase?.removeChannel(channel);
    };
  }, [avatarColor, documentId, email, enabled, fullName, role, userId]);

  if (!supabase || !documentId || !user || !enabled) {
    return [];
  }

  return participants;
}
