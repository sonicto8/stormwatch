'use client';

/**
 * Panorama do fim de semana: cartões dedicados a Sábado e Domingo com a
 * melhor escolha para atividades ao ar livre. A maioria dos planos semanais
 * concentra-se no fim de semana — avaliar esses dois dias de forma direta
 * evita percorrer os 7 dias do resumo diário.
 */
import { CalendarHeart, CloudRain, Sparkles, Sun, Wind } from 'lucide-react';
import type { DailyPoint } from '@/lib/types';
import { Meteocon } from '@/components/meteocons/meteocon';
import { formatShortDayLabel, formatTemp, formatWeekday } from '@/lib/format';
import { useProfileContext } from '@/hooks/profile-context';
import { FadeUp } from '@/components/shared/ui';

interface WeekendPick {
  date: string;
  label: string;
  day: DailyPoint | null;
  /** 0–100: qualidade do dia para estar lá fora (sem chuva, sol, vento calmo). */
  score: number | null;
  reason: string;
}

/**
 * Pontuação determinística do dia (sem fonte externa nova): precipitação
 * prevista, probabilidade máxima, vento e cobertura de nuvens pesam numa
 * combinação simples e explicável em português.
 */
function scoreDay(day: DailyPoint): { score: number; reason: string } {
  let score = 100;
  const reasons: string[] = [];

  if (day.precipitationSum >= 5) {
    score -= 45;
    reasons.push(`${day.precipitationSum.toFixed(1)} mm de chuva previstos`);
  } else if (day.precipitationSum >= 1) {
    score -= 25;
    reasons.push(`${day.precipitationSum.toFixed(1)} mm de chuva`);
  } else if (day.precipitationSum > 0) {
    score -= 8;
    reasons.push('possibilidade de chuva fraca');
  }
  if (day.precipitationProbabilityMax !== null && day.precipitationProbabilityMax >= 60) {
    score -= 15;
    reasons.push(`${day.precipitationProbabilityMax}% probabilidade de chuva`);
  }
  if (day.windSpeedMax !== null && day.windSpeedMax >= 40) {
    score -= 20;
    reasons.push(`vento até ${Math.round(day.windSpeedMax)} km/h`);
  } else if (day.windSpeedMax !== null && day.windSpeedMax >= 25) {
    score -= 8;
    reasons.push(`vento moderado (${Math.round(day.windSpeedMax)} km/h)`);
  }
  if (day.cloudCoverMean !== null && day.cloudCoverMean <= 30) {
    score += 5;
    reasons.push('céu maioritariamente limpo');
  }
  if (day.uvIndexMax !== null && day.uvIndexMax >= 8) {
    reasons.push('UV elevado — proteção solar recomendada');
  }
  const reason = reasons.length > 0 ? reasons.join(' · ') : 'Dia calmo, sem contratempos relevantes.';
  return { score: Math.max(0, Math.min(100, score)), reason };
}

/** Encontra o próximo sábado e domingo nos próximos 7 dias (datas ISO locais). */
export function pickWeekend(days: DailyPoint[]): WeekendPick[] {
  const picks: WeekendPick[] = [];
  for (const day of days.slice(0, 7)) {
    // date é «YYYY-MM-DD» local; getUTCDay sobre Date UTC do meio-dia evita desvios de fuso.
    const midday = new Date(`${day.date}T12:00:00Z`);
    const weekday = midday.getUTCDay(); // 0 domingo, 6 sábado
    if (weekday !== 0 && weekday !== 6) continue;
    const { score, reason } = scoreDay(day);
    picks.push({
      date: day.date,
      label: formatShortDayLabel(day.date),
      day,
      score,
      reason,
    });
  }
  return picks;
}

function toneOf(score: number | null): { chip: string; bar: string; text: string } {
  if (score === null) return { chip: 'bg-blue/6 text-atmos', bar: 'bg-blue/20', text: 'text-atmos' };
  if (score >= 75) return { chip: 'bg-signal/10 text-signal', bar: 'bg-signal', text: 'text-signal' };
  if (score >= 45) return { chip: 'bg-amber/10 text-amber', bar: 'bg-amber', text: 'text-amber' };
  return { chip: 'bg-critical/10 text-critical', bar: 'bg-critical', text: 'text-critical' };
}

function scoreLabel(score: number | null): string {
  if (score === null) return 'Sem dados suficientes';
  if (score >= 75) return 'Excelente para estar lá fora';
  if (score >= 45) return 'Razoável com precauções';
  return 'Melhor ficar em casa';
}

function WeekendCard({ pick, best }: { pick: WeekendPick; best: boolean }) {
  const { profile } = useProfileContext();
  const tone = toneOf(pick.score);
  const day = pick.day;
  const weekdayLong = formatWeekday(day?.date ?? pick.date, 'long');

  return (
    <article className={`rounded-xl p-4 ${best ? 'bg-cyan/8 ring-1 ring-cyan/25' : 'bg-blue/4'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Meteocon code={day?.meteocon ?? 'overcast'} size={40} animated={false} />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold leading-tight capitalize">{weekdayLong}</p>
            <p className="text-[11px] text-atmos">{pick.label} · {day ? day.weatherLabel.toLowerCase() : '—'}</p>
          </div>
        </div>
        {best && (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-cyan/15 px-2.5 py-1 text-[10px] font-semibold text-cyan">
            <Sparkles className="size-3" /> Melhor escolha
          </span>
        )}
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="font-display text-xl font-bold">{day ? formatTemp(day.tempMax, profile.temperatureUnit) : '—'}</span>
        <span className="text-sm text-atmos">{day ? formatTemp(day.tempMin, profile.temperatureUnit) : '—'}</span>
        <span className="ml-auto flex items-center gap-1 text-[11px] text-cyan">
          <CloudRain className="size-3" />
          {day?.precipitationProbabilityMax !== null && day ? `${day.precipitationProbabilityMax}%` : '—'}
        </span>
      </div>

      {/* Barra de qualidade do dia */}
      <div className="mt-3" role="img" aria-label={`Qualidade do dia: ${scoreLabel(pick.score)} (${pick.score !== null ? `${pick.score} de 100` : 'sem pontuação'})`}>
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${tone.text}`}>{scoreLabel(pick.score)}</span>
          {pick.score !== null && <span className="text-[10px] text-atmos tabular-nums">{pick.score}/100</span>}
        </div>
        <div className="h-1.5 w-full rounded-full bg-blue/12 overflow-hidden">
          <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${pick.score ?? 0}%` }} />
        </div>
      </div>

      <p className="mt-2.5 text-[11px] leading-relaxed text-foreground/75">{pick.reason}</p>

      {day && (
        <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-atmos">
          <span className="inline-flex items-center gap-1"><Sun className="size-3 text-amber" /> UV {day.uvIndexMax !== null ? day.uvIndexMax.toFixed(1) : '—'}</span>
          <span className="inline-flex items-center gap-1"><Wind className="size-3" /> máx. {day.windSpeedMax !== null ? `${Math.round(day.windSpeedMax)} km/h` : '—'}</span>
          <span>{day.precipitationSum.toFixed(1)} mm</span>
        </div>
      )}
    </article>
  );
}

export function WeekendOutlook({ daily }: { daily: DailyPoint[] }) {
  const picks = pickWeekend(daily);
  if (picks.length === 0) return null;

  const withScore = picks.filter((p) => p.score !== null) as Array<WeekendPick & { score: number }>;
  const bestDate = withScore.length > 0 ? withScore.reduce((a, b) => (b.score > a.score ? b : a)).date : null;

  return (
    <FadeUp>
      <section className="glass rounded-xl p-4" aria-label="Panorama do fim de semana">
        <h2 className="flex items-center gap-2 font-display text-sm font-semibold tracking-wide px-1 mb-1">
          <CalendarHeart className="size-4 text-violet" /> Fim de semana
        </h2>
        <p className="text-[11px] leading-relaxed text-foreground/70 px-1 mb-3">
          Avaliação direta de sábado e domingo nos próximos 7 dias: chuva prevista, vento e sol combinados numa nota
          de qualidade para planos ao ar livre.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {picks.map((pick) => (
            <WeekendCard key={pick.date} pick={pick} best={pick.date === bestDate} />
          ))}
        </div>
      </section>
    </FadeUp>
  );
}
