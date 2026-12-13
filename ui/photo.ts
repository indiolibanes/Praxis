// Client-side photo encoding, identical to the legacy profile editor: nothing leaves the browser until the explicit save.
export async function encodePhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new TypeError('Invalid photo file');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const context = canvas.getContext('2d', { alpha: false })!;
    const side = Math.min(bitmap.width, bitmap.height);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 192, 192);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
    for (const quality of [.82, .65, .45, .3]) {
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (data && data.length <= 28000) return data;
    }
    throw new TypeError('Photo exceeds storage limit');
  } finally { bitmap.close(); }
}
