/** The engine reads PNG and JPEG. Other pictures that the browser can show are turned into PNG. */
export async function readable(file: Blob): Promise<Blob> {
  if (['image/png', 'image/jpeg'].includes(file.type)) return file;
  const picture = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  canvas.getContext('2d')!.drawImage(picture, 0, 0);
  picture.close();
  return canvas.convertToBlob({ type: 'image/png' });
}
