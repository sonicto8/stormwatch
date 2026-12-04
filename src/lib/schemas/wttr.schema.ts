/**
 * Schemas Zod da resposta j1 do wttr.in (fonte alternativa da previsão).
 * O wttr.devolve números como cadeias — tudo chega como string e é
 * convertido (com validação) no adaptador, nunca assumido.
 */
import { z } from 'zod';

/** Período de 3 em 3 horas (8 por dia). */
export const wttrHourSchema = z.object({
  /** «0», «300», … «2100» (HHMM sem zeros à esquerda, como cadeia). */
  time: z.string(),
  tempC: z.string(),
  FeelsLikeC: z.string(),
  humidity: z.string(),
  precipMM: z.string(),
  /** Probabilidade de chuva em % (0–100). */
  chanceofrain: z.string(),
  /** Código WWO (113, 116, …), não WMO — convertido no adaptador. */
  weatherCode: z.string(),
  cloudcover: z.string(),
  /** Visibilidade horizontal em km. */
  visibility: z.string(),
  windspeedKmph: z.string(),
  WindGustKmph: z.string(),
  winddirDegree: z.string(),
  uvIndex: z.string(),
});

/** Astronomia do dia (nascer/pôr do sol e da lua). */
export const wttrAstronomySchema = z.object({
  /** «07:38 AM» — hora local do local. */
  sunrise: z.string(),
  sunset: z.string(),
  moonrise: z.string(),
  moonset: z.string(),
  moon_phase: z.string(),
  moon_illumination: z.string(),
});

/** Dia da previsão (3 dias no total). */
export const wttrDaySchema = z.object({
  /** «YYYY-MM-DD» na data local do local. */
  date: z.string(),
  maxtempC: z.string(),
  mintempC: z.string(),
  hourly: z.array(wttrHourSchema),
  astronomy: z.array(wttrAstronomySchema),
  uvIndex: z.string().optional(),
});

/** Condições atuais observadas. */
export const wttrCurrentSchema = z.object({
  temp_C: z.string(),
  FeelsLikeC: z.string(),
  humidity: z.string(),
  cloudcover: z.string(),
  precipMM: z.string(),
  pressure: z.string(),
  weatherCode: z.string(),
  windspeedKmph: z.string(),
  /** Nem toda a observação inclui rajadas — o adaptador trata como 0. */
  WindGustKmph: z.string().optional(),
  winddirDegree: z.string(),
  uvIndex: z.string(),
  /** Visibilidade em km. */
  visibility: z.string(),
  /** «06:00 PM» — hora local do local. */
  observation_time: z.string(),
});

/** Envelope raiz do formato j1. */
export const wttrResponseSchema = z.object({
  current_condition: z.array(wttrCurrentSchema).min(1),
  weather: z.array(wttrDaySchema).min(1),
});

export type WttrResponse = z.infer<typeof wttrResponseSchema>;
