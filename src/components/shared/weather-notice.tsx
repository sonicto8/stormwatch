'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { CloudDownload, X } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Tempo que o aviso fica visível antes de se esconder sozinho. */
const AUTO_HIDE_MS = 20_000;

interface WeatherNoticeBannerProps {
  /** Texto informativo da API (null = sem aviso). */
  notice: string | null;
}

/**
 * Aviso informativo (tom de estado, não de erro) para dados servidos da
 * cache após falha temporária da fonte externa. Fecha com o botão X,
 * esconde-se sozinho ao fim de 20 s e volta a aparecer apenas quando o
 * texto muda — sem competir com os dados meteorológicos.
 *
 * Visibilidade derivada por comparação de textos: um novo aviso reaparece
 * automaticamente porque os registos de fecho referem o texto anterior.
 */
export function WeatherNoticeBanner({ notice }: WeatherNoticeBannerProps) {
  // Texto fechado pelo utilizador (botão X).
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  // Texto auto-escondido ao fim de 20 s.
  const [autoHiddenFor, setAutoHiddenFor] = useState<string | null>(null);

  // Temporizador de auto-esconder por texto de aviso (setState apenas no
  // callback assíncrono, nunca no corpo do efeito).
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setAutoHiddenFor(notice), AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const visible = Boolean(notice) && notice !== dismissedFor && notice !== autoHiddenFor;

  return (
    <AnimatePresence>
      {notice && visible && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          role="status"
          className="mx-3 lg:mx-0 mt-2 flex items-start gap-2 rounded-md border-l-[3px] border-l-amber bg-amber/8 px-3 py-2 text-[11px] text-amber"
        >
          <CloudDownload className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">{notice}</p>
          <button
            type="button"
            onClick={() => setDismissedFor(notice)}
            className="shrink-0 rounded-sm p-0.5 text-amber/70 transition-colors hover:bg-amber/15 hover:text-amber"
            aria-label="Fechar aviso"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
