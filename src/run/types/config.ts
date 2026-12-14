/** Types for src/run/config.ts. */
import type { PresetName } from "./presets.ts";

/** One `--set name=value`, read: the variable's path and its value, or what is wrong with it. */
export type SetResult =
  | { ok: true; path: string[]; value: unknown }
  | { ok: false; problem: string };

/** What `deno task run` was asked for on its command line. */
export interface RunArgs {
  preset: PresetName;
  /** The config file's path under `configs/`, if the run names one. */
  file: string | undefined;
  /** The run's name: the one given, or the preset's. */
  name: string;
  /** Each `--set`, as `name=value`, in the order given. */
  sets: string[];
}

/** The command line, read: what it asks for, or what is wrong with it. */
export type ArgsResult =
  | { ok: true; args: RunArgs }
  | { ok: false; problems: string[] };

/** A run variable whose value is not its default, both as they print. */
export interface Difference {
  name: string;
  value: string;
  byDefault: string;
}
