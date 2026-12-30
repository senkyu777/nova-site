const SIDE = 256;
const LIMIT = 60 * 1024;

/** Квадрат из середины картинки, 256 на 256. Заодно пропадают скрытые данные фото: место съёмки и модель телефона. */
export async function shrink(file) {
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const side = Math.min(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  image.close();
  for (const [type, quality] of [['image/webp', 0.88], ['image/webp', 0.6], ['image/jpeg', 0.8], ['image/jpeg', 0.5]]) {
    const url = canvas.toDataURL(type, quality);
    if (url.startsWith(`data:${type}`) && (url.length * 3) / 4 < LIMIT) return url;
  }
  throw new Error('Картинка не сжалась');
}
