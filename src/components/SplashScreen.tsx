import { useEffect, useRef, useState } from 'react';

const SPLASH_DURATION_MS = 5000;
const SENTINELA_LOGO_SRC =
  '/assets/aistudio/47494c18-77e2-4d3c-8269-76ab7163c820_82364f6d.png';
const SPLASH_BG_SRC =
  '/assets/aistudio/9a2244be-6fea-4c97-8546-372cf681fb3f_5f2aad0e.png';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [fadingOut, setFadingOut] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const nextElapsed = Math.min(SPLASH_DURATION_MS, now - start);
      setElapsedMs(nextElapsed);
      if (nextElapsed < SPLASH_DURATION_MS) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, SPLASH_DURATION_MS - 350);

    const doneTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, SPLASH_DURATION_MS);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  const progressPct = Math.min(100, (elapsedMs / SPLASH_DURATION_MS) * 100);
  const remainingSec = Math.max(0, Math.ceil((SPLASH_DURATION_MS - elapsedMs) / 1000));

  return (
    <div
      className={`fixed inset-0 z-50 bg-slate-950 text-white flex flex-col items-center justify-center p-6 overflow-hidden transition-opacity duration-300 ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
      role="status"
      aria-label="Carregando Sentinela Portaria e Frota"
    >
      <img
        src={SPLASH_BG_SRC}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-slate-950/35 via-slate-950/25 to-slate-950/75"
      />

      <div className="relative z-10 w-full max-w-md flex flex-col items-center text-center space-y-8">
        <div className="w-full max-w-[320px] sm:max-w-[370px]">
          <img
            src={SENTINELA_LOGO_SRC}
            alt="Sentinela — Controle de acessos, frota e patrimônio"
            className="w-full h-auto object-contain select-none drop-shadow-[0_20px_40px_rgba(2,6,23,0.75)]"
          />
        </div>

        <div className="w-full max-w-xs space-y-2.5 bg-slate-950/55 backdrop-blur-sm border border-white/10 rounded-xl px-4 py-3">
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-none"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-slate-200 tabular-nums">
            <span>Inicializando sistema de portaria...</span>
            <span className="font-mono">{remainingSec}s</span>
          </div>
        </div>
      </div>
    </div>
  );
}
