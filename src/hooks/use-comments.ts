'use client';

/**
 * Hooks da comunidade em tempo real, com dois backends automáticos:
 *
 * 1. Firebase (Firestore + Auth Google) — ativado quando as variáveis
 *    NEXT_PUBLIC_FIREBASE_* estão definidas. Tempo real via onSnapshot,
 *    sessão por conta Google, validade de 2 dias por comentário.
 * 2. API interna (Prisma + socket.io) — alternativa de desenvolvimento e
 *    de recurso, usada quando o Firebase não está configurado.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { commentResponseSchema, type CommentResponse } from '@/lib/schemas/comment.schema';
import { ApiClientError, fetchInternal, postInternal } from '@/lib/services/api-client';
import { getDeviceId } from '@/lib/services/device';
import {
  isCommunityFirebaseEnabled,
  postFirebaseComment,
  subscribeFirebaseComments,
  type CommunityUser,
} from '@/lib/firebase/community';

const commentsEnvelopeSchema = z.object({
  data: z.array(commentResponseSchema),
  serverTime: z.string().optional(),
  notice: z.string().nullable().optional(),
});

export interface CommunityCommentsState {
  data: CommentResponse[] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  /** Backend ativo no momento. */
  source: 'firebase' | 'api';
}

/* ------------------------------------------------------------------ */
/* Backend 1 — API interna (desenvolvimento / recurso)                  */
/* ------------------------------------------------------------------ */

/** Lista via API interna com polling, usada apenas sem Firebase. */
function useApiComments(enabled: boolean): CommunityCommentsState {
  const query = useQuery<CommentResponse[], Error>({
    queryKey: ['comments'],
    queryFn: async ({ signal }) => {
      const res = await fetchInternal(
        `/api/comments?deviceId=${encodeURIComponent(getDeviceId())}`,
        commentsEnvelopeSchema,
        { signal, timeoutMs: 8000 },
      );
      return res.data;
    },
    enabled,
    staleTime: 15 * 1000,
    refetchInterval: enabled ? 45 * 1000 : false,
    retry: 1,
  });
  return {
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    source: 'api',
  };
}

/* ------------------------------------------------------------------ */
/* Backend 2 — Firebase (produção)                                      */
/* ------------------------------------------------------------------ */

function useFirebaseCommentsState(user: CommunityUser | null, enabled: boolean): CommunityCommentsState {
  const [rows, setRows] = useState<CommentResponse[] | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(enabled);
  const viewerUid = user?.uid ?? null;

  useEffect(() => {
    if (!enabled) return;
    // A subscrição depende do uid do espectador: renasce ao entrar/sair
    // para atualizar corretamente as etiquetas «tu».
    const unsubscribe = subscribeFirebaseComments(
      viewerUid,
      (next) => {
        setRows(next);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setLoading(false);
        setError(err);
      },
    );
    return unsubscribe;
  }, [enabled, viewerUid]);

  return useMemo(
    () => ({ data: rows, isLoading: loading, isError: error !== null, error, source: 'firebase' as const }),
    [rows, loading, error],
  );
}

/* ------------------------------------------------------------------ */
/* API pública dos hooks                                                */
/* ------------------------------------------------------------------ */

/** Histórico unificado de comentários (Firebase quando configurado). */
export function useCommunityComments(user: CommunityUser | null): CommunityCommentsState {
  const enabled = useMemo(() => isCommunityFirebaseEnabled(), []);
  const api = useApiComments(!enabled);
  const firebase = useFirebaseCommentsState(user, enabled);
  return enabled ? firebase : api;
}

/** Ligação socket.io ao serviço de comentários — apenas no modo API local. */
export function useCommentSocket(enabled: boolean): 'connecting' | 'live' | 'polling' {
  const [status, setStatus] = useState<'connecting' | 'live' | 'polling'>(enabled ? 'connecting' : 'polling');
  const qc = useQueryClient();
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!enabled) return;

    // Nunca usar portas no URL: o gateway encaminha com XTransformPort.
    const socket = io('/?XTransformPort=3010', {
      transports: ['websocket', 'polling'],
      forceNew: true,
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 1200,
      timeout: 8000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setStatus('live');
    });

    socket.on('disconnect', () => {
      setStatus('polling');
    });

    socket.on('connect_error', () => {
      setStatus('polling');
    });

    socket.on('comments:recent', (recent: unknown) => {
      const parsed = z.array(commentResponseSchema).safeParse(recent);
      if (!parsed.success) return;
      qc.setQueryData<CommentResponse[]>(['comments'], (old) => {
        const known = new Set((old ?? []).map((c) => c.id));
        const additions = parsed.data.filter((c) => !known.has(c.id) && !c.mine);
        if (additions.length === 0) return old ?? parsed.data;
        return [...additions, ...(old ?? [])].sort(
          (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
        );
      });
    });

    socket.on('comment:new', (comment: unknown) => {
      const parsed = commentResponseSchema.safeParse(comment);
      if (!parsed.success) return;
      qc.setQueryData<CommentResponse[]>(['comments'], (old) => {
        const known = new Set((old ?? []).map((c) => c.id));
        if (known.has(parsed.data.id)) return old;
        const mine = parsed.data.mine === true;
        const list = [{ ...parsed.data, mine }, ...(old ?? [])];
        return list;
      });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, qc]);

  return status;
}

export interface CreateCommentInput {
  nickname: string | null;
  message: string;
  lat: number | null;
  lon: number | null;
  placeName: string | null;
  weatherLabel: string | null;
  temperature: number | null;
}

const commentMutationResponseSchema = z.object({ data: commentResponseSchema });

/**
 * Publica um comentário no backend ativo. No Firebase o documento é
 * entregue pelo onSnapshot (por isso devolve null); na API local usa a
 * mutação otimista tradicional.
 */
export function useCreateComment(user: CommunityUser | null) {
  const qc = useQueryClient();
  const firebaseEnabled = useMemo(() => isCommunityFirebaseEnabled(), []);

  return useMutation<CommentResponse | null, Error, CreateCommentInput>({
    mutationFn: async (input) => {
      if (firebaseEnabled) {
        if (!user) throw new Error('Inicia sessão com a tua conta Google para comentar.');
        await postFirebaseComment(user, {
          message: input.message,
          lat: input.lat,
          lon: input.lon,
          placeName: input.placeName,
          weatherLabel: input.weatherLabel,
          temperature: input.temperature,
        });
        return null;
      }
      const res = await postInternal(
        '/api/comments',
        { ...input, deviceId: getDeviceId() },
        commentMutationResponseSchema,
        { timeoutMs: 8000 },
      );
      return res.data;
    },
    onSuccess: (created) => {
      if (!created) return;
      qc.setQueryData<CommentResponse[]>(['comments'], (old) => {
        const known = new Set((old ?? []).map((c) => c.id));
        if (known.has(created.id)) return old;
        return [{ ...created, mine: true }, ...(old ?? [])];
      });
      void qc.invalidateQueries({ queryKey: ['comments'], refetchType: 'none' });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.status === 429) {
        // Mensagem do servidor é apresentada pelo chamador via toast.
      }
    },
  });
}
