'use client';

/**
 * Cartão «Sol & Lua» — arco solar do dia atual com a posição do sol e a fase
 * da lua calculada localmente (motor moon-sun, determinístico). Utilidade
 * prática para Portugal: planeamento de atividades ao ar livre, pesca,
 * proteção solar e consciência da duração do dia.
 */
import { Sunrise, Sunset, MoonStar } from 'lucide-react';
import type { ForecastBundle } from '@/lib/types';
import { computeSunMoonInfo, moonLitPath } from '@/lib/engines/moon-sun';
import { formatTime } from '@/lib/format';

/** Arco solar: geometria fixa do viewBox 200×112. */
const ARC = { cx: 100, cy: 100, r: 84 };

function sunArcPoint(progress: number): { x: number; y: number } {
  const theta = Math.PI - Math.PI * progress;
  return {
    x: ARC.cx + ARC.r * Math.cos(theta),
    y: ARC.cy - ARC.r * Math.sin(theta),
  };
}

function MoonDisc({ cycleFraction, size = 56 }: { cycleFraction: number; size?: number }) {
  const r = 21;
  const cx = 26;
  const cy = 26;
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" role="img" aria-hidden="true">
      <defs>
        <linearGradient id="sw-moon-lit" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-amber)" />
          <stop offset="100%" stopColor="var(--color-amber)" stopOpacity="0.72" />
        </linearGradient>
      </defs>
      <circle cx={cx} cy={cy} r={r} className="fill-blue/10" />
      <circle cx={cx} cy={cy} r={r} className="fill-none stroke-blue/15" strokeWidth="1" />
      <path d={moonLitPath(cycleFraction, cx, cy, r)} fill="url(#sw-moon-lit)" />
    </svg>
  );
}

export function SunMoonCard({ bundle, nowMs }: { bundle: ForecastBundle; nowMs: number }) {
  const info = computeSunMoonInfo(bundle, nowMs);
  const { sun, moon, isSunUp } = info;

  if (!sun.sunriseIso || !sun.sunsetIso || sun.daylightMinutes === null) return null;

  const progress = sun.progress ?? 0;
  const pos = sunArcPoint(progress);
  const daylightH = Math.floor(sun.daylightMinutes / 60);
  const daylightM = sun.daylightMinutes % 60;
  const delta = sun.daylightDeltaMinutes;
  const moonPct = moon ? Math.round(moon.illumination * 100) : null;

  return (
    <section aria-label="Sol e lua" className="glass rounded-xl p-4 mb-4">
      <h2 className="flex items-center gap-2 font-display text-sm font-semibold tracking-wide px-1 mb-3">
        <MoonStar className="size-4 text-amber" /> Sol &amp; Lua
      </h2>

      <div className="flex flex-col sm:flex-row gap-4">
        {/* Arco solar */}
        <div className="flex-1 min-w-0">
          <svg viewBox="0 0 200 112" className="w-full max-w-[320px] mx-auto" role="img"
            aria-label={`Sol a ${Math.round(progress * 100)}% do percurso entre o nascer e o pôr`}>
            <path
              d={`M ${ARC.cx - ARC.r} ${ARC.cy} A ${ARC.r} ${ARC.r} 0 0 1 ${ARC.cx + ARC.r} ${ARC.cy}`}
              className="fill-none stroke-blue/20"
              strokeWidth="2"
              strokeDasharray="4 5"
              strokeLinecap="round"
            />
            <line x1="6" y1={ARC.cy} x2="194" y2={ARC.cy} className="stroke-blue/30" strokeWidth="1.5" strokeLinecap="round" />
            {/* Percorrido quando o sol está acima do horizonte */}
            {isSunUp && (
              <path
                d={`M ${ARC.cx - ARC.r} ${ARC.cy} A ${ARC.r} ${ARC.r} 0 0 1 ${pos.x} ${pos.y}`}
                className="fill-none stroke-amber/60"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}
            <circle
              cx={pos.x}
              cy={pos.y}
              r={isSunUp ? 7 : 5}
              className={isSunUp ? 'fill-amber' : 'fill-atmos/40'}
            />
            {isSunUp && <circle cx={pos.x} cy={pos.y} r={11} className="fill-amber/20" />}
          </svg>
          <div className="flex items-center justify-between gap-2 -mt-2 px-1 text-xs text-atmos">
            <span className="flex items-center gap-1"><Sunrise className="size-3.5 text-amber" /> {formatTime(sun.sunriseIso)}</span>
            <span className="flex items-center gap-1"><Sunset className="size-3.5 text-violet" /> {formatTime(sun.sunsetIso)}</span>
          </div>
          <p className="mt-1.5 px-1 text-center text-xs text-foreground/80">
            Dia com <span className="font-semibold">{daylightH} h {daylightM.toString().padStart(2, '0')} min</span> de luz solar
          </p>
        </div>

        {/* Fase da lua */}
        <div className="sm:w-52 shrink-0 rounded-xl bg-blue/4 px-4 py-3.5 flex items-center gap-4">
          {moon && <MoonDisc cycleFraction={moon.cycleFraction} />}
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-atmos">Fase da lua</p>
            <p className="font-display text-sm font-semibold mt-0.5">{moon?.phaseLabel}</p>
            {moonPct !== null && (
              <p className="mt-0.5 text-xs text-atmos">
                {moonPct}% iluminada · ciclo {moon!.ageDays.toFixed(1)} dias
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Variação da duração do dia face a ontem */}
      {delta !== null && delta !== 0 && (
        <p className="mt-3 mx-1 rounded-lg bg-blue/4 px-3.5 py-2 text-[11px] text-atmos">
          {delta > 0
            ? `O dia de hoje dura ${delta} min mais do que o de ontem — a luz solar está a aumentar.`
            : `O dia de hoje dura ${Math.abs(delta)} min menos do que o de ontem — a luz solar está a diminuir.`}
        </p>
      )}
    </section>
  );
}
