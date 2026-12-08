import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { LinkStore } from "../../src/crawl/link_store.ts";
import { createMailboxShare, Mailbox } from "../../src/sim/mailbox.ts";
import type { MailRecord } from "../../src/sim/types/mailbox.ts";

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
 * Send records through a mailbox into the store, as one window does; returns their slots. A
 * record has `links` links and `shards` shards, each value made from `base`.
 */
function put(
  store: LinkStore,
  sent: { base: number; links: number; shards: number }[],
): number[] {
  const links = sent.reduce((sum, record) => sum + record.links, 0);
  const shorts = sent.reduce((sum, record) => sum + record.shards, 0);
  const mailbox = new Mailbox(createMailboxShare({ records: sent.length, links, shorts }));
  sent.forEach(({ base, links, shards }, index) => {
    // A link's 16 bits: its code in the low byte, its depth in the high byte.
    Array.from(
      { length: links },
      (_, i) => mailbox.pushLink(base + i, ((base + i) % 251) | (((base + i) % 13) << 8)),
    );
    Array.from({ length: shards }, (_, i) => mailbox.pushShort((base + i) % 65_536));
    mailbox.write(0, 0, index, 0, base, base + 0.5, base + 2 ** 40);
  });
  mailbox.commit();
  const record = blank();
  return sent.map((_, index) => {
    mailbox.read(index, record);
    return store.put(mailbox, record);
  });
}

/** What the store holds for a slot, in the terms `put` wrote it. */
function held(store: LinkStore, slot: number): unknown {
  const chunk = store.chunk(slot);
  const from = store.linkFrom(slot);
  const to = from + store.linkCount(slot);
  const shardFrom = store.shardFrom(slot);
  return {
    numbers: Array.from(chunk.numbers.subarray(from, to)),
    codes: Array.from(chunk.codes.subarray(from, to)),
    depths: Array.from(chunk.depths.subarray(from, to)),
    shards: Array.from(chunk.shards.subarray(shardFrom, shardFrom + store.shardCount(slot))),
    abc: [store.a(slot), store.b(slot), store.c(slot)],
  };
}

/** What `held` must give for a record. */
function expected({ base, links, shards }: Parameters<typeof put>[1][number]): unknown {
  const numbers = Array.from({ length: links }, (_, i) => base + i);
  return {
    numbers,
    codes: numbers.map((n) => n % 251),
    depths: numbers.map((n) => n % 13),
    shards: Array.from({ length: shards }, (_, i) => (base + i) % 65_536),
    abc: [base, base + 0.5, base + 2 ** 40],
  };
}

Deno.test("the store keeps each record's links, depths, shards and numbers after the mailbox is reused", () => {
  const store = new LinkStore();
  const first = [{ base: 10, links: 3, shards: 2 }, { base: 500, links: 0, shards: 4 }];
  const second = [{ base: 70_000, links: 5, shards: 0 }];
  const slots = [...put(store, first), ...put(store, second)];
  strictEqual(store.held, 3);
  [...first, ...second].forEach((record, i) =>
    deepStrictEqual(held(store, slots[i]), expected(record), `record ${i}`)
  );
});

Deno.test("a freed slot goes to the next record, and the others keep what they hold", () => {
  const store = new LinkStore();
  const sent = [1, 2, 3].map((base) => ({ base: base * 100, links: 4, shards: 4 }));
  const [a, b, c] = put(store, sent);
  store.free(b);
  strictEqual(store.held, 2);
  const [d] = put(store, [{ base: 900, links: 2, shards: 1 }]);
  strictEqual(d, b, "the freed slot is taken again");
  deepStrictEqual(held(store, a), expected(sent[0]));
  deepStrictEqual(held(store, c), expected(sent[2]));
  deepStrictEqual(held(store, d), expected({ base: 900, links: 2, shards: 1 }));
});

Deno.test("records past one chunk's room start another, and a chunk of freed records is reused", () => {
  const store = new LinkStore();
  // 40,000 links a record: two fill a chunk of 65,536, so every second record opens a chunk.
  const sent = [1, 2, 3, 4].map((base) => ({ base: base * 1_000, links: 40_000, shards: 1 }));
  const slots = put(store, sent);
  const chunks = slots.map((slot) => store.chunk(slot));
  strictEqual(new Set(chunks).size, 4, "each record of this size gets a chunk");
  sent.forEach((record, i) => deepStrictEqual(held(store, slots[i]), expected(record)));
  store.free(slots[0]);
  const [again] = put(store, [{ base: 5_000, links: 40_000, shards: 1 }]);
  strictEqual(store.chunk(again), chunks[0], "the freed chunk comes back");
  deepStrictEqual(held(store, again), expected({ base: 5_000, links: 40_000, shards: 1 }));
  deepStrictEqual(held(store, slots[1]), expected(sent[1]), "a live record's chunk is untouched");
});

Deno.test("a record larger than a chunk gets room of its own", () => {
  const store = new LinkStore();
  const large = { base: 3, links: 70_000, shards: 300_000 };
  const [slot] = put(store, [large]);
  deepStrictEqual(held(store, slot), expected(large));
});

Deno.test("the store grows past the records it starts with room for", () => {
  const store = new LinkStore();
  const sent = Array.from({ length: 5_000 }, (_, i) => ({ base: i, links: 1, shards: 1 }));
  const slots = put(store, sent);
  strictEqual(store.held, 5_000);
  strictEqual(
    slots.every((slot, i) =>
      JSON.stringify(held(store, slot)) === JSON.stringify(expected(sent[i]))
    ),
    true,
  );
});
