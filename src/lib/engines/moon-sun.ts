/**
 * Sol & Lua — cálculos astronómicos locais (determinísticos, sem fonte externa).
 *  · Fase da lua: idade lunar pelo ciclo sinódico (referência: lua nova
 *    2000-01-06 18:14 UTC, mês sinódico médio 29,530588853 dias) — erro < 1 dia,
 *    suficiente para contexto visual (pesca, agricultura, noite escura).
 *  · Arco solar: progresso do dia entre o nascer e o pôr devolvidos pelo
 *    Open-Meteo; quando é noite, indica o segmento (antes do nascer / depois
 *    do pôr) e a lua domina o céu.
 * Nunca inventa valores: se a fonte não devolver nascer/pôr, devolve null.
 */
import type { ForecastBundle } from '@/lib/types';
import { parseLocalIso } from '@/lib/format';

/** Mês sinódico médio, em dias. */
const SYNODIC_DAYS = 29.530588853;
/** Lua nova de referência: 2000-01-06 18:14 UTC. */
const REF_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);
const DAY_MS = 86_400_000;

export type MoonPhaseKey =
  | 'new'
  | 'waxing-crescent'
  | 'first-quarter'
  | 'waxing-gibbous'
  | 'full'
  | 'waning-gibbous'
  | 'last-quarter'
  | 'waning-crescent';

export interface MoonInfo {
  /** Fração do ciclo 0..1 (0 = lua nova, 0,5 = lua cheia). */
  cycleFraction: number;
  /** Fração iluminada do disco 0..1. */
  illumination: number;
  /** Idade da lua em dias dentro do ciclo atual. */
  ageDays: number;
  phaseKey: MoonPhaseKey;
  /** Designação oficial em português europeu. */
  phaseLabel: string;
}

export interface SunInfo {
  /** 0..1 entre o nascer e o pôr de hoje. */
  progress: number | null;
  /** Duração do dia de hoje, em minutos. */
  daylightMinutes: number | null;
  /** Variação da duração face a ontem, em minutos (positivo = dia mais longo). */
  daylightDeltaMinutes: number | null;
  sunriseIso: string | null;
  sunsetIso: string | null;
}

export interface SunMoonInfo {
  sun: SunInfo;
  moon: MoonInfo | null;
  /** true quando o sol está acima do horizonte agora. */
  isSunUp: boolean;
}

const PHASE_LABELS: Record<MoonPhaseKey, string> = {
  new: 'Lua nova',
  'waxing-crescent': 'Lua crescente',
  'first-quarter': 'Quarto crescente',
  'waxing-gibbous': 'Gibosa crescente',
  full: 'Lua cheia',
  'waning-gibbous': 'Gibosa minguante',
  'last-quarter': 'Quarto minguante',
  'waning-crescent': 'Lua minguante',
};

function phaseKeyFor(ageDays: number): MoonPhaseKey {
  if (ageDays < 1.84566) return 'new';
  if (ageDays < 5.53699) return 'waxing-crescent';
  if (ageDays < 9.22831) return 'first-quarter';
  if (ageDays < 12.91963) return 'waxing-gibbous';
  if (ageDays < 16.61096) return 'full';
  if (ageDays < 20.30228) return 'waning-gibbous';
  if (ageDays < 23.99361) return 'last-quarter';
  if (ageDays < 27.68493) return 'waning-crescent';
  return 'new';
}

/** Fase da lua para um instante (ms UTC). */
export function computeMoonInfo(atMs: number): MoonInfo {
  const daysSinceRef = (atMs - REF_NEW_MOON_MS) / DAY_MS;
  const ageDays = ((daysSinceRef % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS;
  const cycleFraction = ageDays / SYNODIC_DAYS;
  const illumination = (1 - Math.cos(2 * Math.PI * cycleFraction)) / 2;
  const phaseKey = phaseKeyFor(ageDays);
  return {
    cycleFraction,
    illumination,
    ageDays,
    phaseKey,
    phaseLabel: PHASE_LABELS[phaseKey],
  };
}

function minutesBetween(fromIso: string, toIso: string): number | null {
  const from = parseLocalIso(fromIso).getTime();
  const to = parseLocalIso(toIso).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
  return Math.round((to - from) / 60000);
}

/** Progresso do dia, duração e variação face a ontem, a partir do bundle. */
export function computeSunMoonInfo(bundle: ForecastBundle, nowMs: number): SunMoonInfo {
  const today = bundle.daily[0];
  const yesterday = bundle.historyDaily.length > 0 ? bundle.historyDaily[bundle.historyDaily.length - 1] : null;

  let progress: number | null = null;
  let isSunUp = false;

  if (today?.sunrise && today?.sunset) {
    const riseMs = parseLocalIso(today.sunrise).getTime();
    const setMs = parseLocalIso(today.sunset).getTime();
    if (Number.isFinite(riseMs) && Number.isFinite(setMs) && setMs > riseMs) {
      isSunUp = nowMs >= riseMs && nowMs <= setMs;
      progress = nowMs < riseMs ? 0 : nowMs > setMs ? 1 : (nowMs - riseMs) / (setMs - riseMs);
    }
  }

  const daylightMinutes = today?.sunrise && today?.sunset ? minutesBetween(today.sunrise, today.sunset) : null;
  const yesterdayDaylight =
    yesterday?.sunrise && yesterday?.sunset ? minutesBetween(yesterday.sunrise, yesterday.sunset) : null;
  const daylightDeltaMinutes =
    daylightMinutes !== null && yesterdayDaylight !== null ? daylightMinutes - yesterdayDaylight : null;

  const moon = computeMoonInfo(nowMs);

  return {
    sun: {
      progress,
      daylightMinutes,
      daylightDeltaMinutes,
      sunriseIso: today?.sunrise ?? null,
      sunsetIso: today?.sunset ?? null,
    },
    moon,
    isSunUp,
  };
}

/**
 * Traço SVG da porção iluminada do disco lunar (viewBox centrado em cx,cy).
 * Técnica: semicírculo exterior + arco elíptico do terminador; o semi-eixo
 * horizontal do terminador é R·|cos(2π·fração)| e a direção do arco depende
 * de ser crescente (luz à direita) ou minguante (luz à esquerda).
 */
export function moonLitPath(cycleFraction: number, cx: number, cy: number, r: number): string {
  const cos = Math.cos(2 * Math.PI * cycleFraction);
  const rx = Math.max(0.35, r * Math.abs(cos));
  if (cycleFraction < 0.5) {
    // Crescente: disco iluminado à direita.
    const terminatorSweep = cos < 0 ? 1 : 0;
    return `M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r} A ${rx} ${r} 0 0 ${terminatorSweep} ${cx} ${cy - r} Z`;
  }
  // Minguante: disco iluminado à esquerda.
  const terminatorSweep = cos > 0 ? 1 : 0;
  return `M ${cx} ${cy - r} A ${r} ${r} 0 0 0 ${cx} ${cy + r} A ${rx} ${r} 0 0 ${terminatorSweep} ${cx} ${cy - r} Z`;
}
