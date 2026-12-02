import { adaptIpmaWarnings } from '@/lib/adapters/ipma';
import {
  ipmaCache,
  loadPersistedCache,
  loadPersistedFetchedAt,
  persistCache,
} from '@/lib/services/api-cache';
import { fetchExternal, maybeStaleNotice } from '@/lib/services/upstream';
import type { IpmaWarning } from '@/lib/types';

export const dynamic = 'force-dynamic';

const API_URL = 'https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json';

/** Revalidação em segundo plano: atualiza a cache sem bloquear o cliente. */
function refreshFromUpstream(): Promise<void> {
  return fetchExternal(API_URL, 20000)
    .then(async (raw) => {
      const now = Date.now();
      const warnings = adaptIpmaWarnings(raw);
      ipmaCache.set('warnings', warnings, now);
      await persistCache('ipma:warnings', warnings, now);
    })
    .catch(() => {
      // Silencioso: o próximo pedido tenta de novo.
    });
}

export async function GET(): Promise<Response> {
  const fresh = ipmaCache.fresh('warnings');
  if (fresh) return Response.json({ data: fresh.data, notice: null, fetchedAt: fresh.fetchedAt });

  // Primeira tentativa com timeout curto: a API do IPMA é um JSON estático
  // em CDN — em condições normais responde em segundos. Os limites mantêm o
  // pedido total dentro da janela de espera do cliente (12 s).
  try {
    const raw = await fetchExternal(API_URL, 5000);
    const now = Date.now();
    const warnings = adaptIpmaWarnings(raw);
    ipmaCache.set('warnings', warnings, now);
    await persistCache('ipma:warnings', warnings, now);
    return Response.json({ data: warnings, notice: null, fetchedAt: now });
  } catch (firstErr) {
    // Existe cache (mesmo caducada)? Servir de imediato + revalidar em fundo.
    const entry = ipmaCache.staleEntryFor('warnings');
    const stale = entry?.data ?? (await loadPersistedCache<IpmaWarning[]>('ipma:warnings'));
    if (stale) {
      void refreshFromUpstream();
      const fetchedAt = entry?.fetchedAt ?? (await loadPersistedFetchedAt('ipma:warnings'));
      return Response.json({
        data: stale,
        notice: maybeStaleNotice(firstErr, 'Avisos oficiais do IPMA', fetchedAt),
        // Idade real dos avisos em cache (não o momento do pedido).
        fetchedAt: fetchedAt ?? Date.now(),
      });
    }

    // Sem cache nenhuma: uma segunda tentativa com o mesmo limite curto —
    // é o último recurso antes de degradar sem avisos.
    try {
      const raw = await fetchExternal(API_URL, 5000);
      const now = Date.now();
      const warnings = adaptIpmaWarnings(raw);
      ipmaCache.set('warnings', warnings, now);
      await persistCache('ipma:warnings', warnings, now);
      return Response.json({ data: warnings, notice: null, fetchedAt: now });
    } catch (lastError) {
      // Degradar sem avisos — o UI apresenta claramente a fonte oficial como
      // indisponível nesta infraestrutura (ex.: rede restrita).
      const message = lastError instanceof Error ? lastError.message : 'Erro desconhecido';
      return Response.json({
        data: [],
        notice: `Avisos IPMA indisponíveis: ${message}. A integração está preparada e funcionará em produção com acesso à api.ipma.pt.`,
        fetchedAt: Date.now(),
      });
    }
  }
}
