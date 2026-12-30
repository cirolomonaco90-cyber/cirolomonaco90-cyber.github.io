// Dati aggiunti dopo la verifica dei prezzi in vendita del 28 dicembre 2026: gradate eBay divise per versione e offerte
// giapponesi per condizione.
import { test } from "node:test";
import assert from "node:assert/strict";
import { conditionRows, withPrices } from "../src/asia.js";
import { CRITERIO_GRADATE, bucketPrices, gradesToSplit, plan, versionOf } from "../src/ebay-prezzi.js";
import { conditionsOn } from "../src/stats.js";
import { gradedPoints } from "../src/storico-gradate.js";

/** Con la divisione delle gradate accesa (EBAY_GRADATE_VERSIONE=1): di partenza è spenta. */
function accesa(fn) {
  const before = process.env.EBAY_GRADATE_VERSIONE;
  process.env.EBAY_GRADATE_VERSIONE = "1";
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.EBAY_GRADATE_VERSIONE;
    else process.env.EBAY_GRADATE_VERSIONE = before;
  }
}

test("offerte giapponesi per condizione: in un campo a parte, le righe non cambiano", () => {
  const offer = (price, condition, extra = {}) => ({ price, currency: "EUR", condition, reverse: null, firstEdition: null, graded: false, bundle: 1, quantity: 1, ...extra });
  const offers = new Map([
    [7, [offer(100, "Near Mint"), offer(120, "Near Mint"), offer(60, "Moderately Played"), offer(900, "Near Mint", { graded: true }), offer(10000, "Near Mint")]],
    [8, [offer(5, "Played")]],
  ]);
  const rows = [["001", "Pidgeot", null, 7, null, [11]], ["002", "Fearow", null, 8, null, []], ["003", "Abra", null, 9, null, []]];
  assert.deepEqual(conditionRows(rows, offers), { 7: { NM: [110, 2], GD: [60, 1] }, 8: { PL: [5, 1] } });
  assert.deepEqual(conditionRows(rows, null), {}, "offerte non lette");
  assert.equal(withPrices(rows, new Map(), offers)[0].length, 10, "formato delle righe che leggono le app di oggi");
  // Il campo "cond" (e "c1" degli altri giochi) si scrive solo quando si accende.
  assert.equal(conditionsOn({}), false);
  assert.equal(conditionsOn({ PREZZI_CONDIZIONI: "0" }), false);
  assert.equal(conditionsOn({ PREZZI_CONDIZIONI: "1" }), true);
});

test("gradate delle carte Pokémon divise per versione, col secchio di tutte per le app di prima", () => {
  const item = (title, price) => ({ title, price, currency: "EUR" });
  const p = { id: "lc-11", kind: "card", name: "Gengar", number: "11", total: 110, value: 900 };
  const listings = [
    item("Gengar 11/110 Legendary Collection Reverse Holo PSA 9 ENG", 3050),
    item("Gengar 11/110 Legendary Collection Rev Holo PSA 9 ENG", 3200),
    item("Gengar 11/110 Legendary Collection Holo PSA 9 ENG", 2600),
    item("Gengar 11/110 Legendary Collection PSA 8 ENG", 300),
  ];
  // Spenta: i soli secchi di prima.
  assert.deepEqual(bucketPrices(listings, p), { "en|g:PSA 9": [3050, 3], "en|g:PSA 8": [300, 1] });
  const b = accesa(() => bucketPrices(listings, p));
  assert.deepEqual(b["en|g:PSA 9"], [3050, 3]);
  assert.deepEqual(b["en|g:PSA 9|r"], [3125, 2]);
  assert.deepEqual(b["en|g:PSA 9|n"], [2600, 1]);
  assert.deepEqual(b["en|g:PSA 8"], [300, 1]);
  assert.ok(!("en|g:PSA 8|n" in b), "tutte senza versione: la divisione non si scrive");
  assert.equal(versionOf("Lugia 9/111 1st Edition PSA 9"), "1");
  assert.equal(versionOf("Charizard 4/102 Shadowless 1st Edition PSA 5"), "1");
  assert.equal(versionOf("Charizard 4/102 Shadowless PSA 5"), "s");
  assert.equal(versionOf("Gengar SWSH241 Staff Prerelease PSA 10"), "st");
  // Giochi CardTrader: la gradata non dipende dalla stampa, un secchio solo.
  const ct = accesa(() => bucketPrices([item("Pikachu 11 1st Edition PSA 9 ENG", 50)], { id: "db:1", kind: "card", ct: 1, name: "Pikachu", number: "11" }));
  assert.deepEqual(Object.keys(ct), ["en|g:PSA 9"]);
});

test("criterio delle gradate per versione: subito solo le carte con altre versioni, care o in collezione", () => {
  const today = 200;
  const card = (id, value) => ({ id, kind: "card", name: "X", number: "1", value });
  const u = [card("a", 100), card("b", 100), card("c", 10), card("d", 10), card("e", 100)];
  const mixed = { "en|g:PSA 9": [500, 3], "en|r": [90, 2] };
  const state = {
    a: { d: today, c: 3, b: mixed },
    b: { d: today, c: 3, b: { "en|g:PSA 9": [500, 3], "en|n": [90, 2] } },
    c: { d: today, c: 3, b: mixed },
    d: { d: today, c: 3, b: mixed },
    e: { d: today, c: CRITERIO_GRADATE, b: mixed },
  };
  // Spenta: nessuna ricerca in più, nemmeno per le carte in collezione.
  assert.deepEqual(plan(u, state, new Set(["d"]), today), []);
  assert.equal(gradesToSplit(u[2], state.c), false);
  accesa(() => {
    assert.deepEqual(plan(u, state, new Set(["d"]), today).map((p) => p.id), ["d", "a"]);
    assert.equal(gradesToSplit(u[2], state.c), true);
    assert.equal(gradesToSplit(u[1], state.b), false);
  });
});

test("storico delle gradate: i secchi divisi per versione non diventano voti", () => {
  const points = gradedPoints({ p: { "lc-11": { d: 200, b: { "en|g:PSA 9": [3000, 3], "en|g:PSA 9|r": [3100, 2] } } } });
  assert.deepEqual(points.map((x) => x.key), ["en|PSA 9"]);
});
