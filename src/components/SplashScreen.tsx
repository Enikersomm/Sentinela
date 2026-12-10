import { useEffect, useRef, useState } from 'react';

const SPLASH_DURATION_MS = 5000;
const SENTINELA_LOGO_SRC =
  '/assets/aistudio/47494c18-77e2-4d3c-8269-76ab7163c820_82364f6d.png';
const SPLASH_BG_SRC =
  '/assets/aistudio/9a2244be-6fea-4c97-8546-372cf681fb3f_5f2aad0e.png';
const VIGIA_MASCOT_SRC =
  '/assets/aistudio/fb6fa045-3784-49e3-b2ba-c484265fe60a_789b163e.png';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [fadingOut, setFadingOut] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, SPLASH_DURATION_MS - 350);

    const doneTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, SPLASH_DURATION_MS);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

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

      <div className="relative z-10 w-full max-w-md flex flex-col items-center text-center space-y-6">
        <div className="w-full max-w-[320px] sm:max-w-[370px]">
          <img
            src={SENTINELA_LOGO_SRC}
            alt="Sentinela — Controle de acessos, frota e patrimônio"
            className="w-full h-auto object-contain select-none drop-shadow-[0_20px_40px_rgba(2,6,23,0.75)]"
          />
        </div>

        <div className="w-full max-w-xs sm:max-w-sm bg-slate-950/60 backdrop-blur-sm border border-white/10 rounded-xl px-5 pb-3.5 shadow-xl">
          <div className="space-y-2 pt-14 relative">
            <div className="absolute top-1 left-0 w-16 h-16 pointer-events-none animate-vigia-track">
              <img
                src={VIGIA_MASCOT_SRC}
                alt="Vigia Sentinela"
                className="w-full h-full object-contain animate-vigia-step drop-shadow-md select-none"
              />
            </div>

            <div className="w-full bg-slate-800/90 h-2.5 rounded-full overflow-hidden border border-slate-700/70 p-0.5 shadow-inner">
              <div className="bg-gradient-to-r from-blue-600 via-blue-400 to-amber-500 h-full rounded-full animate-splash-bar" />
            </div>

            <div className="flex justify-between items-center text-[11px] text-slate-400 font-medium tracking-wide">
              <span id="splash-status-text">Iniciando ronda na guarita...</span>
              <span className="text-amber-400 font-bold">v1.0</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
