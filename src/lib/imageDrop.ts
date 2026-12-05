const ALLOWED_IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'jfif',
  'webp',
  'gif',
  'bmp',
  'avif',
  'heic',
  'heif',
]);

function isSupportedImageFile(file: File): boolean {
  if (file.type) {
    if (file.type === 'image/svg+xml') return false;
    if (file.type.startsWith('image/')) return true;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return ALLOWED_IMAGE_EXTENSIONS.has(ext);
}

export function extractDroppedImageFile(dataTransfer: DataTransfer | null | undefined): File | null {
  if (!dataTransfer) return null;

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    for (let i = 0; i < dataTransfer.files.length; i += 1) {
      const f = dataTransfer.files.item(i);
      if (f && isSupportedImageFile(f)) {
        return f;
      }
    }
    const first = dataTransfer.files.item(0);
    if (first) return first;
  }

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i += 1) {
      const item = dataTransfer.items[i];
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f && isSupportedImageFile(f)) {
          return f;
        }
      }
    }
  }

  return null;
}

export function extractClipboardImageFile(clipboardData: DataTransfer | null | undefined): File | null {
  if (!clipboardData) return null;
  return extractDroppedImageFile(clipboardData);
}

async function decodeImageSource(
  file: File
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, sx, sy, sw, sh, dw, dh) => {
          ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh);
        },
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to standard HTMLImageElement decoding below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read image file. Please try PNG, JPEG, or WebP.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width || 1,
      height: img.naturalHeight || img.height || 1,
      draw: (ctx, sx, sy, sw, sh, dw, dh) => {
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
      },
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function processImageFileToDataUrl(
  file: File,
  options: {
    mode: 'square' | 'contain';
    maxDim: number;
    quality?: number;
    maxBase64Bytes?: number;
  }
): Promise<string> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Please drop or select a PNG, JPEG, WebP, or camera photo image.');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Image must be smaller than 25 MB.');
  }

  const decoded = await decodeImageSource(file);
  try {
    const srcW = Math.max(1, decoded.width);
    const srcH = Math.max(1, decoded.height);

    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    let targetW: number;
    let targetH: number;

    if (options.mode === 'square') {
      const minSide = Math.min(srcW, srcH);
      sx = Math.max(0, Math.floor((srcW - minSide) / 2));
      sy = Math.max(0, Math.floor((srcH - minSide) / 2));
      sw = minSide;
      sh = minSide;
      targetW = options.maxDim;
      targetH = options.maxDim;
    } else {
      const scale = Math.min(1, options.maxDim / Math.max(srcW, srcH));
      targetW = Math.max(1, Math.round(srcW * scale));
      targetH = Math.max(1, Math.round(srcH * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is unavailable in this browser.');
    }

    // White background prevents transparent PNGs from turning black when converted to JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    decoded.draw(ctx, sx, sy, sw, sh, targetW, targetH);

    let quality = options.quality ?? 0.86;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    const maxLen = options.maxBase64Bytes ?? 950_000;
    while (dataUrl.length > maxLen && quality > 0.45) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    return dataUrl;
  } finally {
    decoded.cleanup();
  }
}

export async function processDroppedUriToDataUrl(
  dataTransfer: DataTransfer | null | undefined,
  options: { mode: 'square' | 'contain'; maxDim: number; quality?: number }
): Promise<string | null> {
  if (!dataTransfer) return null;
  const uri = dataTransfer.getData('text/uri-list')?.trim() || '';
  if (!uri) return null;

  if (uri.startsWith('data:image/') && !uri.startsWith('data:image/svg+xml')) {
    const resp = await fetch(uri);
    const blob = await resp.blob();
    const file = new File([blob], 'dropped-image.jpg', { type: blob.type || 'image/jpeg' });
    return processImageFileToDataUrl(file, options);
  }

  return null;
}
