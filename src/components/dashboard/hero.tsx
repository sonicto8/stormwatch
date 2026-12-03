'use client';

import { useState } from 'react';
import {
  Clock,
  Droplets,
  Gauge,
  Sun,
  Thermometer,
  Wind,
  Zap,
  CloudRain,
  ArrowDown,
  ArrowUp,
  Eye,
  Share2,
  Check,
  TrendingDown,
  TrendingUp,
  Minus,
} from 'lucide-react';
import type { AirQualityBundle, DailyPoint, ForecastBundle, WeatherAlert } from '@/lib/types';
import { Meteocon } from '@/components/meteocons/meteocon';
import { computeRainCountdown } from '@/lib/engines/rain-countdown';
import { buildSmartSummary } from '@/lib/engines/summary';
import { aqiLabel, formatTemp, formatTempValue, formatWind, parseLocalIso, uvLabel, windDirectionLabel } from '@/lib/format';
import { useProfileContext } from '@/hooks/profile-context';
import type { Profile } from '@/lib/schemas/report.schema';

interface HeroProps {
  bundle: ForecastBundle;
  air: AirQualityBundle | null;
  alerts: WeatherAlert[];
  nowMs: number;
  locationName: string;
}

function DetailTile({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Thermometer;
  label: string;
  value: string;
  sub?: string | null;
}) {
  return (
    <div className="rounded-lg bg-blue/4 px-3.5 py-3 min-w-0 transition-colors hover:bg-blue/8">
      <div className="flex items-center gap-1.5 text-atmos">
        <Icon className="size-3.5 shrink-0" />
        <span className="truncate text-[10px] uppercase tracking-[0.14em]">{label}</span>
      </div>
      <p className="mt-1.5 font-display text-lg font-semibold leading-none truncate">{value}</p>
      {sub && <p className="mt-1 truncate text-[11px] text-atmos">{sub}</p>}
    </div>
  );
}

/**
 * Selo de tendência da temperatura: compara a leitura atual com a leitura
 * há cerca de 3 horas (dados reais do histórico horário da própria fonte).
 */
function TempTrend({ bundle, nowMs }: { bundle: ForecastBundle; nowMs: number }) {
  const threeHoursAgo = bundle.hourly.find(
    (h) => {
      const t = parseLocalIso(h.time).getTime();
      return t <= nowMs - 2.5 * 60 * 60000 && t >= nowMs - 3.5 * 60 * 60000;
    },
  );
  if (!threeHoursAgo) return null;
  const delta = bundle.current.temperature - threeHoursAgo.temperature;
  if (Math.abs(delta) < 0.4) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-blue/8 px-2.5 py-1 text-[11px] font-medium text-atmos" title={`Comparado com ${threeHoursAgo.time.slice(11, 16)} (${formatTempValue(threeHoursAgo.temperature, 'celsius')})`}>
        <Minus className="size-3" /> Estável desde {threeHoursAgo.time.slice(11, 16)}
      </span>
    );
  }
  const rising = delta > 0;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
        rising ? 'bg-amber/12 text-amber' : 'bg-blue/10 text-blue'
      }`}
      title={`Comparado com ${threeHoursAgo.time.slice(11, 16)} (${formatTempValue(threeHoursAgo.temperature, 'celsius')})`}
    >
      {rising ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
      {rising ? '+' : ''}{delta.toFixed(1)}° nas últimas 3 h
    </span>
  );
}

/** Bússola de vento: agulha aponta para onde o vento sopra (direção + 180°). */
function WindCompass({ direction }: { direction: number | null }) {
  const rotation = direction !== null ? ((direction + 180) % 360 + 360) % 360 : null;
  return (
    <svg width="44" height="44" viewBox="0 0 40 40" role="img"
      aria-label={direction !== null ? `Vento de ${windDirectionLabel(direction)}, a soprar para ${windDirectionLabel((direction + 180) % 360)}` : 'Direção do vento indisponível'}>
      <circle cx="20" cy="20" r="17" className="fill-blue/6 stroke-blue/20" strokeWidth="1.5" />
      {[0, 90, 180, 270].map((deg) => (
        <line
          key={deg}
          x1="20" y1="4.5" x2="20" y2="8"
          className="stroke-atmos/50"
          strokeWidth="1.5"
          transform={`rotate(${deg} 20 20)`}
        />
      ))}
      {rotation !== null ? (
        <g transform={`rotate(${rotation} 20 20)`}>
          <polygon points="20,8 24,22 20,19 16,22" className="fill-cyan" />
        </g>
      ) : (
        <circle cx="20" cy="20" r="3" className="fill-atmos/50" />
      )}
      <circle cx="20" cy="20" r="1.6" className="fill-atmos" />
    </svg>
  );
}

/** Barras horizontais da precipitação prevista nas próximas 6 horas. */
function RainBars({ bundle, nowMs }: { bundle: ForecastBundle; nowMs: number }) {
  const upcoming = bundle.hourly
    .filter((h) => parseLocalIso(h.time).getTime() >= nowMs - 30 * 60000)
    .slice(0, 6);
  if (upcoming.length === 0) return null;
  const max = Math.max(...upcoming.map((h) => h.precipitation), 0.1);

  return (
    <div className="mt-3" aria-label="Precipitação prevista hora a hora">
      <div className="flex items-end gap-1.5 h-9">
        {upcoming.map((h) => {
          const ratio = h.precipitation / max;
          const wet = h.precipitation >= 0.1;
          return (
            <div key={h.time} className="flex-1 flex flex-col items-center gap-1 min-w-0">
              <div
                className={`w-full rounded-t-sm transition-all ${wet ? 'bg-cyan/70' : 'bg-blue/15'}`}
                style={{ height: `${Math.max(6, ratio * 100)}%` }}
                title={`${h.precipitation.toFixed(1)} mm`}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 mt-1">
        {upcoming.map((h) => (
          <span key={h.time} className="flex-1 text-center text-[9px] text-atmos tabular-nums">
            {h.time.slice(11, 13)}h
          </span>
        ))}
      </div>
    </div>
  );
}

function RainCountdownCard({ bundle, nowMs, profile }: { bundle: ForecastBundle; nowMs: number; profile: Profile }) {
  const cd = computeRainCountdown(bundle, nowMs);
  const tone =
    cd.status === 'raining' || cd.status === 'imminent'
      ? { bg: 'bg-cyan/8', text: 'text-cyan', icon: 'text-cyan' }
      : cd.status === 'clear'
        ? { bg: 'bg-signal/6', text: 'text-signal', icon: 'text-signal' }
        : { bg: 'bg-blue/4', text: 'text-atmos', icon: 'text-atmos' };

  return (
    <div className={`rounded-lg px-4 py-3.5 ${tone.bg}`}>
      <div className="flex items-center gap-2">
        <Clock className={`size-4 ${tone.icon}`} />
        <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-atmos">Contagem decrescente de chuva</span>
      </div>
      <p className={`mt-2 font-display text-base font-semibold ${tone.text}`}>{cd.headline}</p>
      <p className="mt-1 text-xs leading-relaxed text-foreground/80">{cd.detail}</p>
      {cd.status === 'raining' && cd.durationMinutes !== null && (
        <p className="mt-1 text-[11px] text-atmos">Duração prevista: ~{cd.durationMinutes} min</p>
      )}
      <RainBars bundle={bundle} nowMs={nowMs} />
    </div>
  );
}

/**
 * Comparação «hoje vs ontem» para o selo da máxima (histórico real da fonte,
 * past_days=1): devolve «Mín. 12° · ontem máx. 20° (+2)» ou só a mínima.
 */
function todayVsYesterdaySub(today: DailyPoint | null, yesterday: DailyPoint | null, profile: Profile): string | null {
  if (!today) return null;
  if (!yesterday) return `Mínima ${formatTemp(today.tempMin, profile.temperatureUnit)}`;
  const deltaMax = Math.round(today.tempMax - yesterday.tempMax);
  const min = `Mín. ${formatTemp(today.tempMin, profile.temperatureUnit)}`;
  if (Math.abs(deltaMax) === 0) return `${min} · ontem igual`;
  const sign = deltaMax > 0 ? '+' : '';
  const tone = deltaMax > 0 ? 'mais quente' : 'mais fria';
  return `${min} · ${sign}${deltaMax}° que ontem (${tone})`;
}

/** Texto pt-PT para partilha (Web Share API ou clipboard como alternativa). */
function buildShareText(bundle: ForecastBundle, air: AirQualityBundle | null, locationName: string): string {
  const cur = bundle.current;
  const today = bundle.daily[0];
  const lines = [
    `STORMWATCH · ${locationName}`,
    `${formatTempValue(cur.temperature, 'celsius')}, ${cur.weatherLabel.toLowerCase()} (sensação de ${formatTempValue(cur.apparentTemperature, 'celsius')}).`,
  ];
  if (today) {
    lines.push(`Hoje entre ${formatTempValue(today.tempMin, 'celsius')} e ${formatTempValue(today.tempMax, 'celsius')}${today.precipitationProbabilityMax !== null ? `, prob. de chuva ${today.precipitationProbabilityMax}%` : ''}.`);
  }
  lines.push(`Vento ${windDirectionLabel(cur.windDirection)} ${formatWind(cur.windSpeed, 'kmh')} (rajadas ${formatWind(cur.windGusts, 'kmh')}).`);
  if (cur.uvIndex !== null) lines.push(`Índice UV ${cur.uvIndex.toFixed(1)} (${uvLabel(cur.uvIndex)}).`);
  const aqi = air?.europeanAqi;
  if (aqi !== null && aqi !== undefined) {
    const info = aqiLabel(aqi);
    lines.push(`Qualidade do ar: AQI ${Math.round(aqi)} (${info.label}).`);
  }
  return lines.join('\n');
}

function ShareButton({ bundle, air, locationName }: { bundle: ForecastBundle; air: AirQualityBundle | null; locationName: string }) {
  const [state, setState] = useState<'idle' | 'sent' | 'copied'>('idle');

  async function share() {
    const text = buildShareText(bundle, air, locationName);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'STORMWATCH', text });
        setState('sent');
      } else {
        await navigator.clipboard.writeText(text);
        setState('copied');
      }
    } catch {
      // O utilizador cancelou a folha de partilha — sem ação.
      return;
    }
    setTimeout(() => setState('idle'), 2400);
  }

  return (
    <button
      onClick={() => void share()}
      aria-label="Partilhar condições atuais"
      className="inline-flex items-center gap-1.5 rounded-lg bg-blue/6 px-2.5 py-1.5 text-[11px] font-medium text-atmos transition hover:bg-cyan/12 hover:text-cyan min-h-[32px]"
    >
      {state === 'idle' ? <Share2 className="size-3.5" /> : <Check className="size-3.5 text-signal" />}
      {state === 'idle' ? 'Partilhar' : state === 'sent' ? 'Partilhado' : 'Copiado'}
    </button>
  );
}

export function WeatherHero({ bundle, air, alerts, nowMs, locationName }: HeroProps) {
  const { profile } = useProfileContext();
  const cur = bundle.current;
  const today = bundle.daily[0] ?? null;
  // Ontem: último dia do histórico (past_days=1) — comparação real, não estimada.
  const yesterday = bundle.historyDaily[bundle.historyDaily.length - 1] ?? null;
  const summary = buildSmartSummary(bundle, air, computeRainCountdown(bundle, nowMs), alerts);
  const aqi = air?.europeanAqi ?? null;
  const aqiInfo = aqiLabel(aqi);

  return (
    <section aria-label="Condições atuais" className="glass rounded-2xl p-5 sm:p-6 mb-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-atmos">
            {locationName} · Agora
          </p>
          <TempTrend bundle={bundle} nowMs={nowMs} />
        </div>
        <ShareButton bundle={bundle} air={air} locationName={locationName} />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-8 mt-1">
        {/* Temperatura dominante */}
        <div className="flex items-center gap-4">
          <div className="shrink-0">
            <Meteocon code={cur.meteocon} size={96} />
          </div>
          <div>
            <div className="flex items-start gap-1">
              <span className="font-display text-[64px] sm:text-[76px] font-bold leading-none tracking-tight bg-gradient-to-br from-foreground via-foreground/90 to-cyan bg-clip-text text-transparent">
                {formatTemp(cur.temperature, profile.temperatureUnit)}
              </span>
            </div>
            <p className="mt-1.5 text-sm font-medium text-foreground/90">{cur.weatherLabel}</p>
            <p className="text-xs text-atmos mt-0.5">
              Sensação de {formatTempValue(cur.apparentTemperature, profile.temperatureUnit)}
              {yesterday && (
                <span className="text-atmos"> · ontem máx. {formatTemp(yesterday.tempMax, profile.temperatureUnit)}</span>
              )}
            </p>
          </div>
        </div>

        {/* Resumo inteligente */}
        <div className="flex-1 min-w-0 sm:border-l sm:border-blue/8 sm:pl-6">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-atmos mb-1.5">Resumo inteligente</p>
          <p className="text-sm leading-relaxed text-foreground/85">{summary}</p>
        </div>
      </div>

      {/* Contagem decrescente de chuva + barras horárias */}
      <div className="mt-4">
        <RainCountdownCard bundle={bundle} nowMs={nowMs} profile={profile} />
      </div>

      {/* Grelha de detalhes */}
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <DetailTile
          icon={Thermometer}
          label="Máxima hoje"
          value={today ? formatTemp(today.tempMax, profile.temperatureUnit) : '—'}
          sub={todayVsYesterdaySub(today, yesterday, profile)}
        />
        <DetailTile
          icon={Droplets}
          label="Humidade"
          value={cur.humidity !== null ? `${cur.humidity}%` : '—'}
          sub={today?.precipitationProbabilityMax !== null && today ? `${today.precipitationProbabilityMax}% prob. máxima` : null}
        />
        <div className="rounded-lg bg-blue/4 px-3.5 py-3 min-w-0 flex items-center gap-3">
          <WindCompass direction={cur.windDirection} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-atmos">
              <Wind className="size-3.5 shrink-0" />
              <span className="truncate text-[10px] uppercase tracking-[0.14em]">Vento</span>
            </div>
            <p className="mt-1.5 font-display text-lg font-semibold leading-none truncate">
              {formatWind(cur.windSpeed, profile.windUnit)}
            </p>
            <p className="mt-1 truncate text-[11px] text-atmos">
              {windDirectionLabel(cur.windDirection)} · rajadas {formatWind(cur.windGusts, profile.windUnit)}
            </p>
          </div>
        </div>
        <DetailTile
          icon={Sun}
          label="Índice UV"
          value={cur.uvIndex !== null ? cur.uvIndex.toFixed(1) : '—'}
          sub={cur.uvIndex !== null ? uvLabel(cur.uvIndex) : null}
        />
        <DetailTile
          icon={CloudRain}
          label="Precipitação"
          value={`${cur.precipitation.toFixed(1)} mm`}
          sub={today ? `${today.precipitationSum.toFixed(1)} mm hoje` : null}
        />
        <DetailTile
          icon={Gauge}
          label="Pressão"
          value={cur.pressureMsl !== null ? `${Math.round(cur.pressureMsl)} hPa` : '—'}
          sub={cur.pressureMsl !== null ? 'ao nível médio do mar' : null}
        />
        <DetailTile
          icon={Eye}
          label="Visibilidade"
          value={cur.visibility !== null ? (cur.visibility >= 1000 ? `${(cur.visibility / 1000).toFixed(cur.visibility >= 10000 ? 0 : 1)} km` : `${Math.round(cur.visibility)} m`) : '—'}
          sub={cur.visibility !== null ? (cur.visibility >= 10000 ? 'Excelente' : cur.visibility >= 4000 ? 'Boa' : cur.visibility >= 1000 ? 'Moderada' : 'Reduzida') : null}
        />
        <DetailTile
          icon={aqiInfo.tone === 'poor' || aqiInfo.tone === 'very-poor' ? Gauge : Zap}
          label="Qualidade do ar"
          value={aqi !== null ? `AQI ${Math.round(aqi)}` : '—'}
          sub={aqi !== null ? aqiInfo.label : 'Indisponível'}
        />
      </div>
    </section>
  );
}
