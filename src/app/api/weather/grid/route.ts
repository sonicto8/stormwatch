import { adaptGrid } from '@/lib/adapters/open-meteo';
import { adaptWttrCurrent } from '@/lib/adapters/wttr';
import {
  gridCache,
  loadPersistedCache,
  loadPersistedFetchedAt,
  persistCache,
} from '@/lib/services/api-cache';
import { fetchExternal, maybeStaleNotice, FALLBACK_TIMEOUT } from '@/lib/services/upstream';
import { QUICK_LOCATIONS } from '@/lib/locations';
import type { GridPoint } from '@/lib/types';

export const dynamic = 'force-dynamic';

const API_URL = 'https://api.open-meteo.com/v1/forecast';

/**
 * Grelha de pontos de referência de Portugal continental e ilhas (capitais de
 * distrito), usada para construir os mapas de temperatura, vento e nuvens a
 * partir de um único pedido em lote à fonte permitida (Open-Meteo).
 */
const GRID_POINTS = QUICK_LOCATIONS;

function buildUrl(): string {
  const url = new URL(API_URL);
  url.searchParams.set('latitude', GRID_POINTS.map((p) => p.latitude).join(','));
  url.searchParams.set('longitude', GRID_POINTS.map((p) => p.longitude).join(','));
  url.searchParams.set(
    'current',
    'temperature_2m,is_day,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
  );
  url.searchParams.set('timezone', 'auto');
  return url.toString();
}

/** URL da fonte alternativa para um ponto da grelha. */
function buildWttrUrl(lat: number, lon: number): string {
  return `https://wttr.in/${lat.toFixed(3)},${lon.toFixed(3)}?format=j1`;
}

/**
 * Fonte alternativa da grelha: um pedido wttr.in por ponto, em paralelo.
 * Devolve os pontos que responderam (subconjunto aceitável — os mapas
 * mostram os marcadores disponíveis); lança quando nenhum responde.
 */
async function fetchWttrGrid(fetchedAt: number): Promise<GridPoint[]> {
  const results = await Promise.all(
    GRID_POINTS.map(async (point): Promise<GridPoint | null> => {
      try {
        const raw = await fetchExternal(buildWttrUrl(point.latitude, point.longitude), FALLBACK_TIMEOUT);
        const cur = adaptWttrCurrent(raw);
        return {
          id: point.id,
          name: point.name,
          admin: point.admin,
          latitude: point.latitude,
          longitude: point.longitude,
          temperature: cur.temperature,
          weatherCode: cur.weatherCode,
          weatherLabel: cur.weatherLabel,
          meteocon: cur.meteocon,
          cloudCover: cur.cloudCover,
          windSpeed: cur.windSpeed,
          windDirection: cur.windDirection,
          windGusts: cur.windGusts,
          fetchedAt,
        };
      } catch {
        return null;
      }
    }),
  );
  const points = results.filter((p): p is GridPoint => p !== null);
  if (points.length === 0) {
    throw new Error('Fonte alternativa da grelha indisponível');
  }
  return points;
}

/**
 * Aviso ativo por chave de cache (a cache guarda só os pontos): enquanto a
 * entrada servida for da fonte alternativa, o aviso acompanha as respostas.
 */
const servedNotices = new Map<string, string | null>();

/** Revalidação em segundo plano (stale-while-revalidate) para a grelha. */
function refreshFromUpstream(): Promise<void> {
  return fetchExternal(buildUrl())
    .then(async (raw) => {
      const now = Date.now();
      const points: GridPoint[] = adaptGrid(raw, GRID_POINTS, now);
      gridCache.set('grid', points, now);
      await persistCache('grid', points, now);
      servedNotices.set('grid', null);
    })
    .catch(() => {
      // Silencioso: o próximo pedido tenta de novo.
    });
}

export async function GET(): Promise<Response> {
  const key = 'grid';
  const fresh = gridCache.fresh(key);
  if (fresh) {
    return Response.json({ data: fresh.data, notice: servedNotices.get(key) ?? null });
  }

  try {
    const raw = await fetchExternal(buildUrl());
    const now = Date.now();
    const points: GridPoint[] = adaptGrid(raw, GRID_POINTS, now);
    gridCache.set(key, points, now);
    // A grelha é partilhada por todos os utilizadores: persistir garante
    // fallback logo após um reinício do servidor.
    await persistCache('grid', points, now);
    servedNotices.set(key, null);
    return Response.json({ data: points, notice: null });
  } catch (err) {
    // Fonte alternativa: wttr.in por ponto (dados reais, subconjunto dos pontos).
    try {
      const now = Date.now();
      const points = await fetchWttrGrid(now);
      gridCache.set(key, points, now);
      await persistCache('grid', points, now);
      const notice = `Mapas meteorológicos da fonte alternativa (wttr.in) — a fonte principal está temporariamente indisponível; ${points.length} de ${GRID_POINTS.length} pontos.`;
      servedNotices.set(key, notice);
      return Response.json({ data: points, notice });
    } catch {
      // Continua para a degradação por cache.
    }
    const entry = gridCache.staleEntryFor(key);
    const stale = entry?.data ?? (await loadPersistedCache<GridPoint[]>('grid'));
    if (stale) {
      void refreshFromUpstream();
      const fetchedAt = entry?.fetchedAt ?? (await loadPersistedFetchedAt('grid'));
      return Response.json({
        data: stale,
        notice: maybeStaleNotice(err, 'Mapas meteorológicos', fetchedAt),
      });
    }
    return Response.json(
      {
        error:
          'Sem mapas meteorológicos neste momento — a fonte externa falhou e ainda não existe cache. Tente novamente dentro de alguns minutos.',
      },
      { status: 502 },
    );
  }
}
