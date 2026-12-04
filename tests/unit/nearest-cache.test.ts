import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * Testes da última linha de defesa da previsão: quando ambas as fontes
 * externas falham e não existe cache para a localização exata, o servidor
 * serve a cache de previsão mais próxima dentro do raio máximo (40 km).
 * O acesso à base de dados é simulado (linhas do WeatherCache em memória).
 */

const fakeRows: { key: string; payload: string; fetchedAt: Date }[] = [];

vi.mock('@/lib/db', () => ({
  db: {
    weatherCache: {
      findMany: vi.fn(async () => fakeRows),
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) =>
        fakeRows.find((r) => r.key === where.key) ?? null,
      ),
    },
  },
}));

import { loadNearestPersistedForecast } from '@/lib/services/api-cache';

interface FakeBundle {
  tag: string;
}

const NOW = Date.now();

function row(key: string, tag: string, ageMs: number): void {
  fakeRows.push({
    key: `stormwatch:forecast:${key}`,
    payload: JSON.stringify({ tag } satisfies FakeBundle),
    fetchedAt: new Date(NOW - ageMs),
  });
}

beforeEach(() => {
  fakeRows.length = 0;
});

describe('loadNearestPersistedForecast', () => {
  it('devolve a cache mais próxima dentro do raio', async () => {
    row('38.72,-9.14', 'lisboa', 5 * 60_000); // ~0 km de Lisboa
    row('41.15,-8.61', 'porto', 5 * 60_000); // ~280 km
    const res = await loadNearestPersistedForecast<FakeBundle>(38.725, -9.15, 40);
    expect(res).not.toBeNull();
    expect(res?.data.tag).toBe('lisboa');
    expect(res?.distanceKm).toBeLessThan(5);
    expect(res?.fetchedAt).toBeLessThanOrEqual(NOW);
  });

  it('escolhe a mais próxima quando há várias no raio', async () => {
    row('38.92,-9.02', 'sintra-mais-longe', 60_000); // ~24 km
    row('38.79,-9.28', 'cascais-mais-perto', 60_000); // ~14 km
    const res = await loadNearestPersistedForecast<FakeBundle>(38.72, -9.14, 40);
    expect(res?.data.tag).toBe('cascais-mais-perto');
  });

  it('exclui entradas fora do raio máximo', async () => {
    row('41.15,-8.61', 'porto', 60_000); // ~280 km
    const res = await loadNearestPersistedForecast<FakeBundle>(38.72, -9.14, 40);
    expect(res).toBeNull();
  });

  it('ignora a cache da própria localização (já tentada) e chaves inválidas', async () => {
    row('38.72,-9.14', 'a-mesma', 60_000); // chave exata: excluída
    row('nao-coordenadas', 'lixo', 60_000); // chave sem coordenadas: ignorada
    const res = await loadNearestPersistedForecast<FakeBundle>(38.72, -9.14, 40);
    expect(res).toBeNull();
  });

  it('ignora payloads corrompidos e ainda encontra boas entradas', async () => {
    fakeRows.push({
      key: 'stormwatch:forecast:38.75,-9.10',
      payload: '{não é json',
      fetchedAt: new Date(NOW),
    });
    row('38.80,-9.20', 'boa', 60_000);
    const res = await loadNearestPersistedForecast<FakeBundle>(38.72, -9.14, 40);
    expect(res?.data.tag).toBe('boa');
  });
});
