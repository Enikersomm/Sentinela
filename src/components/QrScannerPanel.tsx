import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Camera, CameraOff, QrCode, Search } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';

interface QrScannerPanelProps {
  onCodeDetected: (code: string) => void;
  loading?: boolean;
}

export function QrScannerPanel({ onCodeDetected, loading = false }: QrScannerPanelProps) {
  const rawId = useId();
  const containerId = `qr-reader-${rawId.replace(/:/g, '')}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  async function stopScanner() {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore cleanup errors on already-stopped streams
      }
    }
    setCameraActive(false);
  }

  async function startScanner() {
    setCameraError(null);
    try {
      await stopScanner();
      const html5Qr = new Html5Qrcode(containerId);
      scannerRef.current = html5Qr;
      await html5Qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          onCodeDetected(decodedText.trim());
          void stopScanner();
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
      setCameraActive(true);
    } catch {
      setCameraActive(false);
      setCameraError(
        'Não foi possível acessar a câmera neste dispositivo. Use o leitor USB ou digite o código abaixo.'
      );
    }
  }

  useEffect(() => {
    return () => {
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        try {
          if (instance.isScanning) {
            void instance.stop().then(() => instance.clear()).catch(() => {});
          } else {
            instance.clear();
          }
        } catch {
          // Ignore unmount cleanup errors
        }
      }
    };
  }, []);

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;
    onCodeDetected(trimmed);
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Leitor de QR Code e consulta rápida
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Escaneie crachás, tags da frota, passes de terceiros ou guias de NF
          </p>
        </div>
        <button
          type="button"
          onClick={() => (cameraActive ? void stopScanner() : void startScanner())}
          className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            cameraActive
              ? 'bg-red-600 hover:bg-red-700 text-white'
              : 'bg-blue-600 hover:bg-blue-700 text-white'
          }`}
        >
          {cameraActive ? (
            <>
              <CameraOff className="w-4 h-4" />
              <span>Desligar Câmera</span>
            </>
          ) : (
            <>
              <Camera className="w-4 h-4" />
              <span>Ler QR com Câmera</span>
            </>
          )}
        </button>
      </div>

      {/* Camera Viewport */}
      <div
        className={`rounded-xl overflow-hidden border border-slate-200 bg-slate-950 transition-all ${
          cameraActive ? 'block' : 'hidden'
        }`}
      >
        <div id={containerId} className="w-full max-w-sm mx-auto" />
      </div>

      {cameraError && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
          {cameraError}
        </div>
      )}

      {/* Manual / USB Barcode Gun Input */}
      <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <QrCode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Código QR, CPF, placa ou NF (ex: FUNC-1001)"
            className="w-full min-h-[44px] pl-10 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !manualCode.trim()}
          className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Search className="w-4 h-4" />
          <span>{loading ? 'Buscando...' : 'Identificar Código'}</span>
        </button>
      </form>

      {/* Quick Test Codes */}
      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500">
        <span>Simular leitura:</span>
        {['FUNC-1003', 'MAQ-2002', 'VIS-4001', 'PEC-3001'].map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => {
              setManualCode(sample);
              onCodeDetected(sample);
            }}
            className="px-2.5 py-1 rounded-md border border-slate-200 hover:bg-slate-100 font-mono text-slate-700 transition-colors cursor-pointer"
          >
            {sample}
          </button>
        ))}
      </div>
    </div>
  );
}
