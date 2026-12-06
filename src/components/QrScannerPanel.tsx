import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Camera, CameraOff, ImagePlus, QrCode, RefreshCw, Search } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import type { CameraDevice } from 'html5-qrcode';

interface QrScannerPanelProps {
  onCodeDetected: (code: string) => void;
  loading?: boolean;
}

function describeCameraError(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();

  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'A câmera ao vivo exige conexão segura (HTTPS). Acesse pelo link HTTPS ou use o botão "Fotografar QR".';
  }
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    msg.includes('permission') ||
    msg.includes('denied') ||
    msg.includes('notallowed')
  ) {
    return 'Permissão da câmera bloqueada. Autorize a câmera nas configurações do navegador ou use "Fotografar QR".';
  }
  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    msg.includes('notreadable') ||
    msg.includes('in use')
  ) {
    return 'A câmera está ocupada por outro aplicativo. Feche outros apps que usam a câmera e tente novamente.';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    msg.includes('notfound') ||
    msg.includes('no camera')
  ) {
    return 'Nenhuma câmera disponível foi detectada neste dispositivo. Use "Fotografar QR" ou digite o código abaixo.';
  }
  return 'Não foi possível abrir a câmera ao vivo neste navegador. Tente "Fotografar QR" ou digite o código abaixo.';
}

function isPermissionError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    msg.includes('permission') ||
    msg.includes('denied') ||
    msg.includes('notallowed')
  );
}

export function QrScannerPanel({ onCodeDetected, loading = false }: QrScannerPanelProps) {
  const rawId = useId();
  const containerId = `qr-reader-${rawId.replace(/:/g, '')}`;
  const fileScanContainerId = `qr-file-reader-${rawId.replace(/:/g, '')}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const startAttemptRef = useRef(0);

  const [cameraVisible, setCameraVisible] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [availableCameras, setAvailableCameras] = useState<CameraDevice[]>([]);
  const [activeCameraIndex, setActiveCameraIndex] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [photoScanning, setPhotoScanning] = useState(false);

  async function stopScanner() {
    startAttemptRef.current += 1;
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
    setCameraVisible(false);
    setCameraStarting(false);
  }

  function createScanConfig() {
    return {
      fps: 10,
      qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
        const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
        const size = Math.max(120, Math.min(250, Math.floor(minEdge * 0.72)));
        return { width: size, height: size };
      },
    };
  }

  async function startWithTarget(target: string | MediaTrackConstraints, attemptId: number) {
    const html5Qr = new Html5Qrcode(containerId, {
      verbose: false,
      useBarCodeDetectorIfSupported: true,
    });
    scannerRef.current = html5Qr;

    try {
      await html5Qr.start(
        target,
        createScanConfig(),
        (decodedText) => {
          onCodeDetected(decodedText.trim());
          void stopScanner();
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
    } catch (err) {
      if (scannerRef.current === html5Qr) {
        scannerRef.current = null;
      }
      try {
        if (html5Qr.isScanning) {
          await html5Qr.stop();
        }
        html5Qr.clear();
      } catch {
        // Ignore cleanup errors on failed start
      }
      throw err;
    }

    if (startAttemptRef.current !== attemptId) {
      if (html5Qr.isScanning) {
        await html5Qr.stop().catch(() => {});
      }
      html5Qr.clear();
      if (scannerRef.current === html5Qr) {
        scannerRef.current = null;
      }
      throw new Error('CANCELLED');
    }
  }

  async function startScanner(forcedCameraIndex?: number) {
    if (cameraStarting) return;
    setCameraError(null);

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'A câmera ao vivo exige conexão segura (HTTPS). Acesse pelo link HTTPS ou use o botão "Fotografar QR".'
      );
      return;
    }

    if (scannerRef.current) {
      await stopScanner();
    }

    const attemptId = ++startAttemptRef.current;
    setCameraStarting(true);

    try {
      // CRITICAL: Render the scanner container visibly BEFORE html5-qrcode measures clientWidth
      setCameraVisible(true);
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      if (startAttemptRef.current !== attemptId) return;

      if (typeof forcedCameraIndex === 'number' && availableCameras[forcedCameraIndex]) {
        await startWithTarget(availableCameras[forcedCameraIndex].id, attemptId);
        setActiveCameraIndex(forcedCameraIndex);
        setCameraActive(true);
        return;
      }

      // Try rear camera constraint first (fastest on Android/iOS)
      try {
        await startWithTarget({ facingMode: 'environment' }, attemptId);
        setCameraActive(true);

        // Fetch camera list in background so "Trocar Câmera" works if multiple lenses exist
        Html5Qrcode.getCameras()
          .then((cams) => {
            if (cams.length > 0) {
              setAvailableCameras(cams);
              const rearIdx = cams.findIndex((c) =>
                /back|rear|traseira|environment/i.test(c.label)
              );
              setActiveCameraIndex(rearIdx >= 0 ? rearIdx : cams.length - 1);
            }
          })
          .catch(() => {});
        return;
      } catch (primaryErr) {
        if (startAttemptRef.current !== attemptId) return;
        if (isPermissionError(primaryErr)) {
          throw primaryErr;
        }
      }

      // Fallback 1: Enumerate cameras explicitly and pick rear or first available
      try {
        const cams = await Html5Qrcode.getCameras();
        if (startAttemptRef.current !== attemptId) return;
        setAvailableCameras(cams);
        if (cams.length > 0) {
          const rearIdx = cams.findIndex((c) =>
            /back|rear|traseira|environment/i.test(c.label)
          );
          const chosenIdx = rearIdx >= 0 ? rearIdx : cams.length - 1;
          setActiveCameraIndex(chosenIdx);
          await startWithTarget(cams[chosenIdx].id, attemptId);
          setCameraActive(true);
          return;
        }
      } catch (enumErr) {
        if (startAttemptRef.current !== attemptId) return;
        if (isPermissionError(enumErr)) {
          throw enumErr;
        }
      }

      // Fallback 2: Front/default camera
      await startWithTarget({ facingMode: 'user' }, attemptId);
      setCameraActive(true);
    } catch (err) {
      if (err instanceof Error && err.message === 'CANCELLED') {
        return;
      }
      await stopScanner();
      setCameraError(describeCameraError(err));
    } finally {
      if (startAttemptRef.current === attemptId) {
        setCameraStarting(false);
      }
    }
  }

  async function switchCamera() {
    if (availableCameras.length < 2 || cameraStarting) return;
    const nextIdx = (activeCameraIndex + 1) % availableCameras.length;
    await startScanner(nextIdx);
  }

  async function handlePhotoCapture(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError(null);
    setPhotoScanning(true);
    try {
      await stopScanner();
      const fileScanner = new Html5Qrcode(fileScanContainerId, {
        verbose: false,
        useBarCodeDetectorIfSupported: true,
      });
      try {
        const decoded = await fileScanner.scanFile(file, false);
        onCodeDetected(decoded.trim());
      } finally {
        try {
          fileScanner.clear();
        } catch {
          // Ignore clear errors
        }
      }
    } catch {
      setCameraError(
        'Não foi possível ler o QR Code na foto. Aproxime mais a câmera, evite reflexo e tente novamente.'
      );
    } finally {
      setPhotoScanning(false);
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
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={cameraStarting || photoScanning}
            onClick={() => (cameraVisible ? void stopScanner() : void startScanner())}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
              cameraVisible
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {cameraVisible ? (
              <>
                <CameraOff className="w-4 h-4" />
                <span>{cameraStarting ? 'Abrindo...' : 'Desligar Câmera'}</span>
              </>
            ) : (
              <>
                <Camera className="w-4 h-4" />
                <span>{cameraStarting ? 'Abrindo...' : 'Ler QR com Câmera'}</span>
              </>
            )}
          </button>

          {cameraActive && availableCameras.length > 1 && (
            <button
              type="button"
              disabled={cameraStarting}
              onClick={() => void switchCamera()}
              title="Trocar câmera (traseira/frontal)"
              className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Trocar Câmera</span>
            </button>
          )}

          <button
            type="button"
            disabled={photoScanning || cameraStarting}
            onClick={() => fileInputRef.current?.click()}
            title="Tirar foto do QR Code usando a câmera nativa do celular"
            className="min-h-[44px] px-3.5 py-2 rounded-lg text-sm font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
          >
            <ImagePlus className="w-4 h-4" />
            <span>{photoScanning ? 'Lendo foto...' : 'Fotografar QR'}</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handlePhotoCapture(e)}
            className="hidden"
          />
        </div>
      </div>

      {/* Hidden scratch container for file/photo QR decoding */}
      <div id={fileScanContainerId} className="hidden" aria-hidden="true" />

      {/* Camera Viewport: rendered visibly BEFORE Html5Qrcode.start() measures width */}
      {cameraVisible && (
        <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-950 p-2">
          <div
            id={containerId}
            className="w-full max-w-sm mx-auto min-h-[260px] [&_video]:w-full [&_video]:h-auto [&_video]:rounded-lg"
          />
          {cameraStarting && !cameraActive && (
            <p className="text-center text-xs text-slate-300 py-2">
              Iniciando câmera... autorize o acesso caso o navegador solicite.
            </p>
          )}
        </div>
      )}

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
