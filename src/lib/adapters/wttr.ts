/**
 * Adaptador wttr.in — fonte alternativa da previsão.
 *
 * Usado quando a fonte principal (Open-Meteo) está indisponível — limite
 * diário atingido (HTTP 429), sobrecarga ou falha. Devolve dados reais e
 * atuais com menos detalhe: 3 dias (vs. 7), sem histórico, sem passo de
 * 15 minutos. O contrato interno (ForecastBundle) mantém-se igual, por isso
 * a interface funciona normalmente e os motores degradam-se sozinhos
 * (minutely15 e historyDaily vazios → «dados insuficientes» nos cartões).
 *
 * Conversões principais:
 * - códigos WWO (113, 116, …) → códigos WMO 4677 usados internamente;
 * - horas «300» → «03:00»; tempos em hora local do local (confirmado
 *   empiricamente com Lisboa UTC+0 e Ponta Delgada UTC−1);
 * - dia/noite calculado contra o nascer/pôr do sol real de cada dia;
 * - visibilidade km → m; vento km/h e temperaturas °C já coincidem com as
 *   unidades por omissão do Open-Meteo.
 */
import {
  wttrResponseSchema,
  type WttrResponse,
} from '@/lib/schemas/wttr.schema';
import type {
  CurrentWeather,
  DailyPoint,
  ForecastBundle,
  HourlyPoint,
  MeteoconKey,
} from '@/lib/types';
import { weatherLabel, weatherMeteocon, weatherGroup } from '@/lib/weather-codes';

/* ───────────────────────── códigos WWO → WMO ───────────────────────── */

/**
 * Códigos de tempo do World Weather Online (usados pelo wttr.in) para os
 * códigos WMO 4677 da aplicação. Código WWO desconhecido → 3 (encoberto),
 * a escolha mais conservadora para uma previsão.
 */
const WWO_TO_WMO: Record<number, number> = {
  113: 0, // Sol / céu limpo
  116: 2, // Parcialmente nublado
  119: 3, // Nublado
  122: 3, // Encoberto
  143: 45, // Névoa
  176: 80, // Chuva possível nas vizinhanças → aguaceiros fracos
  179: 71, // Neve possível nas vizinhanças
  182: 68, // Chuva com neve possível
  185: 66, // Chuvisco gelado possível
  200: 95, // Trovoada nas vizinhanças
  227: 71, // Neve ao vento
  230: 75, // Nevasca
  248: 48, // Névoa gelada
  260: 48, // Névoa gelada densa
  263: 51, // Chuvisco fraco
  266: 51, // Chuvisco fraco
  281: 56, // Chuvisco gelado
  283: 61, // Chuva fraca
  286: 63, // Chuva moderada
  293: 61, // Chuva fraca
  296: 63, // Chuva moderada
  299: 65, // Chuva forte
  302: 63, // Chuva moderada
  305: 65, // Chuva forte
  308: 65, // Chuva intensa
  311: 66, // Chuva gelada fraca
  314: 67, // Chuva gelada forte
  317: 68, // Chuva com neve fraca
  320: 68, // Chuva com neve forte
  323: 71, // Neve fraca
  326: 71, // Neve fraca
  329: 73, // Neve moderada
  332: 73, // Neve moderada
  335: 75, // Neve forte
  338: 75, // Neve intensa
  350: 68, // Grãos de gelo
  353: 80, // Aguaceiros fracos
  356: 81, // Aguaceiros moderados
  359: 82, // Aguaceiros violentos
  362: 68, // Aguaceiros com neve fracos
  365: 68, // Aguaceiros com neve fortes
  368: 85, // Aguaceiros de neve fracos
  371: 86, // Aguaceiros de neve fortes
  374: 68, // Aguaceiros de grãos de gelo fracos
  377: 68, // Aguaceiros de grãos de gelo moderados
  386: 95, // Aguaceiros fracos com trovoada
  389: 96, // Aguaceiros fortes com trovoada
  392: 95, // Neve com trovoada
  395: 96, // Neve forte com trovoada
};

/** Ordem de severidade dos grupos, para escolher o código dominante do dia. */
const GROUP_SEVERITY: Array<ReturnType<typeof weatherGroup>> = [
  'clear',
  'partly',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'heavy-rain',
  'freezing',
  'snow',
  'thunder',
];

export function wmoCode(wwCode: number): number {
  return WWO_TO_WMO[wwCode] ?? 3;
}

/* ───────────────────────── conversões de tempo ───────────────────────── */

/** Analisa «38,7» devolvendo número finito ou null. */
function numOrNull(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

/** Analisa «38,7» devolvendo número finito ou 0 (campos obrigatórios do contrato). */
function num(raw: string | undefined): number {
  return numOrNull(raw) ?? 0;
}

/** «07:38 AM» → minutos desde a meia-noite (388); null se ilegível. */
export function parse12hClock(raw: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*$/i.exec(raw);
  if (!m) return null;
  let hours = Number.parseInt(m[1], 10);
  const minutes = Number.parseInt(m[2], 10);
  const suffix = m[3].toUpperCase();
  if (suffix === 'AM') {
    if (hours === 12) hours = 0;
  } else if (hours !== 12) {
    hours += 12;
  }
  return hours * 60 + minutes;
}

/** «300» → «03:00» (HHMM do wttr.in). */
export function hhmmFromWttr(raw: string): string {
  const t = Number.parseInt(raw, 10);
  if (!Number.isFinite(t)) return '00:00';
  const hours = Math.floor(t / 100);
  const minutes = t % 100;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

/** Minutos desde a meia-noite para «HH:MM». */
function minutesToClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

/** Dia ou noite, dados o nascer e o pôr (em minutos) e o instante (em minutos). */
function isDaylight(nowMin: number, riseMin: number | null, setMin: number | null): boolean {
  if (riseMin === null || setMin === null) return true;
  return nowMin >= riseMin && nowMin < setMin;
}

/** Código WMO dominante do dia: mais frequente, com empate resolvido pela severidade. */
function dominantCode(codes: number[]): number {
  if (codes.length === 0) return 3;
  const counts = new Map<number, number>();
  for (const c of codes) counts.set(c, (counts.get(c) ?? 0) + 1);
  let best = codes[0];
  for (const [code, count] of counts) {
    if (count > (counts.get(best) ?? 0)) {
      best = code;
      continue;
    }
    if (count === (counts.get(best) ?? 0)) {
      const gNew = GROUP_SEVERITY.indexOf(weatherGroup(code));
      const gBest = GROUP_SEVERITY.indexOf(weatherGroup(best));
      if (gNew > gBest) best = code;
    }
  }
  return best;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/* ───────────────────────────── previsão ───────────────────────────── */

/**
 * Converte a resposta j1 do wttr.in no ForecastBundle interno. Lança quando
 * a resposta não é válida (schema Zod) — quem chama decide o passo seguinte
 * (cache ou erro).
 */
export function adaptWttrForecast(
  raw: unknown,
  lat: number,
  lon: number,
  fetchedAt: number,
): ForecastBundle {
  const data: WttrResponse = wttrResponseSchema.parse(raw);

  const cur = data.current_condition[0];
  const today = data.weather[0];
  const astro = today.astronomy[0];

  /* Condições atuais: instante de observação em hora local do local. */
  const riseNow = parse12hClock(astro?.sunrise ?? '');
  const setNow = parse12hClock(astro?.sunset ?? '');
  const obsMin = parse12hClock(cur.observation_time) ?? 0;
  const isDayNow = isDaylight(obsMin, riseNow, setNow);
  const currentCode = wmoCode(num(cur.weatherCode));

  const current: CurrentWeather = {
    time: `${today.date}T${minutesToClock(obsMin)}`,
    temperature: num(cur.temp_C),
    apparentTemperature: num(cur.FeelsLikeC),
    humidity: numOrNull(cur.humidity),
    isDay: isDayNow,
    precipitation: num(cur.precipMM),
    weatherCode: currentCode,
    weatherLabel: weatherLabel(currentCode),
    meteocon: weatherMeteocon(currentCode, isDayNow),
    cloudCover: numOrNull(cur.cloudcover),
    pressureMsl: numOrNull(cur.pressure),
    visibility: numOrNull(cur.visibility) === null ? null : num(cur.visibility) * 1000,
    windSpeed: num(cur.windspeedKmph),
    windDirection: numOrNull(cur.winddirDegree),
    windGusts: num(cur.WindGustKmph),
    uvIndex: numOrNull(cur.uvIndex),
  };

  /* Horas: 3 dias × 8 períodos de 3 h, em hora local do local. */
  const hourly: HourlyPoint[] = [];
  for (const day of data.weather) {
    const rise = parse12hClock(day.astronomy[0]?.sunrise ?? '');
    const set = parse12hClock(day.astronomy[0]?.sunset ?? '');
    for (const h of day.hourly) {
      const hourMin = (() => {
        const t = Number.parseInt(h.time, 10);
        return Number.isFinite(t) ? Math.floor(t / 100) * 60 + (t % 100) : 0;
      })();
      const isDay = isDaylight(hourMin, rise, set);
      const code = wmoCode(num(h.weatherCode));
      hourly.push({
        time: `${day.date}T${hhmmFromWttr(h.time)}`,
        temperature: num(h.tempC),
        apparentTemperature: num(h.FeelsLikeC),
        precipitationProbability: numOrNull(h.chanceofrain),
        precipitation: num(h.precipMM),
        weatherCode: code,
        weatherLabel: weatherLabel(code),
        meteocon: weatherMeteocon(code, isDay),
        humidity: numOrNull(h.humidity),
        visibility: numOrNull(h.visibility) === null ? null : num(h.visibility) * 1000,
        windSpeed: num(h.windspeedKmph),
        windGusts: num(h.WindGustKmph),
        cloudCover: numOrNull(h.cloudcover),
        uvIndex: numOrNull(h.uvIndex),
        isDay,
      });
    }
  }

  /* Dias: agregações sobre os períodos de 3 h. */
  const daily: DailyPoint[] = data.weather.map((day) => {
    const hours = day.hourly;
    const codes = hours.map((h) => wmoCode(num(h.weatherCode)));
    const code = dominantCode(codes);
    const rise = parse12hClock(day.astronomy[0]?.sunrise ?? '');
    const set = parse12hClock(day.astronomy[0]?.sunset ?? '');
    const feels = hours.map((h) => num(h.FeelsLikeC));
    const temps = hours.map((h) => num(h.tempC));
    return {
      date: day.date,
      weatherCode: code,
      weatherLabel: weatherLabel(code),
      meteocon: weatherMeteocon(code, true),
      tempMax: num(day.maxtempC),
      tempMin: num(day.mintempC),
      tempMean: temps.length > 0 ? Math.round(mean(temps) * 10) / 10 : null,
      apparentMax: feels.length > 0 ? Math.max(...feels) : null,
      apparentMin: feels.length > 0 ? Math.min(...feels) : null,
      precipitationSum:
        Math.round(hours.reduce((a, h) => a + num(h.precipMM), 0) * 100) / 100,
      precipitationHours: hours.filter((h) => num(h.precipMM) > 0).length * 3,
      precipitationProbabilityMax: (() => {
        const probs = hours.map((h) => numOrNull(h.chanceofrain)).filter((p): p is number => p !== null);
        return probs.length > 0 ? Math.max(...probs) : null;
      })(),
      windSpeedMax: (() => {
        const speeds = hours.map((h) => num(h.windspeedKmph));
        return speeds.length > 0 ? Math.max(...speeds) : null;
      })(),
      windSpeedMean: hours.length > 0 ? Math.round(mean(hours.map((h) => num(h.windspeedKmph))) * 10) / 10 : null,
      windGustsMax: (() => {
        const gusts = hours.map((h) => num(h.WindGustKmph));
        return gusts.length > 0 ? Math.max(...gusts) : null;
      })(),
      humidityMean: hours.length > 0 ? Math.round(mean(hours.map((h) => num(h.humidity))) * 10) / 10 : null,
      cloudCoverMean: hours.length > 0 ? Math.round(mean(hours.map((h) => num(h.cloudcover))) * 10) / 10 : null,
      uvIndexMax: (() => {
        const uvs = hours.map((h) => numOrNull(h.uvIndex)).filter((p): p is number => p !== null);
        return uvs.length > 0 ? Math.max(...uvs) : null;
      })(),
      sunrise: rise === null ? null : `${day.date}T${minutesToClock(rise)}`,
      sunset: set === null ? null : `${day.date}T${minutesToClock(set)}`,
    };
  });

  return {
    latitude: lat,
    longitude: lon,
    elevation: null,
    timezone: 'auto',
    current,
    hourly,
    minutely15: [],
    daily,
    historyDaily: [],
    fetchedAt,
    source: 'network',
  };
}

/* ───────────────────── corrente para grelha/favoritas ───────────────────── */

/** Condições atuais compactas (mesmos campos que a grelha e as favoritas usam). */
export interface WttrCurrentPoint {
  temperature: number;
  weatherCode: number;
  weatherLabel: string;
  meteocon: MeteoconKey;
  cloudCover: number | null;
  windSpeed: number;
  windDirection: number | null;
  windGusts: number;
  isDay: boolean;
}

/**
 * Condições atuais do wttr.in para os selos da grelha e das favoritas.
 * Lança quando a resposta não é válida.
 */
export function adaptWttrCurrent(raw: unknown): WttrCurrentPoint {
  const data: WttrResponse = wttrResponseSchema.parse(raw);
  const cur = data.current_condition[0];
  const astro = data.weather[0]?.astronomy[0];
  const rise = parse12hClock(astro?.sunrise ?? '');
  const set = parse12hClock(astro?.sunset ?? '');
  const obsMin = parse12hClock(cur.observation_time) ?? 0;
  const isDay = isDaylight(obsMin, rise, set);
  const code = wmoCode(num(cur.weatherCode));
  return {
    temperature: num(cur.temp_C),
    weatherCode: code,
    weatherLabel: weatherLabel(code),
    meteocon: weatherMeteocon(code, isDay),
    cloudCover: numOrNull(cur.cloudcover),
    windSpeed: num(cur.windspeedKmph),
    windDirection: numOrNull(cur.winddirDegree),
    windGusts: num(cur.WindGustKmph),
    isDay,
  };
}
