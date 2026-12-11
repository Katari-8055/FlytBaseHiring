/** Shrinks a chosen picture so it can be shared over a poor connection. */
import { INCIDENT_LIMITS } from '@cockpit/protocol';

const MAX_SIDE = 480;

export async function smallPicture(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const url = canvas.toDataURL('image/jpeg', 0.7);
  if (url.length > INCIDENT_LIMITS.photoChars) throw new Error('picture too large');
  return url;
}
