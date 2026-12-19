/* What a motor's component records about the joint it drives. See docs/motor-torque.md. */
import type { AssemblyInstance } from '../precision/documents';

/** Where a motor's drive is kept: on its component, so it travels with the design. */
export const MOTOR_DRIVE = 'motorDrive';

export interface MotorDrive {
  /** The mate this motor turns. */
  mateId: string;
  /** Output turns per motor turn, one or more. 1 is direct drive. */
  gearRatio: number;
  /** Share of the torque the gearbox passes on, above 0 and at most 1. It does not apply to direct drive. */
  efficiency: number;
  /** What was worked out when the user last checked the motor, to tell when the design has moved on. */
  checked: { fingerprint: string; requiredNm: number } | null;
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** What a component says about the joint it drives, or null when it says nothing (or something unreadable). */
export function motorDriveOf(instance: AssemblyInstance): MotorDrive | null {
  const record = instance.metadata[MOTOR_DRIVE] as Partial<MotorDrive> | undefined;
  if (!record || typeof record.mateId !== 'string' || !isNumber(record.gearRatio) || !isNumber(record.efficiency)) return null;
  const checked = record.checked && typeof record.checked.fingerprint === 'string' && isNumber(record.checked.requiredNm) ? record.checked : null;
  return { mateId: record.mateId, gearRatio: record.gearRatio, efficiency: record.efficiency, checked };
}
