/**
 * Comunidade via Firebase — comentários públicos com início de sessão Google.
 *
 * Armazenamento: coleção «comments» no Firestore.
 * Validade: cada comentário guarda «expiresAt» = criação + 2 dias (48 h);
 * as leituras filtram documentos expirados e uma rotina de limpeza remove-os.
 *
 * Sem Firebase configurado, a aplicação continua a usar a API interna
 * (Prisma) — ver hooks/use-comments.ts.
 */
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  getRedirectResult,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  addDoc,
  collection,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getFirebase, isFirebaseConfigured } from './client';
import type { CommentResponse } from '@/lib/schemas/comment.schema';

/** Retenção: 2 dias (48 horas) — pedido do produto. */
export const RETENTION_MS = 2 * 24 * 60 * 60 * 1000;
/** Máximo de comentários carregados por consulta. */
const LIST_LIMIT = 120;
/** Limpeza de expirados no máximo uma vez por 5 minutos por sessão. */
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
/** Colecção única de comentários públicos. */
const COMMENTS_COLLECTION = 'comments';

/** Utilizador autenticado tal como a aplicação o usa. */
export interface CommunityUser {
  uid: string;
  displayName: string;
  photoUrl: string | null;
  email: string | null;
}

function toCommunityUser(user: User): CommunityUser {
  return {
    uid: user.uid,
    displayName: (user.displayName ?? user.email?.split('@')[0] ?? 'Membro').slice(0, 24),
    photoUrl: user.photoURL ?? null,
    email: user.email ?? null,
  };
}

/** Observa o estado de sessão (null quando não autenticado). */
export function watchFirebaseUser(onChange: (user: CommunityUser | null) => void): () => void {
  const fb = getFirebase();
  if (!fb) {
    onChange(null);
    return () => undefined;
  }
  // Recupera sessões iniciadas por redirecionamento (iOS/PWA).
  void getRedirectResult(fb.auth).catch(() => undefined);
  return onAuthStateChanged(fb.auth, (user) => onChange(user ? toCommunityUser(user) : null));
}

/** Inicia sessão com a conta Google (Gmail). popup → redirecionamento se bloqueado. */
export async function signInGoogle(): Promise<CommunityUser | null> {
  const fb = getFirebase();
  if (!fb) throw new Error('Firebase não configurado.');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(fb.auth, provider);
    return toCommunityUser(cred.user);
  } catch (err) {
    const code = (err as { code?: string }).code ?? '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/popup-closed-by-user'
    ) {
      // Pop-up indisponível (PWA iOS, bloqueadores): repete por redirecionamento.
      await signInWithRedirect(fb.auth, provider);
      return null;
    }
    if (code === 'auth/cancelled-popup-request') return null;
    throw err;
  }
}

/** Termina a sessão atual. */
export async function signOutCommunity(): Promise<void> {
  const fb = getFirebase();
  if (!fb) return;
  await fbSignOut(fb.auth);
}

interface CommentDoc {
  uid: string;
  nickname: string;
  photoUrl: string | null;
  message: string;
  lat: number | null;
  lon: number | null;
  placeName: string | null;
  weatherLabel: string | null;
  temperature: number | null;
  createdAt: Timestamp;
  expiresAt: Timestamp;
}

function docToResponse(id: string, data: CommentDoc, viewerUid: string | null): CommentResponse {
  return {
    id,
    nickname: data.nickname,
    message: data.message,
    lat: data.lat,
    lon: data.lon,
    placeName: data.placeName,
    weatherLabel: data.weatherLabel,
    temperature: data.temperature,
    createdAt: data.createdAt.toDate().toISOString(),
    mine: viewerUid !== null && data.uid === viewerUid,
    uid: data.uid,
    photoUrl: data.photoUrl,
  };
}

/**
 * Subscrição em tempo real dos comentários válidos (não expirados), mais
 * recentes primeiro. Os expirados nunca são devolvidos, mesmo antes da
 * limpeza física — a validade dos 2 dias é garantida na leitura.
 */
export function subscribeFirebaseComments(
  viewerUid: string | null,
  onData: (comments: CommentResponse[]) => void,
  onError: (err: Error) => void,
): () => void {
  const fb = getFirebase();
  if (!fb) return () => undefined;

  const validFrom = query(
    collection(fb.db, COMMENTS_COLLECTION),
    where('expiresAt', '>', Timestamp.now()),
  );

  return onSnapshot(
    validFrom,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, data: d.data() as CommentDoc }))
        .filter((r) => r.data.createdAt instanceof Timestamp)
        // Validade garantida também no cliente: o limite da consulta é
        // fixado quando a subscrição nasce, por isso documentos cuja
        // validade termina entretanto são removidos aqui.
        .filter((r) => r.data.expiresAt.toMillis() > Date.now())
        .sort((a, b) => b.data.createdAt.toMillis() - a.data.createdAt.toMillis())
        .slice(0, LIST_LIMIT)
        .map((r) => docToResponse(r.id, r.data, viewerUid));
      onData(rows);
      void cleanupExpiredFirebaseComments();
    },
    (err) => onError(new Error(err.message)),
  );
}

export interface PostCommentPayload {
  message: string;
  lat: number | null;
  lon: number | null;
  placeName: string | null;
  weatherLabel: string | null;
  temperature: number | null;
}

const THROTTLE_KEY = 'stormwatch-fb-last-comment';
const THROTTLE_MS = 30 * 1000;

/** Publica um comentário assinado com a conta Google; expira em 2 dias. */
export async function postFirebaseComment(
  user: CommunityUser,
  payload: PostCommentPayload,
): Promise<void> {
  const fb = getFirebase();
  if (!fb) throw new Error('Firebase não configurado.');

  // Limitação de taxa local (30 s), paralela às regras de segurança do Firestore.
  try {
    const last = Number(localStorage.getItem(THROTTLE_KEY) ?? '0');
    const since = Date.now() - last;
    if (since < THROTTLE_MS) {
      throw new Error('Aguarda uns segundos antes do próximo comentário.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('Aguarda')) throw err;
    // localStorage indisponível: segue sem limite local.
  }

  const now = Timestamp.fromDate(new Date());
  await addDoc(collection(fb.db, COMMENTS_COLLECTION), {
    uid: user.uid,
    nickname: user.displayName || 'Membro',
    photoUrl: user.photoUrl,
    message: payload.message.slice(0, 280),
    lat: payload.lat,
    lon: payload.lon,
    placeName: payload.placeName,
    weatherLabel: payload.weatherLabel,
    temperature: payload.temperature,
    createdAt: now,
    expiresAt: Timestamp.fromMillis(now.toMillis() + RETENTION_MS),
  } satisfies CommentDoc);

  try {
    localStorage.setItem(THROTTLE_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

let lastCleanup = 0;
let cleanupRunning = false;

/**
 * Remove fisicamente os comentários expirados (máx. 200 por passagem,
 * no máximo uma vez a cada 5 minutos). Silencioso: se as regras de
 * segurança recusarem, os documentos expirados continuam invisíveis na leitura.
 */
export async function cleanupExpiredFirebaseComments(): Promise<void> {
  const fb = getFirebase();
  if (!fb || cleanupRunning) return;
  if (Date.now() - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = Date.now();
  cleanupRunning = true;
  try {
    const expired = query(
      collection(fb.db, COMMENTS_COLLECTION),
      where('expiresAt', '<=', Timestamp.now()),
      limit(200),
    );
    const snap = await getDocs(expired);
    if (snap.empty) return;
    const batch = writeBatch(fb.db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch {
    // Regras ou rede: sem consequência para o utilizador.
  } finally {
    cleanupRunning = false;
  }
}

/** true quando o Firebase está ativo e a comunidade usa Firestore. */
export function isCommunityFirebaseEnabled(): boolean {
  return isFirebaseConfigured();
}
