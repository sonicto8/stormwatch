/**
 * Cache do lado do servidor: TTL configurável por fonte + "última resposta
 * boa" para degradação elegante quando uma fonte externa falha.
 */
interface CacheEntry<T> {
  data: T;
  /** Epoch ms em que o dado foi obtido a montante. */
  fetchedAt: number;
  /** Epoch ms até quando é considerado fresco. */
  freshUntil: number;
}

/** TTL predefinido (previsão, grelha, avisos IPMA): ciclo de 10 minutos. */
const TTL_MS = 10 * 60 * 1000;

export class ServerCache<T> {
  private readonly ttlMs: number;
  private cache = new Map<string, CacheEntry<T>>();
  private lastGood = new Map<string, CacheEntry<T>>();

  /**
   * @param ttlMs Validade da cache em memória. Fontes que mudam a cada hora
   * (ex.: qualidade do ar) aceitam TTLs longos — menos chamadas externas,
   * menos consumo de quota gratuita, dados igualmente corretos.
   */
  constructor(ttlMs: number = TTL_MS) {
    this.ttlMs = ttlMs;
  }

  fresh(key: string): CacheEntry<T> | null {
    const e = this.cache.get(key);
    if (e && Date.now() < e.freshUntil) return e;
    return null;
  }

  /** Devolve a última resposta boa conhecida (qualquer chave mais recente). */
  stale(): T | null {
    const entries = [...this.lastGood.values()].sort((a, b) => b.fetchedAt - a.fetchedAt);
    return entries[0]?.data ?? null;
  }

  staleFor(key: string): T | null {
    return this.lastGood.get(key)?.data ?? null;
  }

  /** Última resposta boa conhecida para a chave, com metadados (idade da cache). */
  staleEntryFor(key: string): CacheEntry<T> | null {
    return this.lastGood.get(key) ?? null;
  }

  set(key: string, data: T, fetchedAt: number): void {
    const entry: CacheEntry<T> = { data, fetchedAt, freshUntil: fetchedAt + this.ttlMs };
    this.cache.set(key, entry);
    this.lastGood.set(key, entry);
  }
}

export const CACHE_TTL_MS = TTL_MS;
