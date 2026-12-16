/* Handing a file to the user: the desktop app asks where to put it, a browser downloads it. */

import type { DesktopProjectBridge } from '../precision/desktopProjectDirectory';

/** What happened, in words to announce. Null when the user cancelled. */
export async function saveFile(name: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<string | null> {
  const bridge: DesktopProjectBridge | undefined = window.mechaflowProject;
  if (bridge) {
    const info = await bridge.currentProject();
    if (!info.context) throw Error(info.available ? 'The desktop app is not ready.' : info.reason);
    return await bridge.exportToDevice(info.context, name, bytes) ? `Exported ${name}` : null;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], { type }));
  link.download = name;
  link.click();
  // Revoke after the browser has taken the URL for the download.
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
  return `Downloaded ${name}`;
}
