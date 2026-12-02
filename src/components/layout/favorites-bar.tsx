'use client';

/**
 * Barra de troca rápida das localidades favoritas: selos horizontais com a
 * condição atual de cada favorita (meteocon mini + temperatura). Um toque
 * troca a localização ativa sem abrir o diálogo de pesquisa.
 * Os dados vêm de um único pedido em lote ao endpoint /api/weather/favorites
 * (fonte permitida Open-Meteo, cache de 10 min). Sem favoritas, não renderiza.
 */
import { motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { useProfileContext } from '@/hooks/profile-context';
import { useFavoritesWeather } from '@/hooks/use-weather';
import { Meteocon } from '@/components/meteocons/meteocon';
import { formatTemp } from '@/lib/format';
import type { MeteoconKey } from '@/lib/types';

function pointKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

export function FavoritesBar() {
  const { location, setLocation } = useAppStore();
  const { profile } = useProfileContext();
  const favorites = profile.favoriteLocations;
  const { data: points, isFetching } = useFavoritesWeather(favorites);

  if (favorites.length === 0) return null;

  // Cruzamento por coordenadas arredondadas (a resposta mantém a ordem do
  // pedido, mas cruzar por chave é resistente a reordenações do perfil).
  const byPoint = new Map<string, { temperature: number; weatherCode: number; weatherLabel: string; meteocon: MeteoconKey }>();
  for (const p of points ?? []) byPoint.set(pointKey(p.latitude, p.longitude), p);

  const activeKey = pointKey(location.latitude, location.longitude);

  return (
    <div
      className="mx-3 lg:mx-0 mt-2 flex items-center gap-2 overflow-x-auto scroll-thin pb-0.5"
      role="group"
      aria-label="Localidades favoritas — troca rápida"
    >
      {favorites.map((f, i) => {
        const key = pointKey(f.latitude, f.longitude);
        const point = byPoint.get(key);
        const active = key === activeKey;
        return (
          <motion.button
            key={f.id}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.25, delay: i * 0.04 }}
            onClick={() =>
              setLocation({ name: f.name, admin: null, latitude: f.latitude, longitude: f.longitude, fromGeolocation: false })
            }
            aria-pressed={active}
            aria-label={`Ver ${f.name}${point ? `, ${formatTemp(point.temperature, 'celsius')}, ${point.weatherLabel.toLowerCase()}` : ''}`}
            className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition min-h-[36px] ${
              active
                ? 'bg-cyan/15 border border-cyan/30 text-cyan'
                : 'glass border text-atmos hover:text-cyan hover:border-cyan/25'
            }`}
          >
            {point ? (
              <Meteocon code={point.meteocon} size={18} animated={false} />
            ) : (
              <Star className={`size-3.5 ${active ? 'text-cyan' : 'text-amber/70'} ${isFetching ? 'animate-pulse' : ''}`} />
            )}
            <span className="whitespace-nowrap">{f.name}</span>
            {point && <span className="tabular-nums font-semibold">{formatTemp(point.temperature, 'celsius')}</span>}
          </motion.button>
        );
      })}
    </div>
  );
}
