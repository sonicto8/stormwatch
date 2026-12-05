import { adaptAirQuality } from '@/lib/adapters/air-quality';
import {
  airQualityCache,
  loadPersistedCache,
  loadPersistedFetchedAt,
  loadNearestPersistedAir,
  persistCache,
} from '@/lib/services/api-cache';
import { fetchExternal, maybeStaleNotice, formatCacheAge } from '@/lib/services/upstream';
import type { AirQualityBundle } from '@/lib/types';

export const dynamic = 'force-dynamic';

function buildUrl(lat: number, lon: number): string {
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  url.searchParams.set('latitude', lat.toString());
  url.searchParams.set('longitude', lon.toString());
  url.searchParams.set('current', 'european_aqi,pm10,pm2_5,ozone,nitrogen_dioxide,sulphur_dioxide');
  url.searchParams.set('timezone', 'auto');
  return url.toString();
}

/** Chave arredondada a 2 decimais (~1 km), igual à da previsão. */
function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

/**
 * Raio máximo para o recurso final à cache da localização mais próxima. A
 * qualidade do ar varia mais localmente do que o tempo (fontes pontuais,
 * tráfego urbano), pelo que o raio é mais apertado do que o da previsão.
 */
const NEAREST_RADIUS_KM = 20;

function nearestCacheNotice(distanceKm: number, fetchedAt: number | null): string {
  const dist = Number.isInteger(distanceKm) ? `${distanceKm}` : distanceKm.toFixed(0);
  const age = typeof fetchedAt === 'number' ? `, dados de há ${formatCacheAge(fetchedAt)}` : '';
  return `Qualidade do ar da área mais próxima em cache (a ${dist} km${age}) — a fonte externa falhou para esta localização; a atualização retoma automaticamente.`;
}

/** Revalidação em segundo plano (stale-while-revalidate) para a qualidade do ar. */
function refreshFromUpstream(lat: number, lon: number, key: string): Promise<void> {
  return fetchExternal(buildUrl(lat, lon))
    .then(async (raw) => {
      const now = Date.now();
      const bundle = adaptAirQuality(raw, now, 'network');
      airQualityCache.set(key, bundle, now);
      await persistCache(`air:${key}`, bundle, now);
    })
    .catch(() => {
      // Silencioso: o próximo pedido tenta de novo.
    });
}

export async function GET(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return Response.json({ error: 'Coordenadas inválidas' }, { status: 400 });
  }

  const key = cacheKey(lat, lon);
  const fresh = airQualityCache.fresh(key);
  if (fresh) return Response.json({ data: fresh.data, notice: null });

  try {
    const raw = await fetchExternal(buildUrl(lat, lon));
    const now = Date.now();
    const bundle = adaptAirQuality(raw, now, 'network');
    airQualityCache.set(key, bundle, now);
    await persistCache(`air:${key}`, bundle, now);
    return Response.json({ data: bundle, notice: null });
  } catch (err) {
    // Diagnóstico servidor: a falha real (fonte, schema ou persistência)
    // fica visível nos registos em vez de se transformar num 502 opaco.
    console.error('[air-quality] falha a montante:', err instanceof Error ? err.message : err);
    const entry = airQualityCache.staleEntryFor(key);
    let stale = entry?.data ?? (await loadPersistedCache<AirQualityBundle>(`air:${key}`));
    let fetchedAt = entry?.fetchedAt ?? (await loadPersistedFetchedAt(`air:${key}`));
    if (!stale) {
      // Compatibilidade: cache escrita antes do arredondamento da chave (3 decimais).
      const legacyKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
      stale = await loadPersistedCache<AirQualityBundle>(`air:${legacyKey}`);
      fetchedAt = await loadPersistedFetchedAt(`air:${legacyKey}`);
    }
    if (!stale) {
      // Última linha de defesa: cache de qualidade do ar da localização mais
      // próxima (raio curto — o ar varia mais localmente do que o tempo).
      // Sem esta rede de segurança, o cartão ficava indisponível sempre que a
      // quota diária da fonte se esgotasse antes de existir cache própria.
      const nearest = await loadNearestPersistedAir<AirQualityBundle>(lat, lon, NEAREST_RADIUS_KM);
      if (nearest) {
        void refreshFromUpstream(lat, lon, key);
        return Response.json({
          data: { ...nearest.data, source: 'cache-server' as const },
          notice: nearestCacheNotice(nearest.distanceKm, nearest.fetchedAt),
        });
      }
    }
    if (stale) {
      void refreshFromUpstream(lat, lon, key);
      return Response.json({
        data: { ...stale, source: 'cache-server' as const },
        notice: maybeStaleNotice(err, 'Qualidade do ar', fetchedAt),
      });
    }
    return Response.json(
      {
        error:
          'Sem qualidade do ar disponível para esta localização neste momento — a fonte externa falhou e ainda não existe cache. Tente novamente dentro de alguns minutos.',
      },
      { status: 502 },
    );
  }
}
