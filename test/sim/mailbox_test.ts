import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { createMailboxShare, Mailbox, sortByArrival } from "../../src/sim/mailbox.ts";
import type { MailboxCapacity, MailRecord } from "../../src/sim/types/mailbox.ts";

const CAPACITY: MailboxCapacity = { records: 4, links: 6, shorts: 5 };

const blank = (): MailRecord => ({
  time: 0,
  process: 0,
  seq: 0,
  kind: 0,
  a: 0,
  b: 0,
  c: 0,
  d: 0,
  linkFrom: 0,
  linkCount: 0,
  shortFrom: 0,
  shortCount: 0,
});

/**
 * Write records as a sender does: a record's links and shorts first, then its fixed fields. A
 * record here is its fixed fields, its links (number and 16 bits) and its 16-bit values.
 */
function write(
  mailbox: Mailbox,
  records: { head: number[]; links: [number, number][]; shorts: number[] }[],
): void {
  records.forEach(({ head, links, shorts }) => {
    links.forEach(([number, meta]) => mailbox.pushLink(number, meta));
    shorts.forEach((value) => mailbox.pushShort(value));
    const [time, process, seq, kind, a, b, c, d] = head;
    mailbox.write(time, process, seq, kind, a, b, c, d);
  });
}

/** Everything the reader finds, in the shape the test wrote it. */
function readAll(mailbox: Mailbox): Parameters<typeof write>[1] {
  const into = blank();
  return Array.from({ length: mailbox.records }, (_, index) => {
    mailbox.read(index, into);
    const { linkFrom, linkCount, shortFrom, shortCount } = into;
    return {
      head: [into.time, into.process, into.seq, into.kind, into.a, into.b, into.c, into.d],
      links: Array.from(
        { length: linkCount },
        (_, i): [number, number] => [mailbox.numbers[linkFrom + i], mailbox.metas[linkFrom + i]],
      ),
      shorts: Array.from(mailbox.shorts.subarray(shortFrom, shortFrom + shortCount)),
    };
  });
}

const RECORDS: Parameters<typeof write>[1] = [
  { head: [5_000.5, 3, 0, 1, 7, 8, 9, 10], links: [[4_000_000_000, 0xffff], [1, 2]], shorts: [] },
  { head: [5_000.5, 3, 1, 2, 0, 0, 0, 0], links: [], shorts: [] },
  { head: [9_000, 1, 0, 1, 2 ** 40, 0, 0, 0], links: [[7, 8]], shorts: [65_535, 0, 12] },
];

Deno.test("a mailbox gives the reader each record as written, in order, through shared memory", () => {
  const share = createMailboxShare(CAPACITY);
  const writer = new Mailbox(share);
  const reader = new Mailbox(share);
  write(writer, RECORDS);
  writer.commit();
  deepStrictEqual(readAll(reader), RECORDS);
});

Deno.test("the reader sees nothing before the writer commits, and nothing after it starts over", () => {
  const share = createMailboxShare(CAPACITY);
  const writer = new Mailbox(share);
  const reader = new Mailbox(share);
  write(writer, RECORDS.slice(0, 1));
  strictEqual(reader.records, 0, "written, not yet committed");
  writer.commit();
  strictEqual(reader.records, 1);
  writer.reset();
  strictEqual(reader.records, 0);
  write(writer, RECORDS.slice(2));
  writer.commit();
  deepStrictEqual(readAll(reader), RECORDS.slice(2), "the next window fills it from the front");
});

Deno.test("the open record's size counts its links and shorts, and closes with the record", () => {
  const mailbox = new Mailbox(createMailboxShare(CAPACITY));
  strictEqual(mailbox.pending, 0);
  mailbox.pushLink(1, 2);
  mailbox.pushShort(3);
  mailbox.pushShort(4);
  strictEqual(mailbox.pending, 3);
  mailbox.write(0, 0, 0, 0);
  strictEqual(mailbox.pending, 0);
});

Deno.test("records are taken by arrival time, then sending process, then that process's sequence", () => {
  // Records 0 to 5; 1, 3 and 4 arrive at one instant, 3 and 4 from one process.
  const times = [9, 5, 2, 5, 5, 7];
  const processes = [0, 2, 9, 1, 1, 0];
  const seqs = [0, 0, 0, 9, 8, 1];
  const order = [0, 1, 2, 3, 4, 5];
  sortByArrival(order, times, processes, seqs);
  deepStrictEqual(order, [2, 4, 3, 1, 5, 0]);
  const reversed = [5, 4, 3, 2, 1, 0];
  sortByArrival(reversed, times, processes, seqs);
  deepStrictEqual(reversed, order, "whatever order the mailboxes were read in");
});

Deno.test("a full mailbox refuses another link, short or record", () => {
  const full = (): Mailbox => {
    const mailbox = new Mailbox(createMailboxShare(CAPACITY));
    Array.from({ length: CAPACITY.links }, (_, i) => mailbox.pushLink(i, i));
    Array.from({ length: CAPACITY.shorts }, (_, i) => mailbox.pushShort(i));
    Array.from({ length: CAPACITY.records }, (_, i) => mailbox.write(i, 0, i, 0));
    return mailbox;
  };
  throws(() => full().pushLink(0, 0), /no room for another link/);
  throws(() => full().pushShort(0), /no room for another short/);
  throws(() => full().write(0, 0, 0, 0), /no room for another record/);
  const emptied = full();
  emptied.reset();
  emptied.pushLink(0, 0);
  emptied.write(0, 0, 0, 0);
  emptied.commit();
  strictEqual(emptied.records, 1, "after a reset there is room again");
});
