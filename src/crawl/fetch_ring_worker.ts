/// <reference no-default-lib="true" />
/// <reference lib="deno.worker" />
/**
 * A fetch thread of the windowed crawl (src/crawl/fetch_ring.ts): it takes its setup and serves
 * the loop threads' slots until they close the work. `src/crawl/windowed.ts` starts it; nothing
 * imports it.
 */
import { runFetchThread } from "./fetch_ring.ts";
import type { FetchThreadSetup } from "./types/fetch_ring.ts";

self.onmessage = (event: MessageEvent<FetchThreadSetup>): void => {
  runFetchThread(event.data);
  self.close();
};
