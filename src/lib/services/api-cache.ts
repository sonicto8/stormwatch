/** Instâncias partilhadas de cache de servidor por fonte externa. */
import { ServerCache } from '@/lib/services/server-cache';
import type {
  AirQualityBundle,
  FavoriteWeatherPoint,
  ForecastBundle,
  GridPoint,
  IpmaWarning,
  RadarBundle,
} from '@/lib/types';

export const forecastCache = new ServerCache<ForecastBundle>();
/**
 * Qualidade do ar: a fonte atualiza os valores a cada hora. TTL de 60 min
 * mantém os dados corretos e reduz ~6× as chamadas a
 * air-quality-api.open-meteo.com — cuja quota gratuita diária esgota
 * facilmente em ambientes partilhados.
 */
export const airQualityCache = new ServerCache<AirQualityBundle>(60 * 60 * 1000);
export const ipmaCache = new ServerCache<IpmaWarning[]>();
export const radarCache = new ServerCache<RadarBundle>();
export const gridCache = new ServerCache<GridPoint[]>();
export const favoritesCache = new ServerCache<FavoriteWeatherPoint[]>();

/** Distritos IPMA normalizados (id + nome). */
export interface IpmaDistrictItem {
  id: string;
  name: string;
}
export const districtsCache = new ServerCache<IpmaDistrictItem[]>();

const CACHE_KEY_PREFIX = 'stormwatch:';

export async function persistCache(key: string, payload: unknown, fetchedAt: number): Promise<void> {
  try {
    const { db } = await import('@/lib/db');
    await db.weatherCache.upsert({
      where: { key: CACHE_KEY_PREFIX + key },
      update: { payload: JSON.stringify(payload), fetchedAt: new Date(fetchedAt) },
      create: { key: CACHE_KEY_PREFIX + key, payload: JSON.stringify(payload), fetchedAt: new Date(fetchedAt) },
    });
  } catch {
    // A base de dados pode não estar disponível em dev — a cache de memória mantém-se.
  }
}

export async function loadPersistedCache<T>(key: string): Promise<T | null> {
  try {
    const { db } = await import('@/lib/db');
    const row = await db.weatherCache.findUnique({ where: { key: CACHE_KEY_PREFIX + key } });
    return row ? (JSON.parse(row.payload) as T) : null;
  } catch {
    return null;
  }
}

export async function loadPersistedFetchedAt(key: string): Promise<number | null> {
  try {
    const { db } = await import('@/lib/db');
    const row = await db.weatherCache.findUnique({ where: { key: CACHE_KEY_PREFIX + key } });
    return row ? row.fetchedAt.getTime() : null;
  } catch {
    return null;
  }
}

/** Distância (km) entre dois pontos geográficos — fórmula de haversine. */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export interface NearestPersisted<T> {
  data: T;
  fetchedAt: number;
  /** Distância entre a localização pedida e a localização em cache (km). */
  distanceKm: number;
}

/**
 * Última linha de defesa das rotas meteorológicas: quando as fontes externas
 * falham e não existe cache para a localização exata, procura no inventário
 * persistido a cache da fonte pedida mais próxima dentro do raio máximo
 * (sistemas meteorológicos têm escala sinótica — tempo a ~40 km é praticamente
 * o mesmo; a qualidade do ar varia mais localmente, pelo que as rotas usam um
 * raio menor). Devolve null quando não há nenhuma cache utilizável no raio.
 */
async function loadNearestPersisted<T>(
  source: 'forecast' | 'air',
  lat: number,
  lon: number,
  maxRadiusKm: number,
): Promise<NearestPersisted<T> | null> {
  try {
    const { db } = await import('@/lib/db');
    const rows = await db.weatherCache.findMany({
      where: { key: { startsWith: `${CACHE_KEY_PREFIX}${source}:` } },
    });
    const exact = `${CACHE_KEY_PREFIX}${source}:${lat.toFixed(2)},${lon.toFixed(2)}`;
    let best: NearestPersisted<T> | null = null;
    for (const row of rows) {
      if (row.key === exact) continue; // A cache exata já foi tentada pelo chamador.
      const suffix = row.key.slice(CACHE_KEY_PREFIX.length + source.length + 1);
      const [keyLat, keyLon] = suffix.split(',').map(Number);
      if (!Number.isFinite(keyLat) || !Number.isFinite(keyLon)) continue;
      const distanceKm = haversineKm(lat, lon, keyLat, keyLon);
      if (distanceKm > maxRadiusKm) continue;
      if (best && distanceKm >= best.distanceKm) continue;
      try {
        best = { data: JSON.parse(row.payload) as T, fetchedAt: row.fetchedAt.getTime(), distanceKm };
      } catch {
        // Payload corrompido: ignorar esta entrada.
      }
    }
    return best;
  } catch {
    return null;
  }
}

/** Cache de previsão da localização mais próxima (raio tipicamente 40 km). */
export function loadNearestPersistedForecast<T>(
  lat: number,
  lon: number,
  maxRadiusKm: number,
): Promise<NearestPersisted<T> | null> {
  return loadNearestPersisted('forecast', lat, lon, maxRadiusKm);
}

/** Cache de qualidade do ar da localização mais próxima (raio tipicamente 20 km). */
export function loadNearestPersistedAir<T>(
  lat: number,
  lon: number,
  maxRadiusKm: number,
): Promise<NearestPersisted<T> | null> {
  return loadNearestPersisted('air', lat, lon, maxRadiusKm);
}
