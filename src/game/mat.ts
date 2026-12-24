const LONGEST = 2400;

/**
 * Turns whatever picture someone picks into a table-sized JPEG. This happens in the browser: the picture is
 * never sent anywhere, and redrawing it also drops hidden details such as where a photo was taken.
 */
export async function shrink(file: File): Promise<Blob> {
  if (file.size > 60e6) throw new Error('That picture is too big. Try one under 60 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = img.naturalWidth || 1600, h = img.naturalHeight || 900, k = Math.min(1, LONGEST / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const x = c.getContext('2d')!; x.fillStyle = '#8a8a86'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.88));
    if (!out) throw new Error('empty');
    return out;
  } catch { throw new Error('That file didn’t open as a picture. Try a JPG or PNG.'); } finally { URL.revokeObjectURL(url); }
}
