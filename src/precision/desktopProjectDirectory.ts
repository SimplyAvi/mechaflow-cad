import type { ProjectDirectory } from './projectDirectory';

export type DesktopProjectInfo = { available: true; context: string; name: string } | { available: false; reason: string };
export interface DesktopSelection { filename: string; bytes: Uint8Array }
export interface DesktopProjectBridge {
  currentProject(): Promise<DesktopProjectInfo>;
  read(context: string, path: string): Promise<Uint8Array | null>;
  write(context: string, path: string, bytes: Uint8Array, expected: Uint8Array | null): Promise<void>;
  importFromDevice(context: string): Promise<DesktopSelection | null>;
  exportToDevice(context: string, filename: string, bytes: Uint8Array): Promise<boolean>;
}
declare global { interface Window { mechaflowProject?: DesktopProjectBridge } }
export class DesktopProjectDirectory implements ProjectDirectory {
  constructor(readonly bridge: DesktopProjectBridge, readonly context: string) {}
  read(path: string) { return this.bridge.read(this.context, path); }
  write(path: string, bytes: Uint8Array, expected: Uint8Array | null) { return this.bridge.write(this.context, path, bytes, expected); }
}
export async function openDesktopProject(bridge: DesktopProjectBridge | undefined = window.mechaflowProject): Promise<ProjectDirectory> {
  if (!bridge) throw Error('Desktop project bridge is unavailable.');
  const info = await bridge.currentProject();
  if (!info.available) throw Error(info.reason);
  return new DesktopProjectDirectory(bridge, info.context);
}
