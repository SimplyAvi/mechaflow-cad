export function parsePort(value: string | undefined, name: string): number | undefined;
export function getFreePorts(count: number, host?: string, excludedPorts?: number[]): Promise<number[]>;
export function getFreePort(host?: string, excludedPorts?: number[]): Promise<number>;
export function resolvePortPair(options?: {
  backendHost?: string;
  frontendHost?: string;
  backendPort?: number;
  frontendPort?: number;
}): Promise<{ backendPort: number; frontendPort: number }>;
export function assertPortAvailable(port: number, host?: string): Promise<void>;
