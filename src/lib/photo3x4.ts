const TARGET_WIDTH = 300;
const TARGET_HEIGHT = 400;
const MAX_DATA_URL_LENGTH = 180000;

function encodeCanvas3x4(canvas: HTMLCanvasElement): string {
  const qualities = [0.85, 0.72, 0.58];
  for (const q of qualities) {
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
      return dataUrl;
    }
  }
  throw new Error('A foto selecionada é muito pesada mesmo após compressão. Use outra imagem.');
}

function drawCover3x4(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  mirrored = false
): void {
  const scale = Math.max(TARGET_WIDTH / sourceWidth, TARGET_HEIGHT / sourceHeight);
  const drawW = sourceWidth * scale;
  const drawH = sourceHeight * scale;
  const x = (TARGET_WIDTH - drawW) / 2;
  const y = (TARGET_HEIGHT - drawH) / 2;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, TARGET_WIDTH, TARGET_HEIGHT);

  ctx.save();
  if (mirrored) {
    ctx.translate(TARGET_WIDTH, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, x, y, drawW, drawH);
  ctx.restore();
}

export async function compressPhoto3x4ToDataUrl(file: File): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = TARGET_WIDTH;
  canvas.height = TARGET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Navegador sem suporte a processamento de imagem.');
  }

  // Prefer createImageBitmap with EXIF orientation support for mobile camera photos
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        drawCover3x4(ctx, bitmap, bitmap.width, bitmap.height, false);
        return encodeCanvas3x4(canvas);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a foto selecionada.'));
      el.src = objectUrl;
    });

    drawCover3x4(ctx, img, img.naturalWidth || img.width, img.naturalHeight || img.height, false);
    return encodeCanvas3x4(canvas);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureVideoFrame3x4(
  video: HTMLVideoElement,
  mirrored = false
): string {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('A câmera ainda está carregando a imagem. Aguarde um instante e tente novamente.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_WIDTH;
  canvas.height = TARGET_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Navegador sem suporte a processamento de imagem.');
  }

  drawCover3x4(ctx, video, vw, vh, mirrored);
  return encodeCanvas3x4(canvas);
}
