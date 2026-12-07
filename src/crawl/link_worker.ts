/// <reference no-default-lib="true" />
/// <reference lib="deno.worker" />
/**
 * A worker thread for the crawl's link work (src/crawl/link_work.ts): it takes a corpus size and
 * a range of pages, and answers with the counts. `src/crawl/cores.ts` starts it; nothing imports it.
 */
import { createCorpus } from "../corpus/assets.ts";
import { DEFAULT_CORPUS } from "../corpus/config.ts";
import { DEFAULT_RULES } from "./canonical.ts";
import { linkWork } from "./link_work.ts";
import type { LinkWorkRequest } from "./types/link_work.ts";

self.onmessage = (event: MessageEvent<LinkWorkRequest>): void => {
  const { assetCount, first, count, step } = event.data;
  const corpus = createCorpus({ ...DEFAULT_CORPUS, assetCount });
  self.postMessage(linkWork(corpus, DEFAULT_RULES, first, count, step));
};
