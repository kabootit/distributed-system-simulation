/** Types for src/sim/mailbox.ts. */

/** How much one mailbox holds between two meetings of its threads. */
export interface MailboxCapacity {
  records: number;
  /** Links across all records: each a 32-bit number and 16 bits beside it. */
  links: number;
  /** 16-bit values across all records. */
  shorts: number;
}

/** A mailbox's shared memory: one writer thread, one reader thread. */
export interface MailboxShare {
  /** 64-bit floats: each record's fixed fields. */
  heads: SharedArrayBuffer;
  /** Each link's 32-bit number, and the 16 bits beside it. */
  numbers: SharedArrayBuffer;
  metas: SharedArrayBuffer;
  /** The records' 16-bit values. */
  shorts: SharedArrayBuffer;
  /** 32-bit integers: how many records, links and shorts the writer has put in. */
  counts: SharedArrayBuffer;
}

/**
 * One record read from a mailbox: when it arrives, which process sent it and that process's
 * sequence number for it, its kind, four numbers whose meaning the kind sets, and where its
 * links and shorts sit in the mailbox's arrays.
 */
export interface MailRecord {
  time: number;
  process: number;
  seq: number;
  kind: number;
  a: number;
  b: number;
  c: number;
  d: number;
  linkFrom: number;
  linkCount: number;
  shortFrom: number;
  shortCount: number;
}
