import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  ImagePlus,
  RotateCcw,
  Smartphone,
  SwitchCamera,
  X,
} from 'lucide-react';
import { captureVideoFrame3x4, compressPhoto3x4ToDataUrl } from '../lib/photo3x4';

interface Camera3x4ModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (dataUrl: string) => void;
}

function describeCameraError(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();

  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'A câmera ao vivo exige conexão segura (HTTPS). Use o botão "Câmera do Celular" ou "Galeria" abaixo.';
  }
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    msg.includes('permission') ||
    msg.includes('denied') ||
    msg.includes('notallowed')
  ) {
    return 'Permissão da câmera bloqueada no navegador. Autorize a câmera ou use "Câmera do Celular" abaixo.';
  }
  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    msg.includes('in use')
  ) {
    return 'A câmera está ocupada por outro aplicativo. Feche outros apps ou use "Câmera do Celular".';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    msg.includes('no camera')
  ) {
    return 'Nenhuma câmera ao vivo encontrada. Use "Câmera do Celular" ou "Galeria" para enviar a foto 3x4.';
  }
  return 'Não foi possível iniciar a câmera ao vivo. Use "Câmera do Celular" ou "Galeria" abaixo.';
}

export function Camera3x4Modal({ open, onClose, onConfirm }: Camera3x4ModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const attemptRef = useRef(0);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [processingFile, setProcessingFile] = useState(false);

  const stopStream = useCallback(() => {
    attemptRef.current += 1;
    const activeStream = streamRef.current;
    streamRef.current = null;
    if (activeStream) {
      for (const track of activeStream.getTracks()) {
        track.stop();
      }
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraLoading(false);
  }, []);

  const startStream = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      const attemptId = ++attemptRef.current;
      setCameraError(null);
      setCameraLoading(true);
      setCameraReady(false);

      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setCameraLoading(false);
        setCameraError(
          'A câmera ao vivo exige conexão segura (HTTPS). Use "Câmera do Celular" ou "Galeria" abaixo.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 1600 },
            },
            audio: false,
          });
        } catch (err) {
          const errName = err instanceof Error ? err.name : '';
          if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw err;
          }
        }

        if (attemptRef.current !== attemptId) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.setAttribute('playsinline', 'true');
          video.setAttribute('webkit-playsinline', 'true');
          video.muted = true;
          video.playsInline = true;
          await video.play().catch(() => {});
          if (attemptRef.current === attemptId) {
            setCameraReady(true);
          }
        }
      } catch (err) {
        if (attemptRef.current === attemptId) {
          setCameraError(describeCameraError(err));
        }
      } finally {
        if (attemptRef.current === attemptId) {
          setCameraLoading(false);
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      setCapturedDataUrl(null);
      setCameraError(null);
      return;
    }
    if (!capturedDataUrl) {
      void startStream(facingMode);
    }
    return () => {
      stopStream();
    };
  }, [open, facingMode, capturedDataUrl, startStream, stopStream]);

  function handleClose() {
    stopStream();
    setCapturedDataUrl(null);
    setCameraError(null);
    onClose();
  }

  function handleCaptureFrame() {
    const video = videoRef.current;
    if (!video) return;
    try {
      const dataUrl = captureVideoFrame3x4(video, facingMode === 'user');
      stopStream();
      setCapturedDataUrl(dataUrl);
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Não foi possível capturar a foto 3x4.'
      );
    }
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingFile(true);
    setCameraError(null);
    try {
      const dataUrl = await compressPhoto3x4ToDataUrl(file);
      stopStream();
      setCapturedDataUrl(dataUrl);
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Erro ao processar a foto selecionada.'
      );
    } finally {
      setProcessingFile(false);
    }
  }

  function handleRetake() {
    setCapturedDataUrl(null);
    setCameraError(null);
  }

  function handleConfirm() {
    if (!capturedDataUrl) return;
    const confirmed = capturedDataUrl;
    stopStream();
    setCapturedDataUrl(null);
    setCameraError(null);
    onConfirm(confirmed);
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Capturar foto 3x4 do colaborador"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-blue-600 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Foto 3x4 do Funcionário</h3>
              <p className="text-[11px] text-slate-500">
                Enquadre o rosto para enviar direto ao crachá
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar câmera"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {capturedDataUrl ? (
            <div className="space-y-4">
              <div className="mx-auto w-52 aspect-[3/4] rounded-xl overflow-hidden border-2 border-blue-600 bg-slate-100 shadow-md">
                <img
                  src={capturedDataUrl}
                  alt="Prévia da foto 3x4 capturada"
                  className="w-full h-full object-cover"
                />
              </div>
              <p className="text-xs text-center text-slate-600">
                Foto recortada automaticamente no padrão <strong className="text-slate-900">3x4</strong>.
              </p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleRetake}
                  className="flex-1 py-2.5 px-3 border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Tirar outra</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="flex-1 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Usar Foto 3x4</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="mx-auto w-60 aspect-[3/4] rounded-xl overflow-hidden bg-slate-950 border border-slate-800 relative flex items-center justify-center shadow-inner">
                {!cameraError ? (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`w-full h-full object-cover ${
                        facingMode === 'user' ? '-scale-x-100' : ''
                      }`}
                    />
                    {/* Portrait 3x4 framing guide */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-4"
                    >
                      <svg
                        viewBox="0 0 150 200"
                        className="w-full h-full opacity-75 drop-shadow"
                        fill="none"
                      >
                        <rect
                          x="6"
                          y="6"
                          width="138"
                          height="188"
                          rx="10"
                          stroke="#60a5fa"
                          strokeWidth="1.5"
                          strokeDasharray="6 4"
                        />
                        <ellipse
                          cx="75"
                          cy="74"
                          rx="31"
                          ry="40"
                          stroke="#ffffff"
                          strokeWidth="1.75"
                          strokeDasharray="4 4"
                        />
                        <path
                          d="M28 188 C32 146 52 134 75 134 C98 134 118 146 122 188"
                          stroke="#ffffff"
                          strokeWidth="1.75"
                          strokeDasharray="4 4"
                        />
                      </svg>
                    </div>
                    {cameraLoading && (
                      <div className="absolute inset-0 bg-slate-950/75 flex items-center justify-center text-xs text-slate-200 font-medium px-4 text-center">
                        Iniciando câmera...
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                      }
                      title="Alternar câmera frontal/traseira"
                      className="absolute top-2.5 right-2.5 p-2 rounded-full bg-slate-950/70 hover:bg-slate-900 text-white border border-white/20 cursor-pointer"
                    >
                      <SwitchCamera className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <div className="p-5 text-center space-y-2 text-slate-300">
                    <CameraOff className="w-8 h-8 text-amber-400 mx-auto" />
                    <p className="text-xs leading-relaxed">{cameraError}</p>
                  </div>
                )}
              </div>

              {!cameraError && (
                <button
                  type="button"
                  onClick={handleCaptureFrame}
                  disabled={!cameraReady || cameraLoading || processingFile}
                  className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  <Camera className="w-4 h-4" />
                  <span>
                    {processingFile ? 'Processando...' : 'Capturar Foto 3x4'}
                  </span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="cursor-pointer py-2 px-3 border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-center">
                  <Smartphone className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Câmera do Celular</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handleFileSelect(e)}
                    className="hidden"
                  />
                </label>
                <label className="cursor-pointer py-2 px-3 border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-center">
                  <ImagePlus className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  <span>Galeria</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleFileSelect(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
