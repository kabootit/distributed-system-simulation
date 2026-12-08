/**
 * A mailbox between two threads (ADR-0008): what one thread's simulated processes send, during a
 * window of virtual time, to the processes another thread runs. The writer fills it during the
 * window and commits; after the threads meet, the reader takes everything; after they meet
 * again, the writer starts over. Writer and reader never touch it in the same phase, so it
 * needs no lock: plain arrays in shared memory, filled from the front.
 *
 * A record is a few numbers, plus two optional runs: links (a 32-bit number and 16 bits each)
 * and 16-bit values. What they mean is the sender's and receiver's business.
 */
import type { MailboxCapacity, MailboxShare, MailRecord } from "./types/mailbox.ts";

/** 64-bit fields in a record's head: time, process, seq, kind, a, b, c, d and the two runs. */
const HEAD = 12;

/** Shared memory for one mailbox. */
export function createMailboxShare(capacity: MailboxCapacity): MailboxShare {
  return {
    heads: new SharedArrayBuffer(8 * HEAD * capacity.records),
    numbers: new SharedArrayBuffer(4 * capacity.links),
    metas: new SharedArrayBuffer(2 * capacity.links),
    shorts: new SharedArrayBuffer(2 * capacity.shorts),
    counts: new SharedArrayBuffer(4 * 3),
  };
}

/**
 * Put record numbers in the order their records arrive: by arrival time, then by sending
 * process, then by that process's sequence number. No layout of threads changes that order, so
 * two records that arrive at one instant are taken the same way on any number of threads.
 */
export function sortByArrival(
  order: number[],
  times: number[],
  processes: number[],
  seqs: number[],
): void {
  order.sort((x, y) => times[x] - times[y] || processes[x] - processes[y] || seqs[x] - seqs[y]);
}

export class Mailbox {
  #heads: Float64Array;
  #counts: Int32Array;
  /** The links' numbers and the 16 bits beside each, and the 16-bit values: read by index. */
  readonly numbers: Uint32Array;
  readonly metas: Uint16Array;
  readonly shorts: Uint16Array;
  /** The writer's place: records, links and shorts so far, and where the open record's runs start. */
  #records = 0;
  #links = 0;
  #shorts = 0;
  #linkFrom = 0;
  #shortFrom = 0;

  constructor(share: MailboxShare) {
    this.#heads = new Float64Array(share.heads);
    this.#counts = new Int32Array(share.counts);
    this.numbers = new Uint32Array(share.numbers);
    this.metas = new Uint16Array(share.metas);
    this.shorts = new Uint16Array(share.shorts);
  }

  /** Writer: add a link to the record being written. */
  pushLink(number: number, meta: number): void {
    if (this.#links === this.numbers.length) throw new Error("mailbox: no room for another link");
    this.numbers[this.#links] = number;
    this.metas[this.#links++] = meta;
  }

  /** Writer: add a 16-bit value to the record being written. */
  pushShort(value: number): void {
    if (this.#shorts === this.shorts.length) throw new Error("mailbox: no room for another short");
    this.shorts[this.#shorts++] = value;
  }

  /** Writer: how many links and shorts the record being written has so far. */
  get pending(): number {
    return this.#links - this.#linkFrom + this.#shorts - this.#shortFrom;
  }

  /** Writer: close the record being written, with its fixed fields. */
  write(
    time: number,
    process: number,
    seq: number,
    kind: number,
    a = 0,
    b = 0,
    c = 0,
    d = 0,
  ): void {
    const at = HEAD * this.#records;
    if (at === this.#heads.length) throw new Error("mailbox: no room for another record");
    const heads = this.#heads;
    heads[at] = time;
    heads[at + 1] = process;
    heads[at + 2] = seq;
    heads[at + 3] = kind;
    heads[at + 4] = a;
    heads[at + 5] = b;
    heads[at + 6] = c;
    heads[at + 7] = d;
    heads[at + 8] = this.#linkFrom;
    heads[at + 9] = this.#links - this.#linkFrom;
    heads[at + 10] = this.#shortFrom;
    heads[at + 11] = this.#shorts - this.#shortFrom;
    this.#records++;
    this.#linkFrom = this.#links;
    this.#shortFrom = this.#shorts;
  }

  /** Writer: make everything written visible to the reader, before the threads meet. */
  commit(): void {
    Atomics.store(this.#counts, 0, this.#records);
  }

  /** Writer: start over, once the reader has taken everything. */
  reset(): void {
    this.#records = 0;
    this.#links = 0;
    this.#shorts = 0;
    this.#linkFrom = 0;
    this.#shortFrom = 0;
    Atomics.store(this.#counts, 0, 0);
  }

  /** Reader: how many records the writer committed. */
  get records(): number {
    return Atomics.load(this.#counts, 0);
  }

  /** Reader: record `index`'s fields into `into`. */
  read(index: number, into: MailRecord): void {
    const heads = this.#heads;
    const at = HEAD * index;
    into.time = heads[at];
    into.process = heads[at + 1];
    into.seq = heads[at + 2];
    into.kind = heads[at + 3];
    into.a = heads[at + 4];
    into.b = heads[at + 5];
    into.c = heads[at + 6];
    into.d = heads[at + 7];
    into.linkFrom = heads[at + 8];
    into.linkCount = heads[at + 9];
    into.shortFrom = heads[at + 10];
    into.shortCount = heads[at + 11];
  }
}
