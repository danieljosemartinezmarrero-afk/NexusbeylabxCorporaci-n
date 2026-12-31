export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
}

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_INPUT_BYTES = 8 * 1024 * 1024;

export async function compressImageForModeration(
  file: File,
  maxDimension: number,
  quality = 0.78
): Promise<CompressedImageResult> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Solo se permiten imágenes en formato JPG, PNG o WebP.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('La imagen supera el tamaño máximo de 8 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo procesar la imagen en el navegador.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length > 170000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.56);
    }
    if (dataUrl.length > 175000) {
      throw new Error('La imagen comprimida sigue siendo demasiado pesada. Usa una resolución menor.');
    }
    const base64 = dataUrl.split(',')[1] || '';
    return {
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
