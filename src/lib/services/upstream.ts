/**
 * Fetch server-side para APIs externas com timeout, erro tipado,
 * disjuntor de quota (429) e suporte opcional de chave Open-Meteo.
 *
 * Disjuntor (circuit breaker) por anfitrião, com dois modos:
 * - Quota («Daily/Hourly API request limit exceeded»): pausa longa (15 min);
 * - Inacessibilidade (timeout, DNS, ligação recusada): pausa curta (3 min).
 * Durante a pausa, as chamadas falham instantaneamente — em vez de martelar
 * a fonte e tornar cada pedido lento (um anfitrião inacessível custava 10 s
 * por pedido). As rotas servem então a cache persistida de imediato, com
 * aviso claro na interface.
 */
export class UpstreamError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly reason?: string,
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

const DEFAULT_TIMEOUT = 12000;
/** Timeout curto para a fonte alternativa (não vale a pena esperar 12 s nela). */
export const FALLBACK_TIMEOUT = 9000;

/* ─────────────── Chave opcional Open-Meteo (quota própria) ─────────────── */

const OPEN_METEO_HOST = 'api.open-meteo.com';
const OPEN_METEO_API_KEY = process.env.OPEN_METEO_API_KEY?.trim() ?? '';

/** true quando a variável de ambiente OPEN_METEO_API_KEY está definida. */
export function openMeteoKeyConfigured(): boolean {
  return OPEN_METEO_API_KEY.length > 0;
}

/** Acrescenta a chave de API aos pedidos aos domínios Open-Meteo (se configurada). */
function withOpenMeteoKey(url: string): string {
  if (!OPEN_METEO_API_KEY) return url;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith('open-meteo.com') && !parsed.searchParams.has('apikey')) {
      parsed.searchParams.set('apikey', OPEN_METEO_API_KEY);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/* ───────────────────────── Disjuntor de quota por anfitrião ───────────────────────── */

interface BreakerState {
  /** Momento (epoch ms) até ao qual as chamadas falham instantaneamente. */
  openUntil: number;
  /** Mensagem apresentada enquanto a pausa estiver ativa. */
  message: string;
  /** Natureza da pausa: quota esgotada ou fonte inacessível. */
  kind: 'quota' | 'unavailable';
}

const breakers = new Map<string, BreakerState>();

/** Pausa quando a quota diária está esgotada (reinicia à meia-noite UTC). */
const DAILY_COOLDOWN_MS = 15 * 60_000;
/** Pausa mais curta para limites horários ou sobrecarga temporária. */
const HOURLY_COOLDOWN_MS = 5 * 60_000;
/** Pausa curta para anfitriões inacessíveis (timeout, DNS, ligação recusada). */
const SHORT_COOLDOWN_MS = 3 * 60_000;

const COOLDOWN_MESSAGE =
  'Fonte externa em pausa temporária: limite de utilização atingido. A mostrar os últimos dados válidos em cache.';
const UNAVAILABLE_MESSAGE =
  'Fonte externa temporariamente inacessível. A mostrar os últimos dados válidos em cache.';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function isQuotaError(status: number, reason: string): boolean {
  return status === 429 || /limit exceeded|rate limit|too many requests/i.test(reason);
}

function isHourlyLimit(reason: string): boolean {
  return /hourly|hour/i.test(reason);
}

/* ────────────────────────── Pedidos simultâneos (single-flight) ────────────────────────── */

/**
 * Deduplicação de pedidos em voo: quando vários clientes pedem o mesmo URL
 * ao mesmo tempo (abertura da app dispara previsão, qualidade do ar e grelha
 * em paralelo), apenas uma chamada real é feita à fonte externa — as outras
 * esperam o mesmo resultado. Isto corta drasticamente o consumo de quota
 * gratuita em rajadas, sem alterar a semântica das respostas.
 */
const inFlight = new Map<string, Promise<unknown>>();

export async function fetchExternal(url: string, timeoutMs: number = DEFAULT_TIMEOUT): Promise<unknown> {
  const pending = inFlight.get(url);
  if (pending) return pending;
  const promise = doFetchExternal(url, timeoutMs).finally(() => {
    inFlight.delete(url);
  });
  inFlight.set(url, promise);
  return promise;
}

async function doFetchExternal(url: string, timeoutMs: number): Promise<unknown> {
  // Disjuntor aberto: falha instantânea — as rotas seguem para a cache ou
  // para a fonte alternativa.
  const state = breakers.get(hostOf(url));
  if (state && Date.now() < state.openUntil) {
    const kind = state.kind;
    throw new UpstreamError(
      state.message,
      kind === 'quota' ? 429 : 503,
      kind === 'quota' ? 'quota-cooldown' : 'unavailable-cooldown',
    );
  }
  try {
    return await fetchOnce(url, timeoutMs);
  } catch (err) {
    // Uma única re-tentativa para falhas transitórias (rede, 5xx, resposta
    // inválida). Erros de quota (429) não se repetem: gastar cota de novo
    // não resolve. Timeouts também não.
    if (err instanceof UpstreamError && err.status !== 429 && err.reason !== 'timeout') {
      // Falha de rede transitória (ligação recusada num instante, DNS em
      // solavanco): re-tentativa rápida de 400 ms — a medida de que a falha
      // era efémera. Se falhar de novo, o disjuntor de 3 min abre e os
      // pedidos seguintes falham instantaneamente (sem martelar a fonte).
      const delayMs = err.reason === 'network' ? 400 : 700;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return fetchOnce(url, timeoutMs);
    }
    throw err;
  }
}

async function fetchOnce(url: string, timeoutMs: number): Promise<unknown> {
  const host = hostOf(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(withOpenMeteoKey(url), {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'StormWatch/1.0' },
      cache: 'no-store',
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const reason =
        json !== null && typeof json === 'object' && 'reason' in json
          ? String((json as { reason?: unknown }).reason)
          : `HTTP ${res.status}`;
      maybeOpenBreaker(host, res.status, reason);
      throw new UpstreamError(reason, res.status, reason);
    }
    if (json === null) {
      throw new UpstreamError('Resposta não-JSON da fonte externa', 502);
    }
    // Alguns serviços devolvem 200 com error:true no corpo (ex.: quota
    // esgotada). Classificar como 429 mantém o disjuntor e a re-tentativa
    // coerentes com a natureza do erro.
    if (typeof json === 'object' && 'error' in json && (json as { error?: unknown }).error === true) {
      const reason =
        'reason' in json ? String((json as { reason?: unknown }).reason) : 'Erro a montante';
      maybeOpenBreaker(host, 429, reason);
      throw new UpstreamError(reason, 429, reason);
    }
    // Sucesso: fecha o disjuntor.
    breakers.delete(host);
    return json;
  } catch (err) {
    if (err instanceof UpstreamError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      // Timeout: abrir pausa curta para não repetir a espera em cada pedido.
      openShortBreaker(host);
      throw new UpstreamError('Timeout da fonte externa', 504, 'timeout');
    }
    // Falha ao nível da ligação (DNS, ligação recusada, rede inacessível):
    // marcada como 'network' — quem chama decide a re-tentativa rápida; se
    // persistir, o disjuntor de 3 min abre e os pedidos falham instantâneos.
    openShortBreaker(host);
    throw new UpstreamError(err instanceof Error ? err.message : 'Erro de rede', 502, 'network');
  } finally {
    clearTimeout(timer);
  }
}

/** Abre o disjuntor quando o erro é de quota (com pausa proporcional). */
function maybeOpenBreaker(host: string, status: number, reason: string): void {
  if (!isQuotaError(status, reason)) return;
  const cooldown = isHourlyLimit(reason) ? HOURLY_COOLDOWN_MS : DAILY_COOLDOWN_MS;
  const existing = breakers.get(host);
  // Nunca encurtar uma pausa já em curso.
  const openUntil = Math.max(Date.now() + cooldown, existing?.openUntil ?? 0);
  breakers.set(host, { openUntil, message: COOLDOWN_MESSAGE, kind: 'quota' });
}

/** Abre uma pausa curta quando o anfitrião está inacessível (timeout/rede). */
function openShortBreaker(host: string): void {
  const existing = breakers.get(host);
  const openUntil = Math.max(Date.now() + SHORT_COOLDOWN_MS, existing?.openUntil ?? 0);
  breakers.set(host, { openUntil, message: UNAVAILABLE_MESSAGE, kind: 'unavailable' });
}

/** Idade legível (pt-PT): «há 12 min», «há 3 h», «há 2 dias». */
export function formatCacheAge(fetchedAtMs: number, now: number = Date.now()): string {
  const mins = Math.floor(Math.max(0, now - fetchedAtMs) / 60_000);
  if (mins < 1) return 'poucos instantes';
  if (mins < 60) return `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
}

/**
 * Aviso informativo (pt-PT) para dados servidos de cache após falha a
 * montante. Tom de estado, não de erro: indica o que está a ser mostrado,
 * há quanto tempo, e que a atualização retoma automaticamente.
 */
export function upstreamStaleNotice(err: unknown, subject: string, fetchedAtMs?: number): string {
  const age = typeof fetchedAtMs === 'number' ? ` (${formatCacheAge(fetchedAtMs)})` : '';
  if (err instanceof UpstreamError) {
    if (err.reason === 'quota-cooldown' || err.status === 429) {
      return `${subject} em cache${age} — limite gratuito de utilização da fonte atingido; a atualização retoma automaticamente.`;
    }
    if (err.reason === 'timeout' || err.reason === 'unavailable-cooldown') {
      return `${subject} em cache${age} — a fonte está temporariamente inacessível; a atualizar automaticamente.`;
    }
  }
  return `${subject} em cache${age} — falha breve da fonte; a atualizar automaticamente.`;
}

/** Limiar de degradação silenciosa: cache recente não justifica aviso. */
const DEFAULT_SILENT_MS = 2 * 60 * 60 * 1000;

/**
 * Devolve null quando a cache é recente o suficiente (≤ maxSilentMs, por
 * defeito 2 h) — os dados são praticamente atuais e o aviso seria ruído.
 * Caso contrário devolve o aviso informativo com a idade dos dados.
 */
export function maybeStaleNotice(
  err: unknown,
  subject: string,
  fetchedAtMs: number | null | undefined,
  maxSilentMs: number = DEFAULT_SILENT_MS,
): string | null {
  if (typeof fetchedAtMs === 'number' && Date.now() - fetchedAtMs < maxSilentMs) return null;
  return upstreamStaleNotice(err, subject, fetchedAtMs ?? undefined);
}
