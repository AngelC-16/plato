function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen.'));
    };
    img.src = url;
  });
}

function scaled(img: HTMLImageElement, max: number, quality: number): string {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', quality);
}

/** Devuelve la imagen a máx 1024 px (JPEG 0.8) y una miniatura de máx 256 px. */
export async function processImage(file: File): Promise<{ dataUrl: string; base64: string; thumb: string }> {
  const img = await loadImage(file);
  const dataUrl = scaled(img, 1024, 0.8);
  return { dataUrl, base64: dataUrl.split(',')[1], thumb: scaled(img, 256, 0.7) };
}
