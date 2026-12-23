import test from "node:test";
import assert from "node:assert/strict";
import { snapshotOf, readRows } from "../src/gradate-ppt.js";

test("fotografia: id, ora UTC senza millesimi e risposta del servizio; righe senza dati saltate", () => {
  const r = snapshotOf([
    { tcgplayer_id: 42382, fetched_at: "2026-11-11T23:07:50.289+00:00", data: { status: "ok", grades: { "PSA 9": { eur: 1, sales: 2 } } } },
    { tcgplayer_id: 0, fetched_at: "2026-11-11T23:07:50Z", data: {} },
    { tcgplayer_id: 5, fetched_at: "non è una data", data: {} },
    { tcgplayer_id: 6, fetched_at: "2026-11-11T23:07:50Z", data: null },
  ]);
  assert.deepEqual(Object.keys(r.snapshot), ["42382"]);
  assert.equal(r.snapshot[42382].at, "2026-11-11T23:07:50Z");
  assert.equal(r.snapshot[42382].data.grades["PSA 9"].sales, 2);
  assert.equal(r.skipped, 3);
});

test("lettura a pagine; un errore HTTP ferma la lettura", async () => {
  const pages = [[{ tcgplayer_id: 1 }, { tcgplayer_id: 2 }], [{ tcgplayer_id: 3 }]];
  const rows = await readRows({ key: "k", page: 2, fetchFn: async () => ({ ok: true, json: async () => pages.shift() }) });
  assert.equal(rows.length, 3);
  await assert.rejects(readRows({ key: "k", fetchFn: async () => ({ ok: false, status: 500 }) }), /HTTP 500/);
});
