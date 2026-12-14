/**
 * Presets (ADR-0009): named starting points for a run's configuration. A preset states only what
 * it changes; every other variable keeps its default.
 */
import type { ConfigInput } from "../model/types/schemas.ts";
import type { PresetName } from "./types/presets.ts";

export const PRESET_NAMES: PresetName[] = ["target", "quick", "harsh-churn"];

/** The preset a run takes when it names none: the full-scale run starts only on request. */
export const DEFAULT_PRESET: PresetName = "quick";

/**
 * - `target`: every default, the target scale: 10^9 assets on 100,000 nodes.
 * - `quick`: 10^6 assets on the same fleet, a few seconds.
 * - `harsh-churn`: as `quick`, with nodes offline 1 minute on average, and so online 9.
 */
export const PRESETS: Record<PresetName, ConfigInput> = {
  target: {},
  quick: { assetCount: 1_000_000 },
  "harsh-churn": { assetCount: 1_000_000, offlineDuration: 60 },
};

/** Whether a name is a preset's. */
export const isPreset = (name: string): name is PresetName =>
  (PRESET_NAMES as string[]).includes(name);
