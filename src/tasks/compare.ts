/**
 * `deno task compare <run> <run> ...`: two or more runs side by side (ADR-0009). Each argument
 * is a run folder's name under `runs/`, as `deno task run` prints it. The task prints the
 * comparison and writes it to `runs/<time>-compare/report.md`.
 */
import { compareReport, loadRun, RUN_FOLDER } from "../run/compare.ts";
import { RUNS, stamp } from "../run/run.ts";
import { runTask } from "../shared/task.ts";
import type { LoadResult } from "../run/types/compare.ts";

/** A run folder's name from an argument: `runs/` in front and a slash behind may come along. */
const folderOf = (arg: string): string => arg.replace(/^runs\//, "").replace(/\/$/, "");

/** Read one run back from its folder. */
async function read(folder: string): Promise<LoadResult> {
  if (!RUN_FOLDER.test(folder)) {
    return { ok: false as const, problems: [`${folder}: not a run folder's name`] };
  }
  try {
    return loadRun(
      folder,
      await Deno.readTextFile(`${RUNS}/${folder}/config.json`),
      await Deno.readTextFile(`${RUNS}/${folder}/results.json`),
    );
  } catch (error) {
    const why = error instanceof Error ? error.message : "not readable";
    return { ok: false as const, problems: [`${RUNS}/${folder}: ${why}`] };
  }
}

await runTask(async () => {
  const folders = Deno.args.map(folderOf);
  if (folders.length < 2) {
    console.error("compare: name two or more run folders under runs/");
    return 1;
  }
  const loaded = await Promise.all(folders.map(read));
  const problems = loaded.flatMap((result) => result.ok ? [] : result.problems);
  if (problems.length > 0) {
    problems.forEach((problem) => console.error(`compare: ${problem}`));
    return 1;
  }
  const report = compareReport(loaded.flatMap((result) => result.ok ? [result.run] : []));
  const folder = `${RUNS}/${stamp(new Date())}-compare`;
  await Deno.mkdir(folder, { recursive: true });
  await Deno.writeTextFile(`${folder}/report.md`, report);
  console.log(report);
  console.log(`Wrote ${folder}/report.md.`);
  return 0;
});
