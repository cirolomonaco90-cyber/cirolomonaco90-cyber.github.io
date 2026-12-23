// Chiavi delle copie per il listino (chiavi-copie.js): solo le cinque chiavi, senza doppioni, senza rete.
import test from "node:test";
import assert from "node:assert/strict";
import { keysOf, fileOf, readRows, HEADER } from "../src/chiavi-copie.js";

test("solo le chiavi, una volta sola e in ordine; fuori le carte libere Topps e le righe vuote", () => {
  const rows = [
    { c: "base1-4", g: null, l: "it", v: "HOLO", d: null },
    { c: "base1-4", g: null, l: "it", v: "HOLO", d: null },
    { c: "yg:78164", g: "yugioh", l: "ja", v: "FIRST_EDITION", d: null },
    { c: "sl:580605", g: "sealed", l: "ja", v: null, d: null },
    { c: "ecard2-H9", g: null, l: "en", v: "HOLO", d: "subtype:unlimited" },
    { c: "tt:-123456", g: "topps", l: "en", v: "NORMAL", d: null },
    { c: null, g: null, l: "it", v: "NORMAL", d: null },
    { c: "base1-1", g: null, l: null, v: "NORMAL", d: null },
  ];
  const { keys, skipped } = keysOf(rows);
  assert.equal(skipped, 3);
  assert.deepEqual(keys, [
    "base1-4\t\tit\tHOLO\t",
    "ecard2-H9\t\ten\tHOLO\tsubtype:unlimited",
    "sl:580605\tsealed\tja\tNORMAL\t",
    "yg:78164\tyugioh\tja\tFIRST_EDITION\t",
  ]);
  const text = fileOf(keys);
  assert.ok(text.startsWith(HEADER + "\n"));
  assert.equal(text.trim().split("\n").length, 5);
});

test("una variante sconosciuta o un campo con caratteri strani si saltano e si contano, le altre chiavi restano", () => {
  const r = keysOf([
    { c: "base1-4", l: "it", v: "GOLD" },
    { c: "base1-4\tx", l: "it", v: "HOLO" },
    { c: "base1-4", l: "italiano", v: "HOLO" },
    { c: "base1-4", l: "it", v: "HOLO", d: "a\nb" },
    { c: "base1-4", g: "Yu Gi", l: "it", v: "HOLO" },
    { c: "base1-2", l: "it", v: "HOLO" },
  ]);
  assert.deepEqual(r.keys, ["base1-2\t\tit\tHOLO\t"]);
  assert.equal(r.invalid, 5);
  assert.equal(r.unknownVariants, 1);
});

test("lettura a pagine, solo i campi delle chiavi, mai l'utente; un errore HTTP ferma la lettura", async () => {
  const urls = [];
  const page = (n) => Array.from({ length: n }, (_, i) => ({ c: `x-${i}`, g: null, l: "en", v: "NORMAL", d: null }));
  const pages = [page(2), page(2), page(1)];
  const fetchFn = async (url, init) => {
    urls.push([url, init.headers.Range]);
    return { ok: true, json: async () => pages.shift() };
  };
  const rows = await readRows({ key: "k", fetchFn, page: 2 });
  assert.equal(rows.length, 5);
  assert.deepEqual(urls.map((u) => u[1]), ["0-1", "2-3", "4-5"]);
  const select = decodeURIComponent(urls[0][0]).match(/select=([^&]*)/)[1];
  assert.equal(select, "c:data->>cardId,g:data->>game,l:data->>lang,v:data->>variantName,d:data->>variantDetail,e:data->>grader,o:data->>grade");
  assert.ok(!/user_id|uid|quantity|paid|binder/.test(select));
  assert.match(urls[0][0], /deleted=eq\.false/);
  await assert.rejects(readRows({ key: "k", fetchFn: async () => ({ ok: false, status: 401 }) }), /HTTP 401/);
});

test("copie gradate: ente e voto in fondo alla chiave, solo se l'app li propone", () => {
  const r = keysOf([
    { c: "base1-4", l: "it", v: "HOLO", e: "PSA", o: "10" },
    { c: "base1-4", l: "it", v: "HOLO", e: "PSA", o: "9.5" },
    { c: "base1-4", l: "it", v: "HOLO", e: "BGS", o: "9.5" },
    { c: "base1-4", l: "it", v: "HOLO", e: "XYZ", o: "10" },
  ]);
  assert.deepEqual(r.keys, ["base1-4\t\tit\tHOLO\t", "base1-4\t\tit\tHOLO\t\tBGS\t9.5", "base1-4\t\tit\tHOLO\t\tPSA\t10"]);
});
