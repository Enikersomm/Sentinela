import { useEffect, useRef, useState } from 'react';

const SPLASH_DURATION_MS = 5000;
const SENTINELA_LOGO_SRC =
  '/assets/aistudio/47494c18-77e2-4d3c-8269-76ab7163c820_82364f6d.png';
const VIGIA_VIDEO_SRC =
  '/assets/aistudio/Vigia_Black_Background_Preview_Zawa_88840488.mp4';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [fadingOut, setFadingOut] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, SPLASH_DURATION_MS - 600);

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
      id="splash-screen"
      className={`fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center p-6 transition-opacity duration-700 ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
      role="status"
      aria-label="Carregando Sentinela Portaria"
    >
      <div className="text-center max-w-sm w-full space-y-6">
        {!logoFailed ? (
          <img
            src={SENTINELA_LOGO_SRC}
            alt="Sentinela - Controle de acessos, frota e patrimônio."
            onError={() => setLogoFailed(true)}
            className="w-72 md:w-80 mx-auto select-none"
          />
        ) : (
          <div id="splash-fallback">
            <h1 className="text-4xl font-extrabold text-white tracking-wider">SENTINELA</h1>
            <p className="text-sm font-semibold text-amber-400 mt-1">
              Controle de acessos, frota e patrimônio.
            </p>
          </div>
        )}

        {/* Barra de Carregamento de 5 Segundos com o Vigia + Lanterna */}
        <div className="space-y-2 pt-20 relative">
          {/* Vídeo do Vigia Caminhando (Fundo Preto Mesclado) */}
          <div className="absolute top-0 left-0 w-36 h-20 pointer-events-none animate-vigia-track">
            <video
              src={VIGIA_VIDEO_SRC}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              className="w-full h-full object-contain mix-blend-screen"
            />
          </div>

          {/* Trilha da Barra */}
          <div className="w-full bg-zinc-900 h-2.5 rounded-full overflow-hidden border border-zinc-800 p-0.5 shadow-inner">
            <div className="bg-gradient-to-r from-blue-600 via-blue-400 to-amber-400 h-full rounded-full animate-splash-bar" />
          </div>

          {/* Textos de Status */}
          <div className="flex justify-between items-center text-[11px] text-zinc-400 font-medium tracking-wide">
            <span id="splash-status-text">Realizando ronda inicial...</span>
            <span className="text-amber-400 font-bold">v1.0</span>
          </div>
        </div>
      </div>
    </div>
  );
}
