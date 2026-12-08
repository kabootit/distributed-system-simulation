/** Types for src/crawl/shard_loop.ts. */
import type { CorpusConfig } from "../../corpus/types/config.ts";
import type { MailboxShare } from "../../sim/types/mailbox.ts";
import type { FleetConfig } from "../../sim/types/fleet.ts";
import type { WindowShare } from "../../sim/types/window.ts";
import type { CrawlConfig } from "./crawl.ts";
import type { FetchShare } from "./fetch_ring.ts";

/**
 * What one loop thread needs to run its part of a crawl: plain data, and the memory all loop
 * threads share. `mail[from][to]` is the mailbox from thread `from` to thread `to`.
 */
export interface LoopSetup {
  corpus: CorpusConfig;
  fleet: FleetConfig;
  crawl: CrawlConfig;
  /** This thread's index, and how many loop threads there are. */
  thread: number;
  threads: number;
  /** The frontier's seen bits, one per asset id, in shared memory. */
  seen: Uint32Array;
  window: WindowShare;
  mail: MailboxShare[][];
  /**
   * With fetch threads: this loop thread's slots with them, and the counters the fetch threads
   * watch. Without, the loop thread does its own fetches.
   */
  fetch: FetchShare | undefined;
  fetchWork: SharedArrayBuffer | undefined;
}

/** The events a loop thread puts on its own queue, beside churn's. */
export type LoopEvent =
  | "request"
  | "batch"
  | "fetched"
  | "done"
  | "expire"
  | "park"
  | "elect"
  | "links"
  | "ack"
  | "poll"
  | "activate"
  | "tick"
  | "grant"
  | "report";

/** The records processes send each other through the mailboxes. */
export type MailKind = "links" | "ack" | "poll" | "report" | "elect" | "activate";
