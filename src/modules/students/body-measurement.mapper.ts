import type { BodyMeasurement } from '../../generated/prisma/client.js';

export interface BodyMeasurementResponse {
  id: string;
  measuredAt: string;
  weightKg: number;
  bodyFatPercent: number | null;
  waistCm: number | null;
  armCm: number | null;
  thighCm: number | null;
}

const toNumber = (value: { toString(): string } | null): number | null =>
  value === null ? null : Number(value.toString());

export function toBodyMeasurementResponse(row: BodyMeasurement): BodyMeasurementResponse {
  return {
    id: row.id,
    measuredAt: row.measuredAt.toISOString(),
    weightKg: Number(row.weightKg.toString()),
    bodyFatPercent: toNumber(row.bodyFatPercent),
    waistCm: toNumber(row.waistCm),
    armCm: toNumber(row.armCm),
    thighCm: toNumber(row.thighCm),
  };
}
