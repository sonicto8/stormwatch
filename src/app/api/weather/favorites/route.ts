import { adaptFavorites } from '@/lib/adapters/open-meteo';
import { adaptWttrCurrent } from '@/lib/adapters/wttr';
import {
  favoritesCache,
  loadPersistedCache,
  loadPersistedFetchedAt,
  persistCache,
} from '@/lib/services/api-cache';
import { fetchExternal, maybeStaleNotice, FALLBACK_TIMEOUT } from '@/lib/services/upstream';
import type { FavoriteWeatherPoint } from '@/lib/types';

export const dynamic = 'force-dynamic';

const API_URL = 'https://api.open-meteo.com/v1/forecast';

/** Máximo de pontos por pedido: as favoritas do perfil são limitadas a 8. */
const MAX_POINTS = 8;

/**
 * Extrai pares «lat,lon» do parâmetro ?points= (máx. 8, arredondados a 2
 * decimais para servir de chave de cache — leituras GPS vizinhas partilham
 * a mesma entrada sem perda meteorológica relevante).
 */
function parsePoints(raw: string | null): Array<{ latitude: number; longitude: number }> {
  if (!raw) return [];
  const points: Array<{ latitude: number; longitude: number }> = [];
  for (const pair of raw.split('|').slice(0, MAX_POINTS)) {
    const [latRaw, lonRaw] = pair.split(',');
    const lat = Number.parseFloat(latRaw);
    const lon = Number.parseFloat(lonRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    points.push({
      latitude: Number.parseFloat(lat.toFixed(2)),
      longitude: Number.parseFloat(lon.toFixed(2)),
    });
  }
  return points;
}

function cacheKey(points: Array<{ latitude: number; longitude: number }>): string {
  return points.map((p) => `${p.latitude.toFixed(2)},${p.longitude.toFixed(2)}`).join('|');
}

/**
 * Aviso ativo por chave de cache (a cache guarda só os pontos): enquanto a
 * entrada servida for da fonte alternativa, o aviso acompanha as respostas.
 */
const servedNotices = new Map<string, string | null>();

function buildUrl(points: Array<{ latitude: number; longitude: number }>): string {
  const url = new URL(API_URL);
  url.searchParams.set('latitude', points.map((p) => p.latitude).join(','));
  url.searchParams.set('longitude', points.map((p) => p.longitude).join(','));
  // Pedido mínimo: só o necessário para os selos de favoritos.
  url.searchParams.set('current', 'temperature_2m,is_day,weather_code');
  url.searchParams.set('timezone', 'auto');
  return url.toString();
}

/** URL da fonte alternativa para uma favorita. */
function buildWttrUrl(lat: number, lon: number): string {
  return `https://wttr.in/${lat.toFixed(3)},${lon.toFixed(3)}?format=j1`;
}

/**
 * Fonte alternativa das favoritas: um pedido wttr.in por ponto, em paralelo.
 * Devolve os pontos que responderam; lança quando nenhum responde.
 */
async function fetchWttrFavorites(
  points: Array<{ latitude: number; longitude: number }>,
  fetchedAt: number,
): Promise<FavoriteWeatherPoint[]> {
  const results = await Promise.all(
    points.map(async (point): Promise<FavoriteWeatherPoint | null> => {
      try {
        const raw = await fetchExternal(buildWttrUrl(point.latitude, point.longitude), FALLBACK_TIMEOUT);
        const cur = adaptWttrCurrent(raw);
        return {
          latitude: point.latitude,
          longitude: point.longitude,
          temperature: cur.temperature,
          weatherCode: cur.weatherCode,
          weatherLabel: cur.weatherLabel,
          meteocon: cur.meteocon,
          isDay: cur.isDay,
          fetchedAt,
        };
      } catch {
        return null;
      }
    }),
  );
  const data = results.filter((p): p is FavoriteWeatherPoint => p !== null);
  if (data.length === 0) {
    throw new Error('Fonte alternativa das favoritas indisponível');
  }
  return data;
}

/**
 * Condições atuais compactas para as localidades favoritas do utilizador
 * (um único pedido em lote à fonte permitida, Open-Meteo). Alimenta a barra
 * de troca rápida: ver a temperatura de cada favorita sem sair do separador.
 */
export async function GET(request: Request): Promise<Response> {
  const points = parsePoints(new URL(request.url).searchParams.get('points'));
  if (points.length === 0) {
    return Response.json({ data: [], notice: null });
  }

  const key = `favorites:${cacheKey(points)}`;
  const fresh = favoritesCache.fresh(key);
  if (fresh) {
    return Response.json({ data: fresh.data, notice: servedNotices.get(key) ?? null });
  }

  try {
    const raw = await fetchExternal(buildUrl(points));
    const now = Date.now();
    const data: FavoriteWeatherPoint[] = adaptFavorites(raw, points, now);
    favoritesCache.set(key, data, now);
    // Pedidos repetidos com as mesmas favoritas partilham a cache persistida.
    await persistCache(key, data, now);
    servedNotices.set(key, null);
    return Response.json({ data, notice: null });
  } catch (err) {
    // Fonte alternativa: wttr.in por ponto (dados reais, subconjunto possível).
    try {
      const now = Date.now();
      const data = await fetchWttrFavorites(points, now);
      favoritesCache.set(key, data, now);
      await persistCache(key, data, now);
      const notice = 'Favoritas da fonte alternativa (wttr.in) — a fonte principal está temporariamente indisponível.';
      servedNotices.set(key, notice);
      return Response.json({ data, notice });
    } catch {
      // Continua para a degradação por cache.
    }
    const entry = favoritesCache.staleEntryFor(key);
    const stale = entry?.data ?? (await loadPersistedCache<FavoriteWeatherPoint[]>(key));
    if (stale) {
      const fetchedAt = entry?.fetchedAt ?? (await loadPersistedFetchedAt(key));
      return Response.json({
        data: stale,
        notice: maybeStaleNotice(err, 'Favoritas', fetchedAt),
      });
    }
    // Sem cache: a barra de favoritos simplesmente não mostra temperaturas
    // (o resto da aplicação continua funcional) — degradação silenciosa.
    return Response.json(
      {
        error:
          'Condições das favoritas indisponíveis neste momento — a fonte externa falhou e ainda não existe cache. Tente novamente dentro de alguns minutos.',
      },
      { status: 502 },
    );
  }
}
