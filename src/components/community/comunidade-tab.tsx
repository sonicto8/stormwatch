'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  CloudSun,
  Eye,
  Loader2,
  LogOut,
  MapPin,
  MessagesSquare,
  RadioTower,
  Send,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AirQualityBundle, ForecastBundle, WeatherAlert } from '@/lib/types';
import { useAppStore } from '@/store/app-store';
import { useCommunityComments, useCreateComment, useCommentSocket } from '@/hooks/use-comments';
import { useFirebaseAuth } from '@/hooks/use-firebase-auth';
import { EmergencyPanel } from '@/components/dashboard/emergency-panel';
import { TileSkeleton, EmptyState } from '@/components/shared/states';
import { formatRelative, formatTemp } from '@/lib/format';
import type { CommentResponse } from '@/lib/schemas/comment.schema';

const MAX_LENGTH = 280;
const NICKNAME_KEY = 'stormwatch-nickname';

const nicknameStore = {
  subscribe(cb: () => void) {
    window.addEventListener('storage', cb);
    return () => window.removeEventListener('storage', cb);
  },
  get(): string {
    try {
      return localStorage.getItem(NICKNAME_KEY) ?? '';
    } catch {
      return '';
    }
  },
  server(): string {
    return '';
  },
};

/** Ícone oficial Google (apenas SVG, sem emojis). */
function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.91l3.66-2.85z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.05l3.66 2.84c.87-2.6 3.3-4.51 6.16-4.51z"
      />
    </svg>
  );
}

function Avatar({ nickname, photoUrl, mine }: { nickname: string; photoUrl?: string | null; mine: boolean }) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const showPhoto = Boolean(photoUrl) && brokenUrl !== photoUrl;

  if (photoUrl && showPhoto) {
    return (
      <img
        src={photoUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBrokenUrl(photoUrl)}
        className="size-9 shrink-0 rounded-xl object-cover ring-1 ring-black/5"
      />
    );
  }
  const initial = (nickname.trim()[0] ?? '?').toUpperCase();
  return (
    <span
      className={`flex size-9 shrink-0 items-center justify-center rounded-xl font-display text-sm font-bold ${
        mine ? ' bg-cyan/15 text-cyan' : ' bg-blue/6 text-foreground/80'
      }`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

function CommentCard({ comment, nowMs }: { comment: CommentResponse; nowMs: number }) {
  const mine = comment.mine === true;

  return (
    <article
      className={`rounded-xl px-3.5 py-3 ${mine ? ' bg-cyan/6' : ' bg-blue/4'}`}
      aria-label={`Comentário de ${comment.nickname}`}
    >
      <div className="flex items-start gap-2.5">
        <Avatar nickname={comment.nickname} photoUrl={comment.photoUrl} mine={mine} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={`text-xs font-semibold ${mine ? 'text-cyan' : ''}`}>
              {comment.nickname}
              {mine && <span className="ml-1 text-[10px] text-atmos font-normal">(tu)</span>}
            </span>
            <span className="text-[10px] text-atmos">{formatRelative(Date.parse(comment.createdAt), nowMs)}</span>
          </div>
          <p className="mt-1 text-sm leading-relaxed break-words text-foreground/90">{comment.message}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-atmos">
            {comment.placeName && (
              <span className="flex items-center gap-1">
                <MapPin className="size-3" /> {comment.placeName}
              </span>
            )}
            {comment.temperature !== null && comment.weatherLabel && (
              <span className="flex items-center gap-1">
                <CloudSun className="size-3" /> {comment.weatherLabel}, {formatTemp(comment.temperature)}
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

interface ComunidadeTabProps {
  bundle: ForecastBundle | null;
  air: AirQualityBundle | null;
  alerts: WeatherAlert[];
  nowMs: number;
}

/** Separador Comunidade: mural em tempo real com conta Google + SOS. */
export function ComunidadeTab({ bundle, alerts, nowMs }: ComunidadeTabProps) {
  const { location } = useAppStore();
  const auth = useFirebaseAuth();
  const comments = useCommunityComments(auth.user);
  const createComment = useCreateComment(auth.user);
  // Tempo real por socket apenas no modo API local; no Firebase o onSnapshot já difunde.
  const socketStatus = useCommentSocket(!auth.enabled);

  const [nicknameDraft, setNicknameDraft] = useState<string | null>(null);
  const storedNickname = useSyncExternalStore(nicknameStore.subscribe, nicknameStore.get, nicknameStore.server);
  const nickname = nicknameDraft ?? storedNickname;
  const [message, setMessage] = useState('');

  const changeNickname = (value: string) => {
    setNicknameDraft(value);
    try {
      localStorage.setItem(NICKNAME_KEY, value);
    } catch {
      // ignore
    }
  };

  const cur = bundle?.current ?? null;
  const firebaseMode = auth.enabled;
  const canPublish = firebaseMode ? auth.user !== null : true;

  const submit = () => {
    const trimmed = message.trim();
    if (trimmed.length === 0 || createComment.isPending || !canPublish) return;
    createComment.mutate(
      {
        nickname: auth.user?.displayName ?? (nickname.trim() || null),
        message: trimmed.slice(0, MAX_LENGTH),
        lat: location.latitude,
        lon: location.longitude,
        placeName: location.name,
        weatherLabel: cur?.weatherLabel ?? null,
        temperature: cur?.temperature ?? null,
      },
      {
        onSuccess: (created) => {
          setMessage('');
          // No Firebase o mural atualiza-se sozinho via subscrição.
          if (created !== null) {
            toast.success('Comentário publicado — já chegou a todos os que estão a ver esta página.');
          }
        },
        onError: (err) => {
          toast.error(err instanceof Error ? err.message : 'Não foi possível publicar o comentário.');
        },
      },
    );
  };

  const sorted = useMemo(() => {
    const list = comments.data ?? [];
    return [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [comments.data]);

  const pollPill = (
    <span className="flex items-center gap-1.5 rounded-xl bg-amber/10 px-3 py-1 text-[11px] font-medium text-amber">
      <WifiOff className="size-3.5" /> Atualização periódica
    </span>
  );

  const composerNotice = firebaseMode
    ? 'Comentários públicos e assinados com a tua conta Google, guardados durante 2 dias (48 horas) e apagados automaticamente. Não publiques dados pessoais.'
    : 'Comentários públicos, guardados durante 2 dias (48 horas). Limite: 1 a cada 30 segundos por dispositivo. Não partilhes dados pessoais. O contexto meteorológico anexado vem da previsão ativa da aplicação.';

  return (
    <div className="animate-fade-up">
      {/* Cabeçalho */}
      <section className="glass rounded-xl p-4 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-10 items-center justify-center rounded-xl bg-violet/12">
              <MessagesSquare className="size-5 text-violet" />
            </span>
            <div>
              <h1 className="font-display text-lg font-bold tracking-tight">Comunidade</h1>
              <p className="text-xs text-atmos mt-0.5">
                Mural de quem está a ver a situação em tempo real — inicia sessão e participa.
              </p>
            </div>
          </div>
          {!firebaseMode && socketStatus === 'live' && (
            <span className="flex items-center gap-1.5 rounded-xl bg-signal/10 px-3 py-1 text-[11px] font-medium text-signal">
              <RadioTower className="size-3.5 animate-pulse" /> Tempo real ligado
            </span>
          )}
          {!firebaseMode && socketStatus === 'connecting' && (
            <span className="flex items-center gap-1.5 rounded-xl bg-blue/6 px-3 py-1 text-[11px] text-atmos">
              <Loader2 className="size-3.5 animate-spin" /> A ligar…
            </span>
          )}
          {!firebaseMode && socketStatus === 'polling' && pollPill}
        </div>
      </section>

      {/* SOS — emergência e WhatsApp */}
      <EmergencyPanel bundle={bundle} alerts={alerts} nowMs={nowMs} compact />

      {/* Compositor */}
      <section className="glass rounded-xl p-4 mb-4" aria-label="Publicar comentário">
        {firebaseMode && !auth.user ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Inicia sessão para participar no mural</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-atmos">
                Cria conta com o teu Gmail — o comentário fica assinado com o teu nome e a tua foto do Google.
              </p>
            </div>
            <button
              onClick={() =>
                auth.signIn().catch((err: unknown) =>
                  toast.error(
                    err instanceof Error ? `Não foi possível iniciar sessão: ${err.message}` : 'Falha no início de sessão.',
                  ),
                )
              }
              disabled={auth.loading || !bundle}
              className="flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-black/10 bg-white px-4 text-sm font-medium text-[#1f1f1f] shadow-sm transition hover:bg-white/90 disabled:opacity-40 dark:border-white/15 dark:bg-white dark:text-[#1f1f1f]"
              aria-label="Iniciar sessão com a conta Google"
            >
              {auth.loading ? <Loader2 className="size-4 animate-spin" /> : <GoogleIcon />}
              Entrar com o Google
            </button>
          </div>
        ) : null}

        {firebaseMode && auth.user ? (
          <div className="mb-3 flex items-center gap-2.5 rounded-xl bg-cyan/8 px-3.5 py-2.5">
            <Avatar nickname={auth.user.displayName} photoUrl={auth.user.photoUrl} mine />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{auth.user.displayName}</p>
              <p className="truncate text-[10px] text-atmos">{auth.user.email} · conta Google</p>
            </div>
            <button
              onClick={() => auth.signOut().catch(() => undefined)}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-[11px] font-medium text-atmos transition hover:bg-blue/8 hover:text-foreground"
              aria-label="Terminar sessão"
            >
              <LogOut className="size-3.5" /> Terminar sessão
            </button>
          </div>
        ) : null}

        {!firebaseMode && (
          <label className="flex flex-col gap-1 mb-3">
            <span className="text-[11px] text-atmos">A tua alcunha (visível a todos)</span>
            <input
              value={nickname}
              onChange={(e) => changeNickname(e.target.value)}
              maxLength={24}
              placeholder="Anónimo"
              className="rounded-xl bg-blue/6 px-3 py-2 text-sm outline-none transition  min-h-[44px]"
              aria-label="Alcunha pública"
            />
          </label>
        )}

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-atmos">
            Como está o tempo aí agora? <span className="text-cyan">· a publicar como {location.name}</span>
          </span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, MAX_LENGTH))}
            rows={3}
            maxLength={MAX_LENGTH}
            disabled={!canPublish}
            placeholder="Ex.: Chuva forte no centro, água a acumular na avenida…"
            className="rounded-xl bg-blue/6 px-3 py-2.5 text-sm outline-none transition  resize-none min-h-[72px] disabled:opacity-50"
            aria-label="Mensagem para a comunidade"
          />
        </label>
        <div className="mt-2.5 flex items-center justify-between gap-3">
          <span className={`text-[11px] ${message.length >= MAX_LENGTH ? 'text-amber' : 'text-atmos'}`}>
            {message.length}/{MAX_LENGTH}
          </span>
          <button
            onClick={submit}
            disabled={message.trim().length === 0 || createComment.isPending || !bundle || !canPublish}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-cyan/15 px-5 text-sm font-medium text-cyan transition hover:bg-cyan/25 disabled:opacity-40 disabled:hover:bg-cyan/15"
            aria-label="Publicar comentário"
          >
            {createComment.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            Publicar
          </button>
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-atmos">{composerNotice}</p>
      </section>

      {/* Lista em tempo real */}
      <section aria-label="Comentários da comunidade" className="glass rounded-xl p-4">
        <div className="flex items-center justify-between mb-3 px-1">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
            <Eye className="size-4 text-cyan" /> Situação em tempo real
          </h2>
          <span className="text-[11px] text-atmos">
            {sorted.length} comentário{sorted.length === 1 ? '' : 's'} · 2 dias
          </span>
        </div>

        {comments.isLoading ? (
          <div className="flex flex-col gap-2">
            <TileSkeleton className="h-20 w-full" />
            <TileSkeleton className="h-20 w-full" />
            <TileSkeleton className="h-20 w-full" />
          </div>
        ) : comments.isError ? (
          <EmptyState
            icon={<Wifi className="size-6 text-atmos" />}
            title="Comentários indisponíveis"
            message={
              comments.error?.message.includes('permission')
                ? 'As regras do Firestore recusaram a leitura — confirma os passos de segurança no FIREBASE_SETUP.md. Os comentários voltam automaticamente quando as regras ficarem corretas.'
                : `${comments.error?.message ?? 'Erro desconhecido'} Os comentários voltam automaticamente quando o serviço responder.`
            }
          />
        ) : sorted.length === 0 ? (
          <EmptyState
            icon={<MessagesSquare className="size-6 text-atmos" />}
            title="Ainda sem comentários"
            message="Sê o primeiro a descrever o tempo aí — todos os que usam a aplicação veem o teu comentário em tempo real."
          />
        ) : (
          <div className="flex flex-col gap-2 max-h-[520px] overflow-y-auto scroll-thin pr-1">
            {sorted.map((c) => (
              <CommentCard key={c.id} comment={c} nowMs={nowMs} />
            ))}
          </div>
        )}

        {firebaseMode && (
          <p className="mt-2 flex items-center gap-1.5 text-[10px] text-atmos px-1">
            <ShieldCheck className="size-3.5 text-cyan" /> Mural protegido por conta Google · validade de 2 dias com
            limpeza automática
          </p>
        )}

        {!firebaseMode && socketStatus === 'polling' && sorted.length > 0 && (
          <p className="mt-2 text-[10px] text-amber px-1">
            Serviço de tempo real momentaneamente indisponível — os comentários são atualizados periodicamente.
          </p>
        )}
      </section>
    </div>
  );
}
