import { describe, expect, it } from 'vitest';
import {
  adaptWttrForecast,
  adaptWttrCurrent,
  hhmmFromWttr,
  parse12hClock,
  wmoCode,
} from '@/lib/adapters/wttr';

/**
 * Resposta j1 do wttr.in condensada, construída a partir da estrutura real
 * (campos como cadeias, horas «0…2100», astronomia em formato 12 h).
 * Duas horas por dia para manter o teste legível.
 */
const FIXTURE = {
  current_condition: [
    {
      temp_C: '14',
      FeelsLikeC: '13',
      humidity: '72',
      cloudcover: '50',
      precipMM: '0.1',
      pressure: '1015',
      weatherCode: '116',
      windspeedKmph: '18',
      WindGustKmph: '31',
      winddirDegree: '225',
      uvIndex: '3',
      visibility: '10',
      observation_time: '02:30 PM',
    },
  ],
  weather: [
    {
      date: '2026-12-03',
      maxtempC: '15',
      mintempC: '8',
      uvIndex: '3',
      astronomy: [
        { sunrise: '07:38 AM', sunset: '05:15 PM', moonrise: '02:10 AM', moonset: '01:53 PM', moon_phase: 'Waning Crescent', moon_illumination: '32' },
      ],
      hourly: [
        {
          time: '900', tempC: '10', FeelsLikeC: '9', humidity: '80', precipMM: '0.0',
          chanceofrain: '10', weatherCode: '113', cloudcover: '5', visibility: '10',
          windspeedKmph: '12', WindGustKmph: '20', winddirDegree: '200', uvIndex: '1',
        },
        {
          time: '1500', tempC: '15', FeelsLikeC: '14', humidity: '65', precipMM: '0.4',
          chanceofrain: '60', weatherCode: '293', cloudcover: '75', visibility: '9',
          windspeedKmph: '20', WindGustKmph: '36', winddirDegree: '230', uvIndex: '3',
        },
      ],
    },
    {
      date: '2026-12-04',
      maxtempC: '13',
      mintempC: '7',
      astronomy: [
        { sunrise: '07:39 AM', sunset: '05:15 PM', moonrise: '03:10 AM', moonset: '02:20 PM', moon_phase: 'Waning Crescent', moon_illumination: '22' },
      ],
      hourly: [
        {
          time: '300', tempC: '8', FeelsLikeC: '6', humidity: '85', precipMM: '1.2',
          chanceofrain: '90', weatherCode: '302', cloudcover: '95', visibility: '7',
          windspeedKmph: '25', WindGustKmph: '45', winddirDegree: '250', uvIndex: '0',
        },
        {
          time: '1200', tempC: '13', FeelsLikeC: '12', humidity: '70', precipMM: '0.0',
          chanceofrain: '15', weatherCode: '119', cloudcover: '60', visibility: '10',
          windspeedKmph: '15', WindGustKmph: '25', winddirDegree: '240', uvIndex: '1',
        },
      ],
    },
    {
      date: '2026-12-05',
      maxtempC: '16',
      mintempC: '9',
      astronomy: [
        { sunrise: '07:40 AM', sunset: '05:16 PM', moonrise: '04:10 AM', moonset: '02:50 PM', moon_phase: 'Waning Crescent', moon_illumination: '12' },
      ],
      hourly: [
        {
          time: '1200', tempC: '16', FeelsLikeC: '15', humidity: '60', precipMM: '0.0',
          chanceofrain: '5', weatherCode: '113', cloudcover: '10', visibility: '12',
          windspeedKmph: '10', WindGustKmph: '18', winddirDegree: '180', uvIndex: '2',
        },
        {
          time: '1800', tempC: '12', FeelsLikeC: '11', humidity: '68', precipMM: '0.0',
          chanceofrain: '5', weatherCode: '116', cloudcover: '35', visibility: '11',
          windspeedKmph: '11', WindGustKmph: '19', winddirDegree: '190', uvIndex: '0',
        },
      ],
    },
  ],
};

describe('wttr — conversões de tempo', () => {
  it('converte HHMM do wttr.in para HH:MM', () => {
    expect(hhmmFromWttr('0')).toBe('00:00');
    expect(hhmmFromWttr('300')).toBe('03:00');
    expect(hhmmFromWttr('900')).toBe('09:00');
    expect(hhmmFromWttr('2100')).toBe('21:00');
  });

  it('analisa relógio de 12 horas para minutos desde a meia-noite', () => {
    expect(parse12hClock('12:00 AM')).toBe(0);
    expect(parse12hClock('07:38 AM')).toBe(7 * 60 + 38);
    expect(parse12hClock('12:00 PM')).toBe(12 * 60);
    expect(parse12hClock('02:30 PM')).toBe(14 * 60 + 30);
    expect(parse12hClock('05:15 PM')).toBe(17 * 60 + 15);
    expect(parse12hClock('sem formato')).toBeNull();
  });
});

describe('wttr — códigos WWO → WMO', () => {
  it('mapeia os códigos principais', () => {
    expect(wmoCode(113)).toBe(0);
    expect(wmoCode(116)).toBe(2);
    expect(wmoCode(122)).toBe(3);
    expect(wmoCode(143)).toBe(45);
    expect(wmoCode(296)).toBe(63);
    expect(wmoCode(359)).toBe(82);
    expect(wmoCode(386)).toBe(95);
    expect(wmoCode(395)).toBe(96);
  });

  it('código desconhecido cai no encoberto (3)', () => {
    expect(wmoCode(999)).toBe(3);
  });
});

describe('wttr — adaptador da previsão', () => {
  const fetchedAt = Date.UTC(2026, 11, 3, 14, 20, 0); // 14:20 UTC ≈ 14:20 Lisboa (inverno)
  const bundle = adaptWttrForecast(FIXTURE, 38.72, -9.14, fetchedAt);

  it('mantém o contrato ForecastBundle', () => {
    expect(bundle.latitude).toBe(38.72);
    expect(bundle.longitude).toBe(-9.14);
    expect(bundle.elevation).toBeNull();
    expect(bundle.timezone).toBe('auto');
    expect(bundle.source).toBe('network');
    expect(bundle.minutely15).toEqual([]);
    expect(bundle.historyDaily).toEqual([]);
    expect(bundle.daily).toHaveLength(3);
    expect(bundle.hourly).toHaveLength(6);
  });

  it('current usa a hora de observação local e o código convertido', () => {
    expect(bundle.current.time).toBe('2026-12-03T14:30');
    expect(bundle.current.temperature).toBe(14);
    expect(bundle.current.apparentTemperature).toBe(13);
    expect(bundle.current.weatherCode).toBe(2);
    expect(bundle.current.weatherLabel).toBe('Parcialmente nublado');
    // 14:30 está entre 07:38 e 17:15 → de dia.
    expect(bundle.current.isDay).toBe(true);
    expect(bundle.current.visibility).toBe(10_000);
    expect(bundle.current.windGusts).toBe(31);
    expect(bundle.current.pressureMsl).toBe(1015);
  });

  it('horas têm formato ISO local e dia/noite corretos', () => {
    const first = bundle.hourly[0];
    expect(first.time).toBe('2026-12-03T09:00');
    expect(first.isDay).toBe(true); // 09:00 dentro de 07:38–17:15
    // 03:00 de 2026-12-04 é antes do nascer (07:39) → noite.
    const night = bundle.hourly.find((h) => h.time === '2026-12-04T03:00');
    expect(night?.isDay).toBe(false);
    expect(night?.meteocon).toBe('rain'); // código 302 → chuva (sem variante noturna)
  });

  it('probabilidade de chuva e precipitação chegam por hora', () => {
    const rain = bundle.hourly.find((h) => h.time === '2026-12-04T03:00');
    expect(rain?.precipitationProbability).toBe(90);
    expect(rain?.precipitation).toBeCloseTo(1.2);
    expect(rain?.weatherCode).toBe(63); // 302 WWO → chuva moderada
  });

  it('dias agregam máximos, mínimos e soma de precipitação', () => {
    const day2 = bundle.daily[1];
    expect(day2.date).toBe('2026-12-04');
    expect(day2.tempMax).toBe(13);
    expect(day2.tempMin).toBe(7);
    expect(day2.precipitationSum).toBeCloseTo(1.2);
    expect(day2.precipitationHours).toBe(3); // 1 período com chuva × 3 h
    expect(day2.precipitationProbabilityMax).toBe(90);
    expect(day2.windGustsMax).toBe(45);
    expect(day2.sunrise).toBe('2026-12-04T07:39');
    expect(day2.sunset).toBe('2026-12-04T17:15');
  });

  it('código dominante do dia escolhe o mais frequente/severo', () => {
    // Dia 0: um período 113 (0) e um 293 (61) — sem repetição; 61 é mais severo que 0.
    expect(bundle.daily[0].weatherCode).toBe(61);
    // Dia 2: um 113 (0) e um 116 (2) — 2 (partly) é mais severo que 0 (clear).
    expect(bundle.daily[2].weatherCode).toBe(2);
  });

  it('rejeita resposta sem dias', () => {
    expect(() =>
      adaptWttrForecast({ current_condition: FIXTURE.current_condition, weather: [] }, 0, 0, fetchedAt),
    ).toThrow();
  });
});

describe('wttr — corrente para grelha/favoritas', () => {
  it('devolve os campos compactos com dia/noite', () => {
    const cur = adaptWttrCurrent(FIXTURE);
    expect(cur.temperature).toBe(14);
    expect(cur.weatherCode).toBe(2);
    expect(cur.isDay).toBe(true);
    expect(cur.cloudCover).toBe(50);
    expect(cur.windDirection).toBe(225);
  });

  it('noite antes do nascer do sol', () => {
    const fixture = JSON.parse(JSON.stringify(FIXTURE)) as typeof FIXTURE;
    fixture.current_condition[0].observation_time = '06:30 AM';
    const cur = adaptWttrCurrent(fixture);
    expect(cur.isDay).toBe(false);
    expect(cur.meteocon).toBe('partly-night');
  });
});
