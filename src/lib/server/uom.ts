import { getSetting, upsertSetting } from "../settings";
import { HttpError } from "./permissions";

// Dec 2026 (Owner-requested purchase-flow spec: "UOM ... Should be able to
// define this in the masters"). Every form in this app used to hardcode
// the exact same 7-unit list (kg/g/ltr/ml/pcs/box/pack) in 4+ places —
// this makes that list Owner-configurable from one place, stored as a
// plain JSON array string under the existing generic `settings` table
// (same convention as every other app-wide setting here; no new table).
// Missing/unset/corrupt reads fall back to the historical default list so
// every existing deployment keeps working unchanged until an Owner
// explicitly visits Settings and edits it.
export const DEFAULT_UOM_UNITS = ["kg", "g", "ltr", "ml", "pcs", "box", "pack"];
const SETTING_KEY = "uom_units";

export async function getUomUnits(): Promise<string[]> {
  const raw = await getSetting(SETTING_KEY);
  if (!raw) return DEFAULT_UOM_UNITS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length || !parsed.every((u) => typeof u === "string" && u.trim())) return DEFAULT_UOM_UNITS;
    return parsed as string[];
  } catch {
    return DEFAULT_UOM_UNITS;
  }
}

export async function assertValidUom(unit: string): Promise<void> {
  const units = await getUomUnits();
  if (!units.includes(unit)) throw new HttpError(400, `Invalid unit — must be one of: ${units.join(", ")}`);
}

export async function setUomUnits(units: unknown): Promise<string[]> {
  if (!Array.isArray(units) || !units.length) throw new HttpError(400, "units must be a non-empty list");
  const clean = Array.from(new Set(units.map((u) => String(u).trim()).filter(Boolean)));
  if (!clean.length) throw new HttpError(400, "units must be a non-empty list");
  if (clean.length > 50) throw new HttpError(400, "Too many units (max 50)");
  if (clean.some((u) => u.length > 30)) throw new HttpError(400, "Each unit name must be 30 characters or fewer");
  await upsertSetting(SETTING_KEY, JSON.stringify(clean));
  return clean;
}
