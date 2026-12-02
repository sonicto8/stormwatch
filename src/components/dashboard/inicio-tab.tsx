'use client';

import type { AirQualityBundle, ForecastBundle, WeatherAlert } from '@/lib/types';
import { TileSkeleton, ErrorState } from '@/components/shared/states';
import { FadeUp } from '@/components/shared/ui';
import { AlertsBanner } from '@/components/dashboard/alerts-banner';
import { WeatherHero } from '@/components/dashboard/hero';
import { SunMoonCard } from '@/components/dashboard/sun-moon-card';
import { EmergencyPanel } from '@/components/dashboard/emergency-panel';
import { HourlyTimeline } from '@/components/dashboard/hourly-timeline';
import { ForecastChart } from '@/components/dashboard/forecast-chart';
import { HistoryCard } from '@/components/dashboard/history-card';
import { DailyForecast } from '@/components/dashboard/daily-forecast';
import { Recommendations } from '@/components/dashboard/recommendations';
import { ActivityIndices } from '@/components/dashboard/activity-indices';

interface InicioTabProps {
  bundle: ForecastBundle | null;
  air: AirQualityBundle | null;
  alerts: WeatherAlert[];
  nowMs: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  locationName: string;
}

/** Separador Início: hero, sol & lua, alertas, linha horária, gráfico, 7 dias, recomendações e índices. */
export function InicioTab({ bundle, air, alerts, nowMs, loading, error, onRetry, locationName }: InicioTabProps) {
  if (loading || !bundle) {
    if (!loading && error) {
      return (
        <div className="animate-fade-up">
          <ErrorState
            title="Previsão indisponível neste momento"
            message={`${error} O radar e os reportes continuam disponíveis nos respetivos separadores; sem rede, o último snapshot do dispositivo é usado quando existir.`}
            onRetry={onRetry}
          />
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4">
        <TileSkeleton className="h-72 w-full" />
        <TileSkeleton className="h-28 w-full" />
        <TileSkeleton className="h-64 w-full" />
        <TileSkeleton className="h-72 w-full" />
      </div>
    );
  }

  // Entrada escalonada: cada cartão sobe 30 ms depois do anterior —
  // leitura natural de cima para baixo sem atrasar a interação.
  const step = 0.03;
  let i = 0;
  const at = () => step * i++;

  return (
    <div className="animate-fade-up">
      <FadeUp delay={at()}>
        <AlertsBanner alerts={alerts} />
      </FadeUp>
      <FadeUp delay={at()}>
        <WeatherHero bundle={bundle} air={air} alerts={alerts} nowMs={nowMs} locationName={locationName} />
      </FadeUp>
      <FadeUp delay={at()}>
        <SunMoonCard bundle={bundle} nowMs={nowMs} />
      </FadeUp>
      <FadeUp delay={at()}>
        <EmergencyPanel bundle={bundle} alerts={alerts} nowMs={nowMs} />
      </FadeUp>
      <FadeUp delay={at()}>
        <HourlyTimeline bundle={bundle} nowMs={nowMs} />
      </FadeUp>
      <FadeUp delay={at()}>
        <ForecastChart bundle={bundle} nowMs={nowMs} />
      </FadeUp>
      <FadeUp delay={at()}>
        <DailyForecast bundle={bundle} />
      </FadeUp>
      <FadeUp delay={at()}>
        <HistoryCard bundle={bundle} />
      </FadeUp>
      <FadeUp delay={at()}>
        <Recommendations bundle={bundle} air={air} nowMs={nowMs} />
      </FadeUp>
      <FadeUp delay={at()}>
        <ActivityIndices bundle={bundle} nowMs={nowMs} />
      </FadeUp>
    </div>
  );
}
