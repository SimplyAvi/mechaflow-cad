/* Handing a bundle to the browser to save; the desktop shell shows its save dialog. */
import { BUNDLE_EXTENSION } from './bundleName';

export function downloadBundle(name: string, bytes: Uint8Array): string {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/json' }));
  link.download = `${name.replace(/[^\p{L}\p{N} ._-]+/gu, '-')}${BUNDLE_EXTENSION}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
  return link.download;
}
