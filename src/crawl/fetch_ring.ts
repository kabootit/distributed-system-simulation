/**
 * Fetch work on threads of its own, for the windowed crawl (ADR-0008). Loop threads run the
 * protocol in windows and must not stall on a heavy batch of pages; the fetch work is pure, so
 * it goes to fetch threads that run free of the windows, on any core.
 *
 * Each loop thread shares a table of slots with all the fetch threads. The loop thread gathers
 * the batches that reach their workers into groups and puts each group in a free slot; any idle
 * fetch thread takes it, fetches its URLs (src/crawl/fetch_work.ts) and leaves the result in
 * the slot; the loop thread copies the result out and frees the slot. A batch's fetches end long
 * after it reached its worker in virtual time, so its result is nearly always back by then; when
 * it is not, the loop thread waits for it. Everything is in shared memory with atomic state
 * changes, so no thread ever waits on the event loop.
 *
 * A result depends only on the URLs asked for, so which thread fetches them, and when, changes
 * no number.
 */
import { createCorpus } from "../corpus/assets.ts";
import type { Corpus } from "../corpus/types/assets.ts";
import { createContext, fetchGroup, OUTCOMES, SKIP_REASONS } from "./fetch_work.ts";
import type {
  FetchShare,
  FetchSizes,
  FetchThreadSetup,
  RingGroup,
  RingPlace,
} from "./types/fetch_ring.ts";
import type {
  BatchUrls,
  BatchWork,
  FetchRequest,
  FetchResult,
  SampleTotals,
} from "./types/fetch_work.ts";

/** A slot's states: whose turn it is. */
const FREE = 0;
const READY = 1;
const TAKEN = 2;
const DONE = 3;

/** URLs in a full group, and slots in a loop thread's table. */
export const GROUP_URLS = 512;
const SLOTS = 64;

/** 64-bit fields at the start of a slot's totals: links, seen links, sampled, mismatches. */
const HEAD = 4;
/** 64-bit fields per batch: its outcomes, its skips, then four more totals. */
const OUTCOME_COUNT = OUTCOMES.length;
const REASON_COUNT = SKIP_REASONS.length;
const PER_BATCH = OUTCOME_COUNT + REASON_COUNT + 4;

/** Where the counters sit in the work integers: groups submitted, and the sign to close. */
const SUBMITTED = 0;
const CLOSED = 1;

/** The most links one URL of a corpus can have: a page's clean links and the mess among them. */
function linksBound(corpus: Corpus): number {
  const { config, layout } = corpus;
  const clean = layout.fanout + layout.perPage + 1 + config.crossLinksPerPage;
  const mess = config.externalLinkShare + config.outOfScopeShare + config.brokenResponseShare +
    config.noisyUrlShare;
  return clean + Math.floor(clean * mess / (1 - mess) + 1);
}

/** Shared memory for one loop thread's slots. */
export function createFetchShare(corpus: Corpus): FetchShare {
  const sizes: FetchSizes = {
    slots: SLOTS,
    urls: GROUP_URLS,
    links: GROUP_URLS * linksBound(corpus),
  };
  const { slots, urls, links } = sizes;
  return {
    sizes,
    states: new SharedArrayBuffer(4 * (slots + 1)),
    numbers: new SharedArrayBuffer(4 * slots * urls),
    codes: new SharedArrayBuffer(slots * urls),
    depths: new SharedArrayBuffer(slots * urls),
    shape: new SharedArrayBuffer(4 * slots * (2 + urls)),
    totals: new SharedArrayBuffer(8 * slots * (HEAD + PER_BATCH * urls)),
    linkEnd: new SharedArrayBuffer(4 * slots * urls),
    seenEnd: new SharedArrayBuffer(4 * slots * urls),
    linkNumber: new SharedArrayBuffer(4 * slots * links),
    linkCode: new SharedArrayBuffer(slots * links),
    seenShard: new SharedArrayBuffer(2 * slots * links),
  };
}

/** Shared memory for the counters all fetch threads watch. */
export function createFetchWork(): SharedArrayBuffer {
  return new SharedArrayBuffer(4 * 2);
}

/** Tell the fetch threads to stop, and wake those that sleep. */
export function closeFetchWork(work: SharedArrayBuffer): void {
  const counters = new Int32Array(work);
  Atomics.store(counters, CLOSED, 1);
  Atomics.add(counters, SUBMITTED, 1);
  Atomics.notify(counters, SUBMITTED);
}

/** A share's memory as arrays. */
class Slots {
  readonly sizes: FetchSizes;
  readonly states: Int32Array;
  readonly numbers: Uint32Array;
  readonly codes: Uint8Array;
  readonly depths: Uint8Array;
  readonly shape: Int32Array;
  readonly totals: Float64Array;
  readonly linkEnd: Uint32Array;
  readonly seenEnd: Uint32Array;
  readonly linkNumber: Uint32Array;
  readonly linkCode: Uint8Array;
  readonly seenShard: Uint16Array;

  constructor(share: FetchShare) {
    this.sizes = share.sizes;
    this.states = new Int32Array(share.states);
    this.numbers = new Uint32Array(share.numbers);
    this.codes = new Uint8Array(share.codes);
    this.depths = new Uint8Array(share.depths);
    this.shape = new Int32Array(share.shape);
    this.totals = new Float64Array(share.totals);
    this.linkEnd = new Uint32Array(share.linkEnd);
    this.seenEnd = new Uint32Array(share.seenEnd);
    this.linkNumber = new Uint32Array(share.linkNumber);
    this.linkCode = new Uint8Array(share.linkCode);
    this.seenShard = new Uint16Array(share.seenShard);
  }

  /** Where the count of results done sits in the states: after the slots' own. */
  get doneAt(): number {
    return this.sizes.slots;
  }
}

/** A fetch thread: take a ready group from any loop thread's slots, fetch it, leave the result. */
export function runFetchThread(setup: FetchThreadSetup): void {
  const corpus = createCorpus(setup.corpus);
  const ctx = createContext(corpus, setup.rules, "ids", setup.sampleShare, {
    seen: setup.seen,
    shards: setup.shards,
  });
  const tables = setup.shares.map((share) => new Slots(share));
  const work = new Int32Array(setup.work);
  const total = tables.reduce((sum, table) => sum + table.sizes.slots, 0);

  /** Fetch the group in a slot this thread has taken, and hand the slot back as done. */
  const serve = (table: Slots, slot: number): void => {
    const { urls, links } = table.sizes;
    const shapeAt = slot * (2 + urls);
    const count = table.shape[shapeAt];
    const batches = table.shape[shapeAt + 1];
    const request: FetchRequest = {
      count,
      numbers: table.numbers.slice(slot * urls, slot * urls + count),
      codes: table.codes.slice(slot * urls, slot * urls + count),
      depths: table.depths.slice(slot * urls, slot * urls + count),
      batchEnds: Uint32Array.from(table.shape.subarray(shapeAt + 2, shapeAt + 2 + batches)),
    };
    const result = fetchGroup(ctx, request);
    if (result.links > links || result.seenLinks > links) {
      throw new Error(`fetch thread: a group's ${result.links} links do not fit its slot`);
    }
    const at = slot * (HEAD + PER_BATCH * urls);
    table.totals[at] = result.links;
    table.totals[at + 1] = result.seenLinks;
    table.totals[at + 2] = result.sampled;
    table.totals[at + 3] = result.mismatches;
    // A loop over the group's batches: each one's totals, side by side.
    for (let b = 0; b < batches; b++) {
      const to = at + HEAD + PER_BATCH * b;
      table.totals.set(result.outcomes.subarray(OUTCOME_COUNT * b, OUTCOME_COUNT * (b + 1)), to);
      table.totals.set(
        result.skips.subarray(REASON_COUNT * b, REASON_COUNT * (b + 1)),
        to + OUTCOME_COUNT,
      );
      const rest = to + OUTCOME_COUNT + REASON_COUNT;
      table.totals[rest] = result.storedOther[b];
      table.totals[rest + 1] = result.linksFound[b];
      table.totals[rest + 2] = result.deepestAsset[b];
      table.totals[rest + 3] = result.bytes[b];
    }
    table.linkEnd.set(result.linkEnd, slot * urls);
    table.seenEnd.set(result.seenEnd, slot * urls);
    table.linkNumber.set(result.linkNumber, slot * links);
    table.linkCode.set(result.linkCode, slot * links);
    table.seenShard.set(result.seenShard, slot * links);
    Atomics.store(table.states, slot, DONE);
    Atomics.add(table.states, table.doneAt, 1);
    Atomics.notify(table.states, table.doneAt);
  };

  // A loop until closed: look through every table for a ready slot, starting where the last
  // look ended; sleep when there is none, until a loop thread submits one.
  let next = 0;
  while (Atomics.load(work, CLOSED) === 0) {
    const submitted = Atomics.load(work, SUBMITTED);
    let served = false;
    for (let looked = 0; looked < total && !served; looked++) {
      let slot = (next + looked) % total;
      const table = tables.find((candidate) => {
        if (slot < candidate.sizes.slots) return true;
        slot -= candidate.sizes.slots;
        return false;
      })!;
      if (Atomics.compareExchange(table.states, slot, READY, TAKEN) === READY) {
        serve(table, slot);
        next = (next + looked + 1) % total;
        served = true;
      }
    }
    if (!served) Atomics.wait(work, SUBMITTED, submitted);
  }
}

/** A loop thread's side of its slots. */
export class RingFetch {
  #slots: Slots;
  #work: Int32Array;
  #groups = new Map<number, RingGroup>();
  #places = new Map<number, RingPlace>();
  /** The group each slot holds, while it is out. */
  #groupOf: Float64Array;
  /** The group still taking batches: its number, its URLs and where its batches end. */
  #open = 0;
  #count = 0;
  #numbers: Uint32Array;
  #codes: Uint8Array;
  #depths: Uint8Array;
  #ends: number[] = [];
  #totals: SampleTotals = { sampled: 0, mismatches: 0 };
  /** Times the loop thread waited for a fetch thread. */
  waits = 0;

  constructor(share: FetchShare, work: SharedArrayBuffer) {
    this.#slots = new Slots(share);
    this.#work = new Int32Array(work);
    this.#groupOf = new Float64Array(share.sizes.slots);
    this.#numbers = new Uint32Array(share.sizes.urls);
    this.#codes = new Uint8Array(share.sizes.urls);
    this.#depths = new Uint8Array(share.sizes.urls);
  }

  /** Hand over a batch's URLs: they join the open group, which goes out when it is full. */
  submit(batch: number, urls: BatchUrls): void {
    if (urls.count > this.#numbers.length) {
      throw new Error("fetch ring: a batch larger than a group");
    }
    if (this.#count + urls.count > this.#numbers.length) this.flush();
    if (this.#count === 0) this.#groups.set(this.#open, { holders: 0, result: undefined });
    for (let i = 0; i < urls.count; i++) {
      this.#numbers[this.#count + i] = urls.numbers[i];
      this.#codes[this.#count + i] = urls.codes[i];
      this.#depths[this.#count + i] = urls.depths[i];
    }
    this.#places.set(batch, { group: this.#open, batch: this.#ends.length, first: this.#count });
    this.#groups.get(this.#open)!.holders++;
    this.#count += urls.count;
    this.#ends.push(this.#count);
  }

  /** Send the open group to the fetch threads, waiting for a free slot if there is none. */
  flush(): void {
    if (this.#count === 0) return;
    const { states, sizes } = this.#slots;
    let slot = states.subarray(0, sizes.slots).indexOf(FREE);
    // A loop: wait for results until copying one out frees a slot.
    while (slot === -1) {
      const done = Atomics.load(states, this.#slots.doneAt);
      this.drain();
      slot = states.subarray(0, sizes.slots).indexOf(FREE);
      if (slot === -1) {
        this.waits++;
        Atomics.wait(states, this.#slots.doneAt, done);
      }
    }
    const { urls } = sizes;
    this.#slots.numbers.set(this.#numbers.subarray(0, this.#count), slot * urls);
    this.#slots.codes.set(this.#codes.subarray(0, this.#count), slot * urls);
    this.#slots.depths.set(this.#depths.subarray(0, this.#count), slot * urls);
    const shapeAt = slot * (2 + urls);
    this.#slots.shape[shapeAt] = this.#count;
    this.#slots.shape[shapeAt + 1] = this.#ends.length;
    this.#slots.shape.set(this.#ends, shapeAt + 2);
    this.#groupOf[slot] = this.#open;
    Atomics.store(states, slot, READY);
    Atomics.add(this.#work, SUBMITTED, 1);
    Atomics.notify(this.#work, SUBMITTED, 1);
    this.#open++;
    this.#count = 0;
    this.#ends.length = 0;
  }

  /** Copy every finished result out of its slot, and free the slot. */
  drain(): void {
    const table = this.#slots;
    const { slots, urls, links } = table.sizes;
    for (let slot = 0; slot < slots; slot++) {
      if (Atomics.load(table.states, slot) !== DONE) continue;
      const shapeAt = slot * (2 + urls);
      const count = table.shape[shapeAt];
      const batches = table.shape[shapeAt + 1];
      const at = slot * (HEAD + PER_BATCH * urls);
      const linkCount = table.totals[at];
      const seenCount = table.totals[at + 1];
      this.#totals.sampled += table.totals[at + 2];
      this.#totals.mismatches += table.totals[at + 3];
      const group = this.#groups.get(this.#groupOf[slot]);
      if (group !== undefined && group.holders > 0) {
        const result: FetchResult = {
          outcomes: new Uint32Array(OUTCOME_COUNT * batches),
          skips: new Uint32Array(REASON_COUNT * batches),
          storedOther: new Uint32Array(batches),
          linksFound: new Uint32Array(batches),
          deepestAsset: new Uint8Array(batches),
          bytes: new Float64Array(batches),
          linkEnd: table.linkEnd.slice(slot * urls, slot * urls + count),
          seenEnd: table.seenEnd.slice(slot * urls, slot * urls + count),
          linkNumber: table.linkNumber.slice(slot * links, slot * links + linkCount),
          linkCode: table.linkCode.slice(slot * links, slot * links + linkCount),
          links: linkCount,
          seenShard: table.seenShard.slice(slot * links, slot * links + seenCount),
          seenLinks: seenCount,
          sampled: 0,
          mismatches: 0,
        };
        // A loop over the group's batches, the reverse of the fetch thread's.
        for (let b = 0; b < batches; b++) {
          const from = at + HEAD + PER_BATCH * b;
          result.outcomes.set(table.totals.subarray(from, from + OUTCOME_COUNT), OUTCOME_COUNT * b);
          result.skips.set(
            table.totals.subarray(from + OUTCOME_COUNT, from + OUTCOME_COUNT + REASON_COUNT),
            REASON_COUNT * b,
          );
          const rest = from + OUTCOME_COUNT + REASON_COUNT;
          result.storedOther[b] = table.totals[rest];
          result.linksFound[b] = table.totals[rest + 1];
          result.deepestAsset[b] = table.totals[rest + 2];
          result.bytes[b] = table.totals[rest + 3];
        }
        group.result = result;
      } else {
        this.#groups.delete(this.#groupOf[slot]);
      }
      Atomics.store(table.states, slot, FREE);
    }
  }

  /** A submitted batch's result, waiting for a fetch thread if it is not back. */
  take(batch: number): BatchWork {
    const place = this.#places.get(batch)!;
    const group = this.#groups.get(place.group)!;
    if (place.group === this.#open) this.flush();
    // A loop: copy results out, and sleep until another is done, until this one is back.
    while (group.result === undefined) {
      const done = Atomics.load(this.#slots.states, this.#slots.doneAt);
      this.drain();
      if (group.result === undefined) {
        this.waits++;
        Atomics.wait(this.#slots.states, this.#slots.doneAt, done);
      }
    }
    return { result: group.result, batch: place.batch, first: place.first };
  }

  /** The loop is done with a batch's result, or never needed it. */
  release(batch: number): void {
    const place = this.#places.get(batch);
    if (place === undefined) return;
    this.#places.delete(batch);
    const group = this.#groups.get(place.group)!;
    // A group still out keeps its entry until its result comes back (see `drain`).
    if (--group.holders === 0 && group.result !== undefined) this.#groups.delete(place.group);
  }

  /** Groups the ring still holds: out with a fetch thread, or back and not yet released. */
  get held(): number {
    return this.#groups.size;
  }

  /** What the comparisons against the text path came to, over every result copied out so far. */
  get totals(): SampleTotals {
    return this.#totals;
  }
}
