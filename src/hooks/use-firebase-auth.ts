'use client';

/**
 * Sessão da comunidade: conta Google (Gmail) via Firebase Auth quando
 * configurado; estado nulo e estável quando não está (modo API local).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isFirebaseConfigured } from '@/lib/firebase/client';
import {
  signInGoogle,
  signOutCommunity,
  watchFirebaseUser,
  type CommunityUser,
} from '@/lib/firebase/community';

interface UseFirebaseAuthResult {
  /** true quando existe configuração Firebase no ambiente. */
  enabled: boolean;
  user: CommunityUser | null;
  loading: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

export function useFirebaseAuth(): UseFirebaseAuthResult {
  const enabled = useMemo(() => isFirebaseConfigured(), []);
  const [user, setUser] = useState<CommunityUser | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const unsubscribe = watchFirebaseUser((next) => {
      setUser(next);
      setLoading(false);
    });
    return unsubscribe;
  }, [enabled]);

  const signIn = useCallback(async () => {
    setBusy(true);
    try {
      await signInGoogle();
      // O estado é atualizado pelo onAuthStateChanged.
    } finally {
      setBusy(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setBusy(true);
    try {
      await signOutCommunity();
    } finally {
      setBusy(false);
    }
  }, []);

  return { enabled, user, loading: loading || busy, signIn, signOut };
}
