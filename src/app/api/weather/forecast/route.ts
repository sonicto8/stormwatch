import { adaptForecast } from '@/lib/adapters/open-meteo';
import { adaptWttrForecast } from '@/lib/adapters/wttr';
import {
  forecastCache,
  loadPersistedCache,
  loadPersistedFetchedAt,
  loadNearestPersistedForecast,
  persistCache,
} from '@/lib/services/api-cache';
import {
  fetchExternal,
  maybeStaleNotice,
  formatCacheAge,
  FALLBACK_TIMEOUT,
} from '@/lib/services/upstream';
import type { ForecastBundle } from '@/lib/types';

export const dynamic = 'force-dynamic';

const API_URL = 'https://api.open-meteo.com/v1/forecast';
/** Fonte alternativa: wttr.in (j1), sem chave, com dados reais a cada 3 h. */
const WTTR_URL = 'https://wttr.in';

function buildUrl(lat: number, lon: number): string {
  const url = new URL(API_URL);
  url.searchParams.set('latitude', lat.toString());
  url.searchParams.set('longitude', lon.toString());
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index',
  );
  url.searchParams.set('minutely_15', 'precipitation,weather_code');
  url.searchParams.set('forecast_minutely_15', '48');
  url.searchParams.set(
    'hourly',
    'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,cloud_cover,visibility,wind_speed_10m,wind_gusts_10m,uv_index,is_day',
  );
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,temperature_2m_mean,apparent_temperature_max,apparent_temperature_min,precipitation_sum,precipitation_hours,precipitation_probability_max,wind_speed_10m_max,wind_speed_10m_mean,wind_gusts_10m_max,relative_humidity_2m_mean,cloud_cover_mean,uv_index_max,sunrise,sunset',
  );
  url.searchParams.set('forecast_days', '7');
  url.searchParams.set('past_days', '7');
  url.searchParams.set('timezone', 'auto');
  return url.toString();
}

/** URL da fonte alternativa para coordenadas (com 3 decimais, ~100 m). */
function buildWttrUrl(lat: number, lon: number): string {
  return `${WTTR_URL}/${lat.toFixed(3)},${lon.toFixed(3)}?format=j1`;
}

/**
 * Aviso quando a resposta vem da fonte alternativa. Tom de estado: explica
 * porquê e o que muda (3 dias, sem passo de 15 minutos).
 */
const FALLBACK_NOTICE =
  'Previsão da fonte alternativa (wttr.in) — a fonte principal está temporariamente indisponível. Horizonte de 3 dias, sem radar de precipitação a 15 minutos; a recuperação é automática.';

/** Chave de cache arredondada a 2 decimais (cerca de 1 km): localizações
 * vizinhas (GPS do telemóvel varia a cada leitura) partilham a mesma entrada.
 * Isto reduz drasticamente as chamadas à fonte externa e aumenta a taxa de
 * acerto da cache persistida — sem alterar a precisão meteorológica.
 */
function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

/**
 * Raio máximo para o recurso final à cache da localização mais próxima: com
 * as duas fontes externas em falha e sem cache própria, tempo a ~40 km é
 * praticamente o mesmo (escala sinótica) — melhor do que um ecrã vazio.
 */
const NEAREST_RADIUS_KM = 40;

function nearestCacheNotice(distanceKm: number, fetchedAt: number | null): string {
  const dist = Number.isInteger(distanceKm) ? `${distanceKm}` : distanceKm.toFixed(0);
  const age = typeof fetchedAt === 'number' ? `, dados de há ${formatCacheAge(fetchedAt)}` : '';
  return `Previsão da área mais próxima em cache (a ${dist} km${age}) — as fontes externas falharam para esta localização; a atualização retoma automaticamente quando recupera.`;
}

/**
 * Aviso ativo por chave de cache: enquanto a entrada servida for da fonte
 * alternativa, o aviso acompanha as respostas (a cache guarda só o bundle).
 * Entrada null = fonte principal a funcionar.
 */
const servedNotices = new Map<string, string | null>();

/**
 * Fonte em cascata: Open-Meteo primeiro (completo: 7 dias, histórico e passo
 * de 15 minutos); em falha — limite diário, sobrecarga ou indisponibilidade —
 * wttr.in (3 dias, sem minutely). Devolve o conjunto e se veio da alternativa.
 */
async function fetchFreshBundle(
  lat: number,
  lon: number,
): Promise<{ bundle: ForecastBundle; fallback: boolean }> {
  try {
    const raw = await fetchExternal(buildUrl(lat, lon));
    return { bundle: adaptForecast(raw, Date.now(), 'network'), fallback: false };
  } catch {
    const raw = await fetchExternal(buildWttrUrl(lat, lon), FALLBACK_TIMEOUT);
    return { bundle: adaptWttrForecast(raw, lat, lon, Date.now()), fallback: true };
  }
}

/** Revalidação em segundo plano (stale-while-revalidate): ao responder com cache, refresca logo que a fonte responda. */
function refreshFromUpstream(lat: number, lon: number, key: string): Promise<void> {
  return fetchFreshBundle(lat, lon)
    .then(async ({ bundle }) => {
      const now = Date.now();
      forecastCache.set(key, bundle, now);
      await persistCache(`forecast:${key}`, bundle, now);
    })
    .catch(() => {
      // Silencioso: o próximo pedido (ou o ciclo de recuperação do cliente) tenta de novo.
    });
}

export async function GET(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return Response.json({ error: 'Coordenadas inválidas' }, { status: 400 });
  }

  const key = cacheKey(lat, lon);
  const fresh = forecastCache.fresh(key);
  if (fresh) {
    return Response.json({ data: fresh.data, notice: servedNotices.get(key) ?? null });
  }

  try {
    const { bundle, fallback } = await fetchFreshBundle(lat, lon);
    forecastCache.set(key, bundle, Date.now());
    await persistCache(`forecast:${key}`, bundle, Date.now());
    servedNotices.set(key, fallback ? FALLBACK_NOTICE : null);
    return Response.json({ data: bundle, notice: fallback ? FALLBACK_NOTICE : null });
  } catch (err) {
    const entry = forecastCache.staleEntryFor(key);
    let stale = entry?.data ?? (await loadPersistedCache<ForecastBundle>(`forecast:${key}`));
    let fetchedAt = entry?.fetchedAt ?? (await loadPersistedFetchedAt(`forecast:${key}`));
    if (!stale) {
      // Compatibilidade: cache escrita antes do arredondamento da chave (3 decimais).
      const legacyKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
      stale = await loadPersistedCache<ForecastBundle>(`forecast:${legacyKey}`);
      fetchedAt = await loadPersistedFetchedAt(`forecast:${legacyKey}`);
    }
    if (!stale) {
      // Última linha de defesa: cache de previsão da localização mais próxima
      // (sistemas meteorológicos têm escala sinótica — tempo a ~40 km é
      // praticamente o mesmo). Garante que a app nunca fica sem previsão
      // enquanto exista qualquer cache recente no servidor.
      const nearest = await loadNearestPersistedForecast<ForecastBundle>(lat, lon, NEAREST_RADIUS_KM);
      if (nearest) {
        void refreshFromUpstream(lat, lon, key);
        return Response.json({
          data: { ...nearest.data, source: 'cache-server' as const },
          notice: nearestCacheNotice(nearest.distanceKm, nearest.fetchedAt),
        });
      }
    }
    if (stale) {
      // Degradação elegante: responde já com a cache e refresca em segundo
      // plano, para que o próximo pedido já traga dados atualizados.
      void refreshFromUpstream(lat, lon, key);
      return Response.json({
        data: { ...stale, source: 'cache-server' as const },
        // Cache com menos de 2 h é quase atual: degradação silenciosa, sem aviso.
        notice: maybeStaleNotice(err, 'Previsão', fetchedAt),
      });
    }
    servedNotices.delete(key);
    return Response.json(
      {
        error:
          'Sem previsão disponível para esta localização neste momento — as fontes externas falharam e ainda não existe cache. Tente novamente dentro de alguns minutos.',
      },
      { status: 502 },
    );
  }
}
