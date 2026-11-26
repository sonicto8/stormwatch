import { adaptRainViewer } from '@/lib/adapters/rainviewer';
import {
  loadPersistedCache,
  loadPersistedFetchedAt,
  persistCache,
  radarCache,
} from '@/lib/services/api-cache';
import { fetchExternal, maybeStaleNotice } from '@/lib/services/upstream';
import type { RadarBundle } from '@/lib/types';

export const dynamic = 'force-dynamic';

const API_URL = 'https://api.rainviewer.com/public/weather-maps.json';

/** O radar envelhece rápido: degradação silenciosa apenas nos primeiros 45 minutos. */
const RADAR_SILENT_MS = 45 * 60 * 1000;

/** Revalidação em segundo plano (stale-while-revalidate) para o radar. */
function refreshFromUpstream(): Promise<void> {
  return fetchExternal(API_URL, 10000)
    .then(async (raw) => {
      const now = Date.now();
      const bundle = adaptRainViewer(raw, now);
      if (bundle.frames.length === 0) return;
      radarCache.set('maps', bundle, now);
      await persistCache('radar:maps', bundle, now);
    })
    .catch(() => {
      // Silencioso: o próximo pedido tenta de novo.
    });
}

export async function GET(): Promise<Response> {
  const fresh = radarCache.fresh('maps');
  if (fresh) return Response.json({ data: fresh.data, notice: null });

  try {
    const raw = await fetchExternal(API_URL, 10000);
    const now = Date.now();
    const bundle = adaptRainViewer(raw, now);
    if (bundle.frames.length === 0) {
      return Response.json({
        data: bundle,
        notice: 'Sem frames de radar disponíveis neste momento.',
      });
    }
    radarCache.set('maps', bundle, now);
    await persistCache('radar:maps', bundle, now);
    return Response.json({ data: bundle, notice: null });
  } catch (err) {
    const entry = radarCache.staleEntryFor('maps');
    const stale = entry?.data ?? (await loadPersistedCache<RadarBundle>('radar:maps'));
    if (stale) {
      void refreshFromUpstream();
      const fetchedAt = entry?.fetchedAt ?? (await loadPersistedFetchedAt('radar:maps'));
      return Response.json({
        data: stale,
        notice: maybeStaleNotice(err, 'Cobertura de radar', fetchedAt, RADAR_SILENT_MS),
      });
    }
    return Response.json(
      {
        error:
          'Sem radar neste momento — a fonte externa falhou e ainda não existe cache. Tente novamente dentro de alguns minutos.',
      },
      { status: 502 },
    );
  }
}
