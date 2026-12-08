/// <reference no-default-lib="true" />
/// <reference lib="deno.worker" />
/**
 * A loop thread of the windowed crawl (src/crawl/shard_loop.ts): it takes its setup, runs its
 * part of the crawl to the end, and answers with what it counted. `src/crawl/windowed.ts` starts
 * it; nothing imports it.
 */
import { runShardLoop } from "./shard_loop.ts";
import type { LoopSetup } from "./types/shard_loop.ts";

self.onmessage = (event: MessageEvent<LoopSetup>): void => {
  self.postMessage(runShardLoop(event.data));
};
