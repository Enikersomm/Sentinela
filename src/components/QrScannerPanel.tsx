import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Camera, CameraOff, ImagePlus, QrCode, RefreshCw, Search } from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';

interface CameraOption {
  id: string;
  label: string;
}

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

async function waitForVisibleWidth(elementId: string): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
    const el = document.getElementById(elementId);
    if (el && el.clientWidth > 50) {
      return;
    }
  }
}

async function listVideoInputsWithoutOpeningStream(): Promise<CameraOption[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId))
      .map((d, idx) => ({
        id: d.deviceId,
        label: d.label || `Câmera ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

export function QrScannerPanel({ onCodeDetected, loading = false }: QrScannerPanelProps) {
  const rawId = useId();
  const containerId = `qr-reader-${rawId.replace(/:/g, '')}`;
  const fileScanContainerId = `qr-file-reader-${rawId.replace(/:/g, '')}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const startAttemptRef = useRef(0);
  const onCodeDetectedRef = useRef(onCodeDetected);

  useEffect(() => {
    onCodeDetectedRef.current = onCodeDetected;
  }, [onCodeDetected]);

  const [cameraVisible, setCameraVisible] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [availableCameras, setAvailableCameras] = useState<CameraOption[]>([]);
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
        if (minEdge < 120) {
          const small = Math.max(70, Math.floor(minEdge * 0.8));
          return { width: small, height: small };
        }
        const size = Math.min(250, Math.floor(minEdge * 0.72));
        return { width: size, height: size };
      },
    };
  }

  function hardenVideoSurface(attemptId: number) {
    const container = document.getElementById(containerId);
    const video = container?.querySelector('video');
    if (!video) return;

    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.setAttribute('autoplay', 'true');
    video.muted = true;
    video.playsInline = true;
    video.style.width = '100%';
    video.style.height = 'auto';
    video.style.objectFit = 'cover';

    if (video.paused) {
      void video.play().catch(() => {});
    }

    const stream = video.srcObject as MediaStream | null;
    const videoTrack = stream?.getVideoTracks()?.[0];
    if (videoTrack) {
      videoTrack.onended = () => {
        if (startAttemptRef.current === attemptId) {
          void stopScanner();
          setCameraError(
            'A câmera foi encerrada pelo sistema. Toque em "Ler QR com Câmera" para abrir novamente.'
          );
        }
      };
    }
  }

  async function startWithTarget(target: string | MediaTrackConstraints, attemptId: number) {
    const html5Qr = new Html5Qrcode(containerId, {
      verbose: false,
      useBarCodeDetectorIfSupported: false,
    });
    scannerRef.current = html5Qr;

    try {
      await html5Qr.start(
        target,
        createScanConfig(),
        (decodedText) => {
          onCodeDetectedRef.current(decodedText.trim());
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

    hardenVideoSurface(attemptId);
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
      // Render the scanner container visibly and wait until it has real width before Html5Qrcode.start
      setCameraVisible(true);
      await waitForVisibleWidth(containerId);
      if (startAttemptRef.current !== attemptId) return;

      if (typeof forcedCameraIndex === 'number' && availableCameras[forcedCameraIndex]) {
        await startWithTarget(availableCameras[forcedCameraIndex].id, attemptId);
        setActiveCameraIndex(forcedCameraIndex);
        setCameraActive(true);
        return;
      }

      // Primary: Rear camera via MediaTrackConstraints
      try {
        await startWithTarget({ facingMode: 'environment' }, attemptId);
        setCameraActive(true);

        // Enumerate devices WITHOUT opening a second getUserMedia stream
        void listVideoInputsWithoutOpeningStream().then((cams) => {
          if (startAttemptRef.current === attemptId && cams.length > 0) {
            setAvailableCameras(cams);
            const rearIdx = cams.findIndex((c) =>
              /back|rear|traseira|environment/i.test(c.label)
            );
            setActiveCameraIndex(rearIdx >= 0 ? rearIdx : cams.length - 1);
          }
        });
        return;
      } catch (primaryErr) {
        if (startAttemptRef.current !== attemptId) return;
        if (isPermissionError(primaryErr)) {
          throw primaryErr;
        }
      }

      // Fallback 1: Explicitly enumerate cameras (only when no stream is active)
      try {
        const cams = await Html5Qrcode.getCameras();
        if (startAttemptRef.current !== attemptId) return;
        const mapped: CameraOption[] = cams.map((c, idx) => ({
          id: c.id,
          label: c.label || `Câmera ${idx + 1}`,
        }));
        setAvailableCameras(mapped);
        if (mapped.length > 0) {
          const rearIdx = mapped.findIndex((c) =>
            /back|rear|traseira|environment/i.test(c.label)
          );
          const chosenIdx = rearIdx >= 0 ? rearIdx : mapped.length - 1;
          setActiveCameraIndex(chosenIdx);
          await startWithTarget(mapped[chosenIdx].id, attemptId);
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
        useBarCodeDetectorIfSupported: false,
      });
      try {
        const decoded = await fileScanner.scanFile(file, false);
        onCodeDetectedRef.current(decoded.trim());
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
      startAttemptRef.current += 1;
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
            placeholder="Só o nº ou código completo (ex: 1002, 2001, CPF, placa ou NF)"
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
    </div>
  );
}
