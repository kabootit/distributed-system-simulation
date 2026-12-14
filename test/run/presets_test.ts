import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { defaultConfig, parseConfig } from "../../src/model/schemas.ts";
import { DEFAULT_PRESET, isPreset, PRESET_NAMES, PRESETS } from "../../src/run/presets.ts";

Deno.test("every preset is a valid configuration, and target is every default", () => {
  deepStrictEqual(Object.keys(PRESETS).sort(), [...PRESET_NAMES].sort());
  PRESET_NAMES.forEach((name) => strictEqual(parseConfig(PRESETS[name]).ok, true, name));
  deepStrictEqual(parseConfig(PRESETS.target), { ok: true, config: defaultConfig() });
});

Deno.test("a run that names no preset is quick: the full-scale run starts only on request", () => {
  strictEqual(DEFAULT_PRESET, "quick");
  strictEqual(PRESETS.quick.assetCount, 1_000_000);
  deepStrictEqual(PRESETS["harsh-churn"], { assetCount: 1_000_000, offlineDuration: 60 });
});

Deno.test("only the three names are presets", () => {
  deepStrictEqual(["target", "quick", "harsh-churn"].map(isPreset), [true, true, true]);
  deepStrictEqual(["", "Target", "full", "quick "].map(isPreset), [false, false, false, false]);
});
