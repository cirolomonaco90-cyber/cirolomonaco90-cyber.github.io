import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCmPrices, cardLine, lineParts, variantProduct, tcgBlock, hasTcgPrices, FIELDS, applyOwnProducts, loadTcgplayer } from "../src/cm-prezzi.js";
import { compactCard, compactVariant, compactTcgplayer, cardFlags, scan, needsFetch, FORMAT, RECHECK_DAYS, TCGPLAYER_DAYS } from "../src/tcgdex-scan.js";

// Charizard del Set Base e di Vivid Voltage, risposte reali di TCGdex (novembre 2026), ridotte.
const charizardBase = compactCard({
  id: "base1-4", localId: "4", name: "Charizard", set: { id: "base1" },
  thirdParty: { cardmarket: 273699 },
  pricing: { cardmarket: { idProduct: 273699, avg: 458.1, low: 99, trend: 441.22, avg1: 134.5, avg7: 390.77, avg30: 457.47, "trend-holo": 123.63 }, tcgplayer: null },
  variants_detailed: [
    { type: "holo", subtype: "unlimited", size: "standard", thirdParty: { cardmarket: 273699 }, pricing: { cardmarket: { idProduct: 273699, trend: 441.22 } } },
    { type: "holo", subtype: "shadowless", size: "standard", stamp: ["1st-edition"], thirdParty: { cardmarket: 660224 }, pricing: { cardmarket: { idProduct: 660224, trend: 3843.13 } } },
    { type: "holo", subtype: "1999-2000-copyright", size: "standard" },
  ],
});
const charizardVivid = compactCard({
  id: "swsh4-25", localId: "25", name: "Charizard", set: { id: "swsh4" },
  thirdParty: { cardmarket: 511545 },
  pricing: { cardmarket: { idProduct: 511545, trend: 5.18 } },
  variants_detailed: [
    { type: "normal", size: "standard", thirdParty: { cardmarket: 511545 }, pricing: { cardmarket: { idProduct: 511545, trend: 5.18 } } },
    { type: "holo", size: "standard", foil: "cracked-ice", thirdParty: { cardmarket: 547881 }, pricing: { cardmarket: { idProduct: 547881, trend: 15.1 } } },
    // Prodotto collegato ma senza prezzi su TCGdex.
    { type: "reverse", size: "jumbo", thirdParty: { cardmarket: 999 } },
  ],
});
const guide = {
  createdAt: "2026-11-02T02:49:43+0100",
  priceGuides: [
    { idProduct: 273699, idCategory: 51, avg: 458.1, low: 99, trend: 441.22, avg1: 134.5, avg7: 390.77, avg30: 457.47, "avg-holo": null, "low-holo": null, "trend-holo": 123.63, "avg1-holo": 207.4, "avg7-holo": 129.55, "avg30-holo": 202.71 },
    { idProduct: 660224, idCategory: 51, avg: 3400, low: 979, trend: 3843.13, avg1: 3800, avg7: 2725.38, avg30: 2456.05, "avg-holo": null, "low-holo": null, "trend-holo": 0, "avg1-holo": null, "avg7-holo": null, "avg30-holo": null },
    { idProduct: 511545, idCategory: 51, avg: 2.54, low: 1, trend: 5.18, avg1: 1.5, avg7: 7.26, avg30: 3.79, "avg-holo": 3.01, "low-holo": 1.99, "trend-holo": 2.86, "avg1-holo": 2.22, "avg7-holo": 3, "avg30-holo": 3.09 },
    { idProduct: 547881, idCategory: 51, avg: 15.15, low: 3.5, trend: 15.1, avg1: 14.3, avg7: 19.49, avg30: 14.81, "avg-holo": null, "low-holo": null, "trend-holo": 0, "avg1-holo": null, "avg7-holo": null, "avg30-holo": null },
    // Nel listino ma senza nessun prezzo: come su TCGdex, che non dà il blocco dei prezzi.
    { idProduct: 999, idCategory: 51, avg: null, low: null, trend: null, avg1: null, avg7: null, avg30: null, "avg-holo": null, "low-holo": null, "trend-holo": null, "avg1-holo": null, "avg7-holo": null, "avg30-holo": null },
    { idProduct: 123, idCategory: 51, avg: 1, low: 1, trend: 1 }, // non usato da nessuna carta
    { idProduct: 787561, idCategory: 51, avg: 0.03, trend: 0.03 },
  ],
};

test("varianti compatte: tipo, prodotto e dettagli come li legge l'app", () => {
  assert.deepEqual(charizardBase.vd, [
    "holo:273699|subtype:unlimited",
    "holo:660224|subtype:shadowless|stamp:1st-edition",
    "holo:|subtype:1999-2000-copyright",
  ]);
  assert.deepEqual(charizardVivid.vd, ["normal:511545", "holo:547881|foil:cracked-ice", "reverse:999!|size:jumbo"]);
  assert.equal(compactVariant({ type: "holo", size: "standard", stamp: ["staff", "pre-release"], foil: "cosmos" }), "holo:|stamp:staff|stamp:pre-release|foil:cosmos");
  assert.equal(variantProduct("reverse:999!|size:jumbo"), 999);
  assert.equal(variantProduct("holo:|subtype:x"), null);
  assert.equal(charizardBase.tp, false);
  assert.equal(charizardBase.pr, true);
});

test("riga della carta: prodotto principale e varianti", () => {
  assert.equal(cardLine(charizardBase), "273699;holo:273699|subtype:unlimited;holo:660224|subtype:shadowless|stamp:1st-edition;holo:|subtype:1999-2000-copyright");
  assert.equal(cardLine(charizardBase, { variants: false }), "273699");
  // Carta senza prodotto e senza varianti; carta salvata da uno script vecchio (senza vd); carta con prezzi TCGplayer.
  assert.equal(cardLine({ id: "x", cm: null, vd: [] }), "");
  assert.equal(cardLine({ id: "x", cm: 5 }), null);
  assert.equal(cardLine({ id: "x", cm: 5, vd: [], tp: true }), null);
  assert.equal(compactCard({ id: "y", pricing: { cardmarket: { idProduct: 1 }, tcgplayer: { normal: { marketPrice: 2 } } } }).tp, true);
});

test("file dei prezzi: carte, prodotti usati e listino con gli zeri di TCGdex", () => {
  const ja = compactCard({ id: "SV7a-001", localId: "001", pricing: { cardmarket: { idProduct: 787561, avg: 0.03, trend: 0.03 } }, variants_detailed: [{ type: "normal" }] });
  // Stesso id in giapponese e in inglese (Neo Destiny): sono due carte diverse, la giapponese non prende niente dall'inglese.
  const jaSame = compactCard({ id: "swsh4-25", localId: "25", pricing: { cardmarket: { idProduct: 555 } }, variants_detailed: [{ type: "holo", thirdParty: { cardmarket: 556 } }] });
  const jaEmpty = compactCard({ id: "base1-4", localId: "4", variants_detailed: [] });
  const { out, stats } = buildCmPrices([charizardBase, charizardVivid], guide, [ja, jaSame, jaEmpty]);
  assert.equal(out.v, 1);
  assert.equal(out.guide, "2026-11-02T02:49:43+0100");
  assert.equal(Object.keys(out.c).length, 2);
  assert.deepEqual(out.j, {
    "SV7a-001": "787561",
    "swsh4-25": "555",
    "base1-4": "",
  });
  assert.deepEqual(out.p[273699], [458.1, 99, 441.22, 134.5, 390.77, 457.47, 0, 0, 123.63, 207.4, 129.55, 202.71]);
  assert.deepEqual(out.p[660224], [3400, 979, 3843.13, 3800, 2725.38, 2456.05]); // gli zeri finali si tolgono
  assert.equal(out.p[999], undefined); // nel listino senza nessun prezzo: come se non ci fosse
  assert.deepEqual(out.p[787561], [0.03, 0, 0.03]);
  assert.equal(out.p[123], undefined);
  assert.equal(FIELDS.length, 12);
  assert.deepEqual(stats, { noSource: 1, cards: 2, ja: 3, tcg: 0, jaTcg: 0, blocks: 0, filled: 0, gallery: 0, manual: 0, worldsLinks: 0, variants: 0, jaFixed: 0, worlds: 0, finishes: 0, skipped: 0, products: 7, priced: 5 });
  // Senza prezzi TCGplayer il file è quello di prima, con le tabelle nuove vuote.
  assert.deepEqual([out.ct, out.jt, out.t], [{}, {}, []]);
  // Prodotto con solo zeri nel listino: resta, vuoto (TCGdex dà il blocco dei prezzi, tutto a zero).
  const zero = buildCmPrices([compactCard({ id: "z", pricing: { cardmarket: { idProduct: 7, trend: 0 } } })], { priceGuides: [{ idProduct: 7, trend: 0, avg: null }] });
  assert.deepEqual(zero.out.p[7], []);
});

test("scansione TCGdex: le carte lette senza prodotto Cardmarket si ricontrollano ogni notte", () => {
  const today = 20766;
  // Lugia della Collezione Classica del 30°, letta il 2 novembre quando TCGdex non la collegava ancora a Cardmarket.
  const senza = { id: "30th-c-029", f: FORMAT, vd: ["normal:"], cm: null, tp: false, ck: today - RECHECK_DAYS };
  assert.equal(needsFetch(senza, today), true);
  assert.equal(needsFetch({ ...senza, ck: today }, today), false);
  // Letta da una versione che non scriveva il giorno: si ricontrolla subito.
  assert.equal(needsFetch({ ...senza, ck: undefined }, today), true);
  // Col prodotto resta in cache fino al lunedì.
  assert.equal(needsFetch({ ...senza, cm: 907945, ck: 0 }, today), false);
  // Con i prezzi TCGplayer si rilegge ogni notte (cambiano ogni giorno e il file dei prezzi li riporta), con o senza prodotto.
  assert.equal(TCGPLAYER_DAYS, 1);
  assert.equal(needsFetch({ ...senza, tp: true, ck: today - 1 }, today), true);
  assert.equal(needsFetch({ ...senza, cm: 907945, tp: true, ck: today - 1 }, today), true);
  assert.equal(needsFetch({ ...senza, cm: 907945, tp: true, ck: today }, today), false);
  assert.equal(RECHECK_DAYS, 1);
  // Mai letta o in un formato vecchio: si scarica.
  assert.equal(needsFetch(undefined, today), true);
  assert.equal(needsFetch({ ...senza, cm: 1, f: FORMAT - 1 }, today), true);
});

// Charizard di Vivid Voltage e del Set Base con i prezzi TCGplayer, risposte reali di TCGdex del 9 novembre 2026 (ridotte):
// la carta e le varianti dello stesso prodotto TCGplayer hanno lo stesso blocco; la cracked ice e le shadowless nessuno.
const TP_VIVID = {
  unit: "USD", updated: "2026-11-08T23:49:47.143Z",
  "reverse-holofoil": { productId: 226395, lowPrice: 1.2, midPrice: 4.69, highPrice: 29.99, marketPrice: 4.51, directLowPrice: 4.75 },
  normal: { productId: 226395, lowPrice: 1.5, midPrice: 3.91, highPrice: 82.32, marketPrice: 3.74, directLowPrice: 4.68 },
};
const vividTcg = {
  id: "swsh4-25", localId: "25", name: "Charizard", set: { id: "swsh4" },
  thirdParty: { cardmarket: 511545 },
  pricing: { cardmarket: { idProduct: 511545, trend: 6.19 }, tcgplayer: TP_VIVID },
  variants_detailed: [
    { type: "normal", size: "standard", thirdParty: { cardmarket: 511545, tcgplayer: 226395 }, pricing: { cardmarket: { idProduct: 511545, trend: 6.19 }, tcgplayer: TP_VIVID } },
    { type: "holo", size: "standard", foil: "cracked-ice", thirdParty: { cardmarket: 547881 }, pricing: { cardmarket: { idProduct: 547881, trend: 15.1 }, tcgplayer: null } },
    { type: "reverse", size: "standard", thirdParty: { cardmarket: 511545, tcgplayer: 226395 }, pricing: { cardmarket: { idProduct: 511545, trend: 6.19 }, tcgplayer: TP_VIVID } },
  ],
};
const TP_BASE = { unit: "USD", updated: "2026-11-08T23:50:19.666Z", holofoil: { productId: 42382, lowPrice: 475, midPrice: 652.04, highPrice: 3499.1, marketPrice: 987.13, directLowPrice: 1499.09 } };
const baseTcg = {
  id: "base1-4", localId: "4", name: "Charizard", set: { id: "base1" },
  pricing: { cardmarket: { idProduct: 273699, trend: 353.78 }, tcgplayer: TP_BASE },
  variants_detailed: [
    { type: "holo", subtype: "unlimited", size: "standard", thirdParty: { cardmarket: 273699, tcgplayer: 42382 }, pricing: { cardmarket: { idProduct: 273699, trend: 353.78 }, tcgplayer: TP_BASE } },
    { type: "holo", subtype: "shadowless", size: "standard", stamp: ["1st-edition"], thirdParty: { tcgplayer: 106999, cardmarket: 660224 }, pricing: { cardmarket: { idProduct: 660224, trend: 3843.13 }, tcgplayer: null } },
    { type: "holo", subtype: "1999-2000-copyright", size: "standard" },
  ],
};

test("prezzi TCGplayer di TCGdex in breve: mercato e medio per versione, in dollari", () => {
  assert.deepEqual(compactTcgplayer(vividTcg.pricing), { "reverse-holofoil": [4.51, 4.69], normal: [3.74, 3.91] });
  assert.equal(compactTcgplayer({ cardmarket: { idProduct: 1 }, tcgplayer: null }), null);
  assert.equal(compactTcgplayer({ tcgplayer: { unit: "USD", updated: "2026-11-08" } }), null);
  // Un campo che manca resta "manca", non zero: l'app passa dal prezzo di mercato al medio solo se il primo non c'è.
  assert.deepEqual(compactTcgplayer({ tcgplayer: { holofoil: { marketPrice: null, midPrice: 12.5 }, normal: { marketPrice: 0, midPrice: 1 }, "1st-edition": {} } }), {
    holofoil: [null, 12.5], normal: [0, 1], "1st-edition": [null, null],
  });
  const c = compactCard(vividTcg);
  assert.equal(c.f, FORMAT);
  assert.equal(c.tp, true);
  assert.deepEqual(c.tpp, { "reverse-holofoil": [4.51, 4.69], normal: [3.74, 3.91] });
  // Una voce per variante dettagliata, nello stesso ordine di "vd".
  assert.deepEqual(c.vt, [c.tpp, null, c.tpp]);
  assert.deepEqual(c.vd, ["normal:511545|tp:226395", "holo:547881|foil:cracked-ice", "reverse:511545|tp:226395"]);
  // Carta senza prezzi TCGplayer: niente campi in più.
  assert.equal("tpp" in charizardBase || "vt" in charizardBase, false);
  assert.equal(tcgBlock(c.tpp), "reverse-holofoil=4.51/4.69,normal=3.74/3.91");
  assert.equal(tcgBlock({ holofoil: [null, 12.5], normal: [3.74, null], "1st-edition": [null, null], zero: [0, 0] }), "holofoil=/12.5,normal=3.74,1st-edition=,zero=0/0");
});

test("file dei prezzi: le carte con prezzi TCGplayer in tabelle a parte, che le app vecchie non leggono", () => {
  const vivid = compactCard(vividTcg);
  const base = compactCard(baseTcg);
  assert.equal(hasTcgPrices(vivid), true);
  assert.equal(hasTcgPrices(charizardBase), false);
  // Senza la tabella dei blocchi (o letta da uno script vecchio, senza i prezzi) la carta resta fuori, come prima.
  assert.equal(cardLine(vivid), null);
  assert.equal(cardLine({ ...vivid, tpp: undefined, vt: undefined }, { ref: () => 0 }), null);
  const plain = compactCard({ id: "xy1-1", pricing: { cardmarket: { idProduct: 273699, trend: 1 } }, variants_detailed: [{ type: "normal", thirdParty: { cardmarket: 273699, tcgplayer: 5 }, pricing: { cardmarket: { idProduct: 273699, trend: 1 } } }] });
  // Giapponesi: solo il blocco della carta; una con lo stesso id di una inglese non prende né prodotto né prezzi suoi.
  const ja = compactCard({ id: "SV7a-001", localId: "001", pricing: { cardmarket: { idProduct: 787561, trend: 0.03 }, tcgplayer: { normal: { productId: 9, marketPrice: 0.11, midPrice: 0.2 } } } });
  const jaPlain = compactCard({ id: "SV7a-002", localId: "002", pricing: { cardmarket: { idProduct: 787561, trend: 0.03 } } });
  const jaSame = compactCard({ id: "base1-4", localId: "4", variants_detailed: [] });
  const { out, stats } = buildCmPrices([vivid, base, plain], guide, [ja, jaPlain, jaSame]);
  // Le app fino alla 0.9.172 leggono solo c, j e p: lì restano le carte senza prezzi TCGplayer.
  assert.deepEqual(out.c, { "xy1-1": "273699;normal:273699|tp:5" });
  assert.deepEqual(out.j, { "SV7a-002": "787561", "base1-4": "" });
  assert.deepEqual(out.t, ["reverse-holofoil=4.51/4.69,normal=3.74/3.91", "holofoil=987.13/652.04", "normal=0.11/0.2"]);
  assert.deepEqual(out.ct, {
    "swsh4-25": "511545|t:0;normal:511545|tp:226395|t:0;holo:547881|foil:cracked-ice;reverse:511545|tp:226395|t:0",
    "base1-4": "273699|t:1;holo:273699|subtype:unlimited|tp:42382|t:1;holo:660224|subtype:shadowless|stamp:1st-edition|tp:106999;holo:|subtype:1999-2000-copyright",
  });
  assert.deepEqual(out.jt, { "SV7a-001": "787561|t:2" });
  // I prodotti Cardmarket delle carte con prezzi TCGplayer entrano nel listino del file.
  assert.deepEqual(Object.keys(out.p).map(Number).sort((a, b) => a - b), [273699, 511545, 547881, 660224, 787561]);
  assert.deepEqual(stats, { noSource: 1, cards: 3, ja: 3, tcg: 2, jaTcg: 1, blocks: 3, filled: 0, gallery: 0, manual: 0, worldsLinks: 0, variants: 0, jaFixed: 0, worlds: 0, finishes: 0, skipped: 0, products: 5, priced: 5 });
  // Posizioni in base 36.
  const many = Array.from({ length: 40 }, (_, i) => compactCard({ id: `m-${i}`, pricing: { tcgplayer: { normal: { marketPrice: i + 1 } } } }));
  assert.equal(buildCmPrices(many, { priceGuides: [] }).out.ct["m-37"], "|t:11");
});

test("scansione TCGdex: scadenza e giro completo tengono i dati di prima per le carte non lette", async () => {
  const today = 20766;
  const now = today * 86_400_000;
  const old = (id, extra = {}) => ({ ...compactCard({ id, pricing: { cardmarket: { idProduct: 1 } } }), ck: today - 1, ...extra });
  const cache = { a: old("a", { tp: true, tpp: { normal: [1, 1] } }), b: old("b"), gone: old("gone") };
  const getList = async () => [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  const asked = [];
  const getCard = async (lang, id) => {
    asked.push(id);
    if (id === "d") throw new Error("503");
    return { id, pricing: { cardmarket: { idProduct: 2 }, tcgplayer: { normal: { marketPrice: 2, midPrice: 3 } } } };
  };
  const log = [];
  // Giro normale: le carte nuove prima, poi quella con prezzi TCGplayer; "b" (col prodotto) resta com'è.
  const out = await scan(cache, { now, concurrency: 1, getList, getCard, log: (s) => log.push(s) });
  assert.deepEqual(asked, ["c", "d", "a"]);
  assert.deepEqual(out.a.tpp, { normal: [2, 3] });
  assert.equal(out.a.ck, today);
  assert.equal(out.b.ck, today - 1);
  assert.equal(out.d, undefined);
  assert.equal(out.gone, undefined); // tolta da TCGdex
  assert.match(log[0], /4 carte, da scaricare 3 \(di cui 1 per i prezzi TCGplayer di oggi e 0 senza prodotto/);
  assert.ok(log.some((l) => /1 carte non lette/.test(l)));
  // Tempo finito dopo la prima carta: le altre tengono i dati di prima e il registro lo dice.
  asked.length = 0;
  let t = 0;
  const late = await scan(cache, { now, concurrency: 1, getList, getCard, deadline: 5, clock: () => (t += 3), log: (s) => log.push(s) });
  assert.deepEqual(asked, ["c"]);
  assert.deepEqual(late.a.tpp, { normal: [1, 1] });
  assert.ok(log.some((l) => /tempo finito: 2 carte rimandate/.test(l)));
  // Giro della settimana: si rileggono tutte, anche "b".
  asked.length = 0;
  await scan(cache, { now, concurrency: 1, getList, getCard, all: true });
  assert.deepEqual(asked, ["c", "d", "a", "b"]);
  // Elenco vuoto da TCGdex: errore, la cache non si svuota (e il file dei prezzi non esce senza carte).
  await assert.rejects(scan(cache, { now, getList: async () => null, getCard }), /elenco delle carte vuoto/);
});

test("lettere della carta: versioni dichiarate, rarità holo o no, nomi senza reverse", () => {
  assert.equal(cardFlags({ variants: { normal: true, reverse: true, holo: false, firstEdition: false, wPromo: false }, rarity: "Rare", name: "Gengar" }), "nrR");
  assert.equal(cardFlags({ variants: { firstEdition: true, holo: true }, rarity: "Rare Holo", name: "Charizard" }), "h1H");
  assert.equal(cardFlags({ rarity: null, name: "Snivy" }), "");
  assert.equal(cardFlags({}), "");
  // Stessa regola di Variants.NO_REVERSE_NAME nell'app: " ex" e " EX" in fondo, la stella, "Star" in fondo.
  for (const name of ["Regirock ex", "Mewtwo EX", "Mew ☆", "Mew Star", "Rayquaza ☆ δ"]) assert.equal(cardFlags({ name }), "x", name);
  for (const name of ["Charizard-EX", "Exeggcute", "Starmie", "Charizard ex δ", "Staryu"]) assert.equal(cardFlags({ name }), "", name);
  // In fondo alla riga, come una variante senza tipo: le app vecchie la saltano.
  const regirock = compactCard({
    id: "ex5-98", name: "Regirock ex", rarity: "Rare Holo ex", variants: { holo: true, normal: false, reverse: false, firstEdition: false },
    pricing: { cardmarket: { idProduct: 277000, trend: 20 } }, variants_detailed: [{ type: "holo", thirdParty: { cardmarket: 277000 }, pricing: { cardmarket: { idProduct: 277000 } } }],
  });
  assert.equal(regirock.fl, "hHx");
  assert.equal(cardLine(regirock), "277000;holo:277000;:hHx");
  assert.equal(cardLine(regirock, { variants: false }), "277000;:hHx");
  assert.deepEqual(lineParts("277000|t:3;holo:277000|tp:5|t:3;reverse:;:hHx"), { root: "277000|t:3", vd: ["holo:277000|tp:5|t:3", "reverse:"], flags: ":hHx" });
  assert.deepEqual(lineParts(""), { root: "", vd: [], flags: null });
  // Stesso id in giapponese e in inglese: solo il prodotto e le lettere della carta giapponese.
  const ja = compactCard({ id: "ex5-98", name: "レジロックex", rarity: "Rare", variants: { normal: true }, pricing: { cardmarket: { idProduct: 555 } } });
  const { out } = buildCmPrices([regirock], { priceGuides: [] }, [ja]);
  assert.deepEqual(out.j, { "ex5-98": "555;:nR" });
  assert.deepEqual(out.c, { "ex5-98": "277000;holo:277000;:hHx" });
});

test("file dei prezzi: dice da che giorno sono lette le carte senza nessuna fonte di prezzo", () => {
  const today = 20767;
  const card = (id, extra = {}) => ({ ...compactCard({ id, variants_detailed: [{ type: "normal" }] }), ...extra });
  const conProdotto = { ...compactCard({ id: "a-1", pricing: { cardmarket: { idProduct: 5 } } }), ck: today - 30 };
  const conVariante = { ...compactCard({ id: "a-2", variants_detailed: [{ type: "holo", thirdParty: { cardmarket: 6 } }] }), ck: today - 30 };
  const conTcg = { ...compactCard({ id: "a-3", pricing: { tcgplayer: { normal: { marketPrice: 1 } } } }), ck: today - 30 };
  // Tutte lette stanotte: ck di oggi. Quelle con una fonte non contano, per quanto vecchie.
  const fresh = buildCmPrices([conProdotto, conVariante, conTcg, card("b-1", { ck: today })], { priceGuides: [] }, [card("J-1", { ck: today })], { today });
  assert.equal(fresh.out.ck, today);
  assert.equal(fresh.stats.noSource, 2);
  // Una carta senza fonte non riletta da tre giorni (scansione ferma o tempo finito): ck è il suo giorno, e l'app la richiede a TCGdex.
  assert.equal(buildCmPrices([card("b-1", { ck: today })], { priceGuides: [] }, [card("J-1", { ck: today - 3 })], { today }).out.ck, today - 3);
  // Senza il giorno della lettura (cache di uno script vecchio): zero, cioè "non si sa".
  assert.equal(buildCmPrices([card("b-1")], { priceGuides: [] }, [], { today }).out.ck, 0);
  // Nessuna carta senza fonte: oggi.
  assert.equal(buildCmPrices([conProdotto], { priceGuides: [] }, [], { today }).out.ck, today);
});

// Come leggevano una riga le app fino alla 0.9.172 (CmPrices.card di allora): prodotti = i numeri della prima voce, varianti
// = le altre voci con un tipo prima dei due punti. Le righe di c e j devono dare a loro le stesse cose di prima.
function oldAppCard(line) {
  const parts = line.split(";");
  const roots = parts[0].split(",").filter((x) => /^[+-]?\d+$/.test(x)).map(Number);
  const variants = parts.slice(1).map((v) => {
    const fields = v.split("|");
    const head = fields[0];
    const type = head.includes(":") ? head.slice(0, head.indexOf(":")) : head;
    if (type.trim() === "") return null;
    const productText = head.includes(":") ? head.slice(head.indexOf(":") + 1) : "";
    const product = /^\d+$/.test(productText.replace(/!+$/, "")) ? Number(productText.replace(/!+$/, "")) : null;
    return { type, product, priced: product !== null && !productText.endsWith("!"), details: fields.slice(1) };
  }).filter(Boolean);
  return { roots, variants };
}

test("app già installate: le righe che leggono (c, j) danno le stesse carte di prima, la voce delle lettere si salta", () => {
  // Gligar δ di Dragon Frontiers (senza prezzi TCGplayer: resta in c) con le lettere in fondo.
  const gligar = compactCard({
    id: "ex15-16", name: "Gligar δ", rarity: "Rare", variants: { normal: true, holo: false, reverse: false, firstEdition: false },
    thirdParty: { cardmarket: 277221 }, pricing: { cardmarket: { idProduct: 277221, trend: 1.88 } },
    variants_detailed: [{ type: "normal", size: "standard" }, { type: "normal", size: "standard", stamp: ["set-logo"] }],
  });
  const ja = compactCard({ id: "SV7a-001", name: "ピカチュウ", rarity: "Common", variants: { normal: true }, pricing: { cardmarket: { idProduct: 787561 } } });
  const { out } = buildCmPrices([gligar, compactCard(vividTcg)], guide, [ja]);
  assert.equal(out.c["ex15-16"], "277221;normal:;normal:|stamp:set-logo;:nR");
  assert.deepEqual(oldAppCard(out.c["ex15-16"]), oldAppCard("277221;normal:;normal:|stamp:set-logo"));
  assert.deepEqual(oldAppCard(out.c["ex15-16"]).variants.map((v) => v.type), ["normal", "normal"]);
  assert.equal(out.j["SV7a-001"], "787561;:nR");
  assert.deepEqual(oldAppCard(out.j["SV7a-001"]), { roots: [787561], variants: [] });
  // La carta con prezzi TCGplayer non è tra quelle che le app vecchie vedono: la chiedono a TCGdex, come prima.
  assert.equal(out.c["swsh4-25"], undefined);
  assert.equal(out.j["swsh4-25"], undefined);
  assert.ok(out.ct["swsh4-25"].includes("|t:"));
});

test("carte senza fonte di prezzo: dal catalogo TCGplayer, solo con numero e nome uguali e nel gruppo del set", async () => {
  const { tcgplayerFill, buildCmPrices: build } = await import("../src/cm-prezzi.js");
  // Dati reali del 17 novembre 2026: Volta Cromatica di Destino Sfuggente (sma), che TCGdex lascia senza nessun prodotto,
  // e le prime promo Bianco e Nero, che nel catalogo TCGplayer ci sono due volte (la promo e la ristampa gigante del
  // «First Partner Pack», stesso numero e stesso nome).
  const catalog = {
    usdEur: 1.1014,
    g: { 2594: ["Hidden Fates: Shiny Vault", 3], 1407: ["Black and White Promos", 3], 2776: ["First Partner Pack", 3], 23876: ["S-P: Sword & Shield Promos", 85] },
    p: {
      197738: ["Scyther", 2594, "SV1/SV94", 8.9], 197764: ["Quagsire", 2594, "SV10/SV94", 16.07], 197765: ["Froakie", 2594, "SV11/SV94", 8.78],
      197766: ["Frogadier", 2594, "SV12/SV94", 6.16], 197767: ["Voltorb", 2594, "SV13/SV94", 4.56], 197768: ["Xurkitree", 2594, "SV14/SV94", 4.92],
      197769: ["Seviper", 2594, "SV15/SV94", 2.2], 197771: ["Shuppet", 2594, "SV16/SV94", 6.14], 197772: ["Inkay", 2594, "SV17/SV94", 2.43],
      197780: ["Charizard GX", 2594, "SV49/SV94", 707.53], 197848: ["Tapu Lele GX", 2594, "SV94/SV94", null],
      89377: ["Snivy - BW01", 1407, "BW01", 2.81], 231467: ["Snivy", 2776, "BW01", 1.71],
    },
  };
  const sma = (n, name, fl = "nR") => ({ id: `sma-SV${n}`, set: "sma", localId: `SV${n}`, name, cm: null, vd: ["normal:"], fl });
  const cards = [
    sma(1, "Scyther"), sma(10, "Quagsire"), sma(11, "Froakie"), sma(12, "Frogadier"), sma(13, "Voltorb"), sma(14, "Xurkitree"), sma(15, "Seviper"),
    sma(16, "Shuppet"), sma(17, "Inkay"), sma(49, "Charizard-GX"), sma(94, "Tapu Lele-GX"),
    // Nome diverso da quello del prodotto con lo stesso numero: niente.
    sma(18, "Scyther"),
    { id: "bwp-BW01", set: "bwp", localId: "BW01", name: "Snivy", cm: null, vd: ["normal:"], fl: "nR" },
    // Ha già un prodotto Cardmarket: non si tocca.
    { id: "sm9-1", set: "sm9", localId: "1", name: "Scyther", cm: 123, vd: ["normal:123"], fl: "nR" },
  ];
  const fill = tcgplayerFill(cards, catalog);
  // Charizard GX: 707,53 € nel catalogo = 779,27 $ col cambio del giorno, scritto come un prezzo di mercato di TCGdex.
  assert.deepEqual(fill.get("sma-SV49"), { block: { normal: [779.27] }, product: 197780, group: 2594 });
  assert.deepEqual(fill.get("sma-SV1").block, { normal: [9.8] });
  assert.equal(fill.size, 10);
  assert.equal(fill.has("sma-SV94"), false); // nel catalogo senza prezzo
  assert.equal(fill.has("sma-SV18"), false);
  assert.equal(fill.has("bwp-BW01"), false); // due gruppi con lo stesso numero e lo stesso nome
  assert.equal(fill.has("sm9-1"), false);
  // Una carta che dichiara sia la normale sia la holo: il catalogo ha un prezzo solo, non si sa di quale.
  assert.equal(tcgplayerFill(cards.map((c) => ({ ...c, fl: "nhR" })), catalog).size, 0);
  // Meno di dieci carte trovate in un set senza nessun collegamento: non basta per dire qual è il suo gruppo.
  assert.equal(tcgplayerFill(cards.slice(0, 5), catalog).size, 0);
  // Nel file: la carta passa tra quelle coi prezzi TCGplayer ("ct"), col blocco come quelli di TCGdex.
  const { out, stats } = build(cards, { priceGuides: [] }, [], { tcgplayer: catalog });
  assert.equal(stats.filled, 10);
  assert.equal(out.c["sma-SV49"], undefined);
  assert.equal(out.t[parseInt(out.ct["sma-SV49"].split(";")[0].split("|t:")[1], 36)], "normal=779.27");
  assert.equal(out.c["sma-SV94"], ";normal:;:nR");
});

test("prodotti della sola carta (own di cardmarket.js): cambiano carta e varianti semplici, non le versioni speciali", () => {
  const cards = [{
    id: "pl3-70", set: "pl3", cm: 882910, variants: [882910, 278689, 882910, null],
    vd: ["normal:882910", "reverse:278761", "normal:882910|stamp:pre-release", "normal:|stamp:pre-release|stamp:staff"],
  }, { id: "pl3-31", set: "pl3", cm: 278689, vd: ["normal:278689"] }];
  // Con prezzi TCGplayer suoi la Staff resta senza prodotto (vale il suo prezzo TCGplayer, come prima).
  const staffTcg = applyOwnProducts([{ ...cards[0], vt: [null, null, null, { normal: [215.21, 230] }] }], { "pl3-70": { 882910: 278761 } })[0];
  assert.equal(staffTcg.vd[3], "normal:|stamp:pre-release|stamp:staff");
  const [milotic, other] = applyOwnProducts(cards, { "pl3-70": { 882910: 278761 } });
  assert.equal(milotic.cm, 278761);
  // La Staff, senza un prodotto suo, prendeva quello della carta: tiene quello della prerelease.
  assert.deepEqual(milotic.vd, ["normal:278761", "reverse:278761", "normal:882910|stamp:pre-release", "normal:882910|stamp:pre-release|stamp:staff"]);
  assert.equal(other, cards[1]);
  assert.equal(applyOwnProducts(cards, null), cards);
  // Nel file: riga della carta col prodotto giusto, e il prezzo di entrambi i prodotti nel listino.
  const guide = { priceGuides: [{ idProduct: 278761, trend: 1.21 }, { idProduct: 882910, trend: 97.25 }, { idProduct: 278689, trend: 59.09 }] };
  const { out } = buildCmPrices([{ ...cards[0], vd: cards[0].vd }], guide, [], { own: { "pl3-70": { 882910: 278761 } } });
  assert.ok(out.c["pl3-70"].startsWith("278761;normal:278761;"));
  assert.ok(out.c["pl3-70"].includes("normal:882910|stamp:pre-release"));
  assert.deepEqual(Object.keys(out.p).map(Number).sort(), [278761, 882910]);
});

test("nomi TCGplayer come quelli di TCGdex: parentesi, quadre e simboli", async () => {
  const { fillName } = await import("../src/cm-prezzi.js");
  const same = (tp, tcgdex, number = "") => assert.equal(fillName(tp, number).key, fillName(tcgdex, number).key, `${tp} = ${tcgdex}`);
  // Nomi veri del catalogo TCGplayer e di TCGdex (19 novembre 2026).
  same("Unown [H]", "Unown H");
  same("Unown (J)", "Unown J");
  same("Unown (!)", "Unown !");
  same("Nidoran F", "Nidoran♀");
  same("Nidoran M (Delta Species)", "Nidoran♂ δ");
  same("Mew Star (Delta Species)", "Mew ☆ δ");
  same("Delta Rainbow Energy", "δ Rainbow Energy");
  same("Unit Energy FDY (Secret)", "Unit Energy FightingDarknessFairy", "146/131");
  same("Fairy Charm L", "Fairy Charm Lightning");
  same("Lycanroc GX (SV66)", "Lycanroc-GX", "SV66/SV94");
  same("Professor's Research [Professor Magnolia] (Full Art)", "Professor's Research (Professor Magnolia)", "201/202");
  same("Deoxys EX (Team Plasma)", "Deoxys-EX", "53/116");
  same("Exeggutor", "ナッシー[Exeggutor]");
  same("Professor Elm's Lecture", "Professor Elm’s Lecture");
  // Le parentesi di un'altra stampa restano un'altra stampa; la finitura si legge.
  assert.equal(fillName("Metagross - BW75 (Team Plasma) (Prerelease)", "BW75").other, true);
  assert.equal(fillName("Trainers' Mail (Non-Holo)", "092a/108").finish, "n");
  assert.equal(fillName("Trainers' Mail (Holo)", "092a/108").finish, "h");
  // Fairy Charm Dragon: TCGplayer la chiama «Fairy Charm O», nessuna regola (resta senza).
  assert.notEqual(fillName("Fairy Charm O").key, fillName("Fairy Charm Dragon").key);
});

test("carte senza fonte: Unown di Diamante e Perla, alternate art «a», Nidoran, mazzi dei Mondiali, finitura di TCGdex", async () => {
  const { tcgplayerFill, worldsFill, sameFinish } = await import("../src/cm-prezzi.js");
  // Prodotti veri del catalogo TCGplayer (19 novembre 2026). Great Encounters (dp4) e Phantom Forces (xy4): TCGdex non
  // collega nessuna carta a TCGplayer, il gruppo del set si ricava dalle sue carte (qui 10 carte per set).
  const p = {
    90212: ["Unown [H]", 1405, "29/106", 14.87], 131696: ["M Manectric EX - 24a/119", 1938, "024a/119", 11.4],
    183832: ["Nidoran F", 2377, "54/181", 0.36], 480120: ["Unown [Q] - 2010 (Mychael Bryan)", 2282, "49/100", 18.23],
    480121: ["Unown [Q] - 2010 (Yuka Furusawa)", 2282, "49/100", 18.23],
    // La gigante con lo stesso numero dell'alternate art non conta.
    999001: ["M Manectric EX - 24a/119", 1997, "024a/119", null],
  };
  const g = { 1405: ["Great Encounters", 3], 1938: ["Alternate Art Promos", 3], 2377: ["SM - Team Up", 3], 2282: ["World Championship Decks", 3], 1997: ["Jumbo Cards", 3], 1401: ["XY - Phantom Forces", 3] };
  const cards = [];
  for (let i = 1; i <= 10; i++) {
    p[800 + i] = [`Filler${i}`, 1405, `${i}/106`, 1];
    p[900 + i] = [`Phantom${i}`, 1401, `${i}/119`, 1];
    cards.push({ id: `dp4-${i}`, set: "dp4", localId: String(i), name: `Filler${i}`, cm: 5000 + i, vd: [`normal:${5000 + i}`], fl: "nR" });
    cards.push({ id: `xy4-${i}`, set: "xy4", localId: String(i), name: `Phantom${i}`, cm: 6000 + i, vd: [`normal:${6000 + i}`], fl: "nR" });
  }
  cards.push(
    { id: "dp4-29", set: "dp4", localId: "29", name: "Unown H", cm: null, vd: ["normal:", "reverse:"], fl: "nrR" },
    { id: "xy4-24a", set: "xy4", localId: "24a", name: "M Manectric EX", cm: null, vd: ["normal:"], fl: "nRx" },
    { id: "sm9-54", set: "sm9", localId: "54", name: "Nidoran♀", cm: null, vd: ["normal:|tp:183832"], fl: "nR" },
    { id: "dp5-49", set: "dp5", localId: "49", name: "Unown Q", cm: 7000, vd: ["normal:7000", "normal:|stamp:mychael-bryan", "normal:|stamp:jason-klaczynski"], fl: "nrR" },
  );
  const catalog = { usdEur: 1.0968, g, p };
  const fill = tcgplayerFill(cards, catalog);
  assert.deepEqual(fill.get("dp4-29"), { block: { normal: [16.31] }, product: 90212, group: 1405 });
  assert.deepEqual(fill.get("xy4-24a"), { block: { normal: [12.5] }, product: 131696, group: 1938 });
  assert.deepEqual(fill.get("sm9-54"), { block: { normal: [0.39] }, product: 183832, group: 2377 });
  // Mazzi dei Mondiali: il prodotto del giocatore; senza (Jason Klaczynski non ha giocato Unown Q nel 2010) niente.
  const w = worldsFill(cards, catalog);
  assert.deepEqual([...w.get("dp5-49")], [[1, { normal: [19.99] }]]);
  // Pikachu Libre 30 del Trainer Kit XY: TCGdex la dice normale, TCGplayer ha solo la holo (72,05 $).
  const libre = { id: "tk-xy-p-30", fl: "nR", cm: null, vd: ["normal:"], tpp: { holofoil: [72.05, 67.38] } };
  assert.deepEqual(sameFinish(libre).tpp, { normal: [72.05, 67.38] });
  // Con un prodotto Cardmarket non serve, e con due finiture non si sa quale.
  assert.deepEqual(sameFinish({ ...libre, cm: 1 }).tpp, { holofoil: [72.05, 67.38] });
  assert.deepEqual(sameFinish({ ...libre, fl: "nhR" }).tpp, { holofoil: [72.05, 67.38] });
});

test("Trainer Gallery e Radiant Collection: il prodotto TCGplayer della sottoserie, non quello del set principale", async () => {
  const { galleryLinks, buildCmPrices: build } = await import("../src/cm-prezzi.js");
  // Dati reali del 15 dicembre 2026: TCGdex collega le carte della Trainer Gallery di Brilliant Stars alle carte del set
  // principale con lo stesso nome, e i prezzi TCGplayer che dà sono quelli.
  const catalog = {
    usdEur: 1.0754,
    g: { 2948: ["SWSH09: Brilliant Stars", 3], 3020: ["SWSH09: Brilliant Stars Trainer Gallery", 3], 1409: ["Legendary Treasures", 3],
      1465: ["Legendary Treasures: Radiant Collection", 3], 2282: ["World Championship Decks", 3], 1997: ["Jumbo Cards", 3], 1938: ["SWSH Promos", 3] },
    p: {
      263784: ["Mimikyu V", 2948, "068/172", 4.27], 264221: ["Mimikyu V", 3020, "TG16/TG30", 85.22],
      263852: ["Acerola's Premonition", 2948, "129/172", 0.15], 264228: ["Acerola's Premonition", 3020, "TG24/TG30", 7.16],
      263778: ["Dusknoir", 2948, "062/172", 0.2], 264214: ["Dusknoir", 3020, "TG06/TG30", null],
      89381: ["Snivy", 1409, "6/113", 0.39], 89382: ["Snivy", 1465, "RC1/RC25", 2.66],
      247298: ["Dragonite V - SWSH154", 1938, "SWSH154", 2], 542073: ["Dragonite V - 2023 (Shao Tong Yen)", 2282, "154", 5],
      253421: ["Dragonite V - SWSH154", 1997, "SWSH154", 3],
    },
  };
  const tg16 = { id: "swsh9tg-TG16", set: "swsh9tg", localId: "TG16", name: "Mimikyu V", cm: 608748, tp: true, fl: "hR",
    vd: ["holo:608748|tp:263784"], tpp: { holofoil: [4.29, 4.57] }, vt: [{ holofoil: [4.29, 4.57] }] };
  const tg24 = { id: "swsh9tg-TG24", set: "swsh9tg", localId: "TG24", name: "Acerola's Premonition", cm: 608756, tp: true, fl: "rhR",
    vd: ["holo:608756|tp:263852", "reverse:608756|tp:263852"], tpp: { "reverse-holofoil": [0.22, 0.25], normal: [0.16, 0.2] },
    vt: [{ "reverse-holofoil": [0.22, 0.25], normal: [0.16, 0.2] }, { "reverse-holofoil": [0.22, 0.25], normal: [0.16, 0.2] }] };
  const tg06 = { id: "swsh9tg-TG06", set: "swsh9tg", localId: "TG06", name: "Dusknoir", cm: 608738, tp: true, fl: "hR",
    vd: ["holo:608738|tp:263778"], tpp: { holofoil: [0.23, 0.25] }, vt: [{ holofoil: [0.23, 0.25] }] };
  const rc1 = { id: "bw11-RC1", set: "bw11", localId: "RC1", name: "Snivy", cm: 281150, tp: true, fl: "nrR",
    vd: ["normal:281150|tp:89381", "reverse:281150|tp:89381"], tpp: { normal: [0.42, 0.5] }, vt: [{ normal: [0.42, 0.5] }, { normal: [0.42, 0.5] }] };
  // Promo coi prodotti delle sue versioni speciali (mazzo dei Mondiali, gigante): numeri diversi apposta, non si tocca.
  const promo = { id: "swshp-SWSH154", set: "swshp", localId: "SWSH154", name: "Dragonite V", cm: 576501, tp: true, fl: "nhR",
    vd: ["holo:576501|tp:247298", "holo:576726|size:jumbo|tp:253421", "normal:833232|stamp:shao-tong-yen|tp:542073"], tpp: { holofoil: [2, 2] }, vt: [{ holofoil: [2, 2] }, null, null] };
  // Nome diverso da quello del prodotto della sottoserie: si lascia com'è.
  const other = { ...tg16, id: "swsh9tg-TG99", localId: "TG16", name: "Pikachu" };
  const { cards, changes } = galleryLinks([tg16, tg24, tg06, rc1, promo, other], catalog);
  // Mimikyu V TG16: 85,22 € del catalogo = 91,65 $ col cambio, al posto dei 4,29 $ della carta del set principale.
  assert.deepEqual(cards[0].vd, ["holo:608748|tp:264221"]);
  assert.deepEqual(cards[0].tpp, { holofoil: [91.65] });
  assert.deepEqual(cards[0].vt, [{ holofoil: [91.65] }]);
  // TG24: holo col prezzo del catalogo, la reverse resta dichiarata ma senza prezzo TCGplayer (TCGplayer non la vende).
  assert.deepEqual(cards[1].vd, ["holo:608756|tp:264228", "reverse:608756|tp:264228"]);
  assert.deepEqual(cards[1].tpp, { holofoil: [7.7] });
  assert.deepEqual(cards[1].vt, [{ holofoil: [7.7] }, null]);
  assert.equal(cards[1].fl, "rhR");
  // Senza prezzo nel catalogo: collegamento giusto, prezzi del prodotto sbagliato tolti, la carta tra quelle senza TCGplayer.
  assert.deepEqual(cards[2].vd, ["holo:608738|tp:264214"]);
  assert.equal(cards[2].tpp, undefined);
  assert.equal(cards[2].tp, false);
  // Radiant Collection: la versione di TCGdex (normale), come sameFinish.
  assert.deepEqual(cards[3].tpp, { normal: [2.86] });
  assert.equal(cards[4], promo);
  assert.equal(cards[5], other);
  assert.deepEqual(changes.map((x) => [x.id, x.from, x.to]), [["swsh9tg-TG16", 263784, 264221], ["swsh9tg-TG24", 263852, 264228], ["swsh9tg-TG06", 263778, 264214], ["bw11-RC1", 89381, 89382]]);
  // Nel file: TG06 senza prezzi TCGplayer va tra le righe "c" (le leggono anche le app vecchie), le altre restano in "ct".
  const { out, stats } = build([tg16, tg06], { priceGuides: [] }, [], { tcgplayer: catalog });
  assert.equal(stats.gallery, 2);
  assert.equal(out.c["swsh9tg-TG06"], "608738;holo:608738|tp:264214;:hR");
  assert.equal(out.t[parseInt(out.ct["swsh9tg-TG16"].split(";")[0].split("|t:")[1], 36)], "holofoil=91.65");
  // Senza catalogo TCGplayer niente cambia.
  assert.equal(galleryLinks([tg16], null).cards[0], tg16);
});

test("tabella a mano dei collegamenti TCGplayer sbagliati di TCGdex (tcgplayer-a-mano.json)", async () => {
  const { manualLinks, buildCmPrices: build, MANUAL_TCGPLAYER_PATH } = await import("../src/cm-prezzi.js");
  const fsp = await import("node:fs/promises");
  // Dati reali del 15-17 dicembre 2026 (catalogo TCGplayer del job, cambio 1,0754).
  const catalog = {
    usdEur: 1.0754,
    g: { 1433: ["Rumble", 3], 1414: ["POP Series 7", 3], 1840: ["Deck Exclusives", 3], 1957: ["SM - Burning Shadows", 3], 2782: ["McDonald's 25th Anniversary Promos", 3] },
    p: {
      87775: ["Ninetales", 1433, "3", 347.78], 89537: ["Starmie", 1433, "5", 158.07], 85996: ["Gyarados", 1433, "6", 302.19],
      86467: ["Kirlia", 1414, "008/017", 6.96], 89505: ["Stantler", 1414, "009/017", 14.4],
      178762: ["Lycanroc - 76/147 (Cracked Ice Holo)", 1840, "076/147", 1.98], 173088: ["Alolan Ninetales - 28/147 (Cracked Ice Holo)", 1840, "028/147", 12.05],
      138508: ["Alolan Ninetales", 1957, "28/147", 1.64], 232319: ["Turtwig - 4/25", 2782, "004/025", 0.45], 232320: ["Snivy - 5/25", 2782, "005/025", 0.33],
    },
  };
  // Starmie di Rumble col prodotto e i prezzi di Ninetales (374 $): prodotto e prezzo del catalogo di Starmie.
  const starmie = { id: "ru1-5", set: "ru1", localId: "5", name: "Starmie", cm: 278846, tp: true, fl: "nR",
    vd: ["normal:278846|tp:87775"], tpp: { normal: [374, 1744.39] }, vt: [{ normal: [374, 1744.39] }] };
  // Stantler holo cosmos col prodotto e i prezzi di Kirlia: su TCGplayer non c'è, collegamento e prezzi via; la normale resta.
  const stantler = { id: "pop7-9", set: "pop7", localId: "9", name: "Stantler", cm: 278041, tp: true, fl: "nhR",
    vd: ["normal:278041|tp:89505", "holo:278041|foil:cosmos|tp:86467"], tpp: { normal: [15.49, 15.48] },
    vt: [{ normal: [15.49, 15.48] }, { normal: [7.49, 43.3], holofoil: [19.99, 109.97] }] };
  // Alolan Ninetales cracked ice col prodotto di Lycanroc, senza prezzi: solo il collegamento.
  const ninetales = { id: "sm3-28", set: "sm3", localId: "28", name: "Alolan Ninetales", cm: 299434, tp: true, fl: "nrhR",
    vd: ["normal:299434|tp:138508", "holo:|foil:cracked-ice|tp:178762"], tpp: { normal: [1.74, 1.99] }, vt: [{ normal: [1.74, 1.99] }, null] };
  // Snivy McDonald's col prodotto di Turtwig in tutte e due le versioni col timbro.
  const snivy = { id: "2021swsh-5", set: "2021swsh", localId: "5", name: "Snivy", cm: 538808, fl: "nhR",
    vd: ["normal:538808|stamp:25th-celebration|tp:232319", "holo:538823|stamp:25th-celebration|tp:232319"] };
  const untouched = { ...starmie, id: "ru1-7" };
  const table = {
    "ru1-5": [{ da: 87775, a: 89537 }], "pop7-9": [{ da: 86467, a: null }], "sm3-28": [{ da: 178762, a: 173088 }],
    "2021swsh-5": [{ da: 232319, a: 232320 }], "ru1-6": [{ da: 87775, a: 85996 }],
  };
  const { cards, changes, stale } = manualLinks([starmie, stantler, ninetales, snivy, untouched], table, catalog);
  assert.deepEqual(cards[0].vd, ["normal:278846|tp:89537"]);
  assert.deepEqual(cards[0].tpp, { normal: [169.99] });
  assert.deepEqual(cards[0].vt, [{ normal: [169.99] }]);
  assert.deepEqual(cards[1].vd, ["normal:278041|tp:89505", "holo:278041|foil:cosmos"]);
  assert.deepEqual(cards[1].vt, [{ normal: [15.49, 15.48] }, null]);
  assert.deepEqual(cards[1].tpp, { normal: [15.49, 15.48] });
  assert.deepEqual(cards[2].vd, ["normal:299434|tp:138508", "holo:|foil:cracked-ice|tp:173088"]);
  assert.deepEqual(cards[2].vt, [{ normal: [1.74, 1.99] }, null]);
  assert.deepEqual(cards[3].vd, ["normal:538808|stamp:25th-celebration|tp:232320", "holo:538823|stamp:25th-celebration|tp:232320"]);
  assert.equal(cards[4], untouched);
  assert.deepEqual(changes.map((x) => [x.id, x.from, x.to]), [["ru1-5", 87775, 89537], ["pop7-9", 86467, null], ["sm3-28", 178762, 173088], ["2021swsh-5", 232319, 232320]]);
  // Gyarados non c'è tra le carte: la correzione risulta da togliere (o TCGdex l'ha già fatta).
  assert.deepEqual(stale, ["ru1-6 87775"]);
  // Già corretta: la seconda volta niente cambia.
  assert.equal(manualLinks([cards[0]], table, catalog).cards[0], cards[0]);
  // Nel file: il prezzo di Starmie e il registro.
  const { out, stats, manualStale } = build([starmie, stantler], { priceGuides: [] }, [], { tcgplayer: catalog, manual: table });
  assert.equal(stats.manual, 2);
  assert.ok(manualStale.includes("sm3-28 178762"));
  assert.equal(out.t[parseInt(out.ct["ru1-5"].split(";")[0].split("|t:")[1], 36)], "normal=169.99");
  assert.match(out.ct["pop7-9"], /holo:278041\|foil:cosmos;/);
  // Senza tabella o senza catalogo niente cambia.
  assert.equal(manualLinks([starmie], null, catalog).cards[0], starmie);
  assert.equal(build([starmie], { priceGuides: [] }, [], { manual: table }).stats.manual, 0);
  // La tabella vera: ogni correzione ha «da», «a» (numero o null) e la prova; mai due correzioni dello stesso prodotto nella stessa versione.
  const real = JSON.parse(await fsp.readFile(MANUAL_TCGPLAYER_PATH, "utf8")).carte;
  assert.ok(Object.keys(real).length >= 10);
  assert.deepEqual(real["tk-sm-r-2"].map((f) => [f.da, f.a]), [[152852, 152851]]);
  for (const [id, fixes] of Object.entries(real)) {
    assert.ok(/^[a-z0-9.-]+-[A-Za-z0-9]+$/.test(id), id);
    for (const f of fixes) {
      assert.ok(Number.isInteger(f.da) && (f.da > 0 || (f.da === 0 && f.variante)), id);
      assert.ok(f.a === null || (Number.isInteger(f.a) && f.a > 0 && f.a !== f.da), id);
      assert.ok(typeof f.prova === "string" && f.prova.length > 20, id);
      assert.ok(f.bloccoCarta === undefined || f.bloccoCarta === "resta", id);
    }
    assert.equal(new Set(fixes.map((f) => `${f.da}|${f.variante ?? ""}`)).size, fixes.length, id);
  }
});

test("tabella a mano: normale e holo sullo stesso prodotto coi prezzi = nessun prezzo nuovo (il catalogo ne ha uno solo)", async () => {
  const { manualLinks } = await import("../src/cm-prezzi.js");
  // Litten 232341 del catalogo: un prezzo solo per prodotto (Holofoil o Normal, a seconda dell'ordine di TCGplayer).
  const catalog = { usdEur: 1.0754, g: { 2782: ["McDonald's 25th Anniversary Promos", 3] }, p: { 232341: ["Litten - 15/25", 2782, "015/025", 0.98], 232330: ["Scorbunny - 16/25", 2782, "016/025", 0.5] } };
  const card = { id: "2021swsh-16", set: "2021swsh", localId: "16", name: "Scorbunny", cm: 538918, tp: true, fl: "nhR",
    vd: ["normal:538918|tp:232341", "holo:538933|tp:232341"], tpp: { normal: [0.31], holofoil: [1.06] },
    vt: [{ normal: [0.31] }, { holofoil: [1.06] }] };
  const { cards } = manualLinks([card], { "2021swsh-16": [{ da: 232341, a: 232330 }] }, catalog);
  assert.deepEqual(cards[0].vd, ["normal:538918|tp:232330", "holo:538933|tp:232330"]);
  assert.deepEqual(cards[0].vt, [null, null]);
  assert.equal(cards[0].tpp, undefined);
  // Con una variante sola il prezzo del catalogo va sotto il suo tipo, come prima.
  const one = { ...card, vd: ["holo:538933|tp:232341"], vt: [{ holofoil: [1.06] }], tpp: { holofoil: [1.06] } };
  assert.deepEqual(manualLinks([one], { "2021swsh-16": [{ da: 232341, a: 232330 }] }, catalog).cards[0].vt, [{ holofoil: [0.54] }]);
});

test("tabella a mano, holo cosmos delle promo Nintendo: il blocco della carta si sostituisce solo se è di un'altra carta (np-16, np-17)", async () => {
  const { manualLinks, MANUAL_TCGPLAYER_PATH } = await import("../src/cm-prezzi.js");
  const fsp = await import("node:fs/promises");
  // Righe vere di cm-prezzi.json e del catalogo TCGplayer del 15-17 dicembre 2026 (cambio 1,0754): la normale senza prodotto,
  // la holo cosmos col prodotto 153317 «Torchic - 017 (Target Promo)» e il suo blocco, uguale a quello della carta.
  const catalog = {
    usdEur: 1.0754,
    g: { 1423: ["Nintendo Promos", 3] },
    p: { 153317: ["Torchic - 017 (Target Promo)", 1423, "017", 37.46], 90035: ["Treecko - 016 (EX Deck Tin)", 1423, "016", 51.37], 89953: ["Torchic - 017 (EX Deck Tin)", 1423, "017", 72.3] },
  };
  const card = (id, localId, name) => ({ id, set: "np", localId, name, tp: true, fl: "nhR",
    vd: ["normal:", "holo:|foil:cosmos|tp:153317"], tpp: { normal: [40.28, 10.49] }, vt: [null, { normal: [40.28, 10.49] }] });
  const real = JSON.parse(await fsp.readFile(MANUAL_TCGPLAYER_PATH, "utf8")).carte;
  assert.deepEqual(real["np-16"].map((f) => [f.da, f.a, f.bloccoCarta]), [[153317, 90035, undefined]]);
  assert.deepEqual(real["np-17"].map((f) => [f.da, f.a, f.bloccoCarta]), [[153317, 89953, "resta"]]);
  const { cards } = manualLinks([card("np-16", "16", "Treecko"), card("np-17", "17", "Torchic")], real, catalog);
  // Treecko: il blocco della carta era di Torchic, si sostituisce col prezzo del catalogo della holo (51,37 € × 1,0754).
  assert.deepEqual(cards[0].vd, ["normal:", "holo:|foil:cosmos|tp:90035"]);
  assert.deepEqual(cards[0].vt, [null, { holofoil: [55.24] }]);
  assert.deepEqual(cards[0].tpp, { holofoil: [55.24] });
  // Torchic: 153317 è la sua normale, il blocco della carta resta e la normale lo riceve scritto (prima lo prendeva dalla
  // holo cosmos: tcgplayerIdOf nell'app); la holo cosmos prende il suo prodotto e il suo prezzo.
  assert.deepEqual(cards[1].vd, ["normal:|tp:153317", "holo:|foil:cosmos|tp:89953"]);
  assert.deepEqual(cards[1].vt, [null, { holofoil: [77.75] }]);
  assert.deepEqual(cards[1].tpp, { normal: [40.28, 10.49] });
  // Senza «bloccoCarta» il blocco di Torchic si sarebbe perso, come quello di Treecko.
  const { cards: plain } = manualLinks([card("np-17", "17", "Torchic")], { "np-17": [{ da: 153317, a: 89953 }] }, catalog);
  assert.deepEqual(plain[0].tpp, { holofoil: [77.75] });
  assert.deepEqual(plain[0].vd, ["normal:", "holo:|foil:cosmos|tp:89953"]);
  // La 1ª edizione e le versioni speciali senza prodotto non lo ricevono; il prodotto va prima dei prezzi della voce.
  const more = { ...card("np-17", "17", "Torchic"), vd: ["normal:|t:5", "normal:|stamp:1st-edition", "holo:|stamp:staff", "holo:|foil:cosmos|tp:153317"], vt: [{ normal: [1] }, null, null, { normal: [40.28, 10.49] }] };
  const { cards: kept } = manualLinks([more], { "np-17": [{ da: 153317, a: 89953, bloccoCarta: "resta" }] }, catalog);
  assert.deepEqual(kept[0].vd, ["normal:|tp:153317|t:5", "normal:|stamp:1st-edition", "holo:|stamp:staff", "holo:|foil:cosmos|tp:89953"]);
});

test("catalogo TCGplayer mancante o illeggibile: riga «!» chiara nel registro (rilievo 21, revisione 0.9.267)", async () => {
  const ok = { v: 1, usdEur: 1.1, g: { 1: ["Set", 3] }, p: { 2: ["Carta", 1, "1/100", 1.5] } };
  const read = async (f) => {
    if (f === "buono.json") return JSON.stringify(ok);
    if (f === "rotto.json") return "{\"g\": {";
    if (f === "vuoto.json") return "null";
    throw new Error("ENOENT: file non trovato");
  };
  const good = await loadTcgplayer("buono.json", read);
  assert.deepEqual(good, { tcgplayer: ok, warning: null });
  // Non scaricato o non letto: si va avanti senza, con la riga.
  for (const [file, why] of [["", "non scaricato"], [undefined, "non scaricato"], ["manca.json", "non letto"]]) {
    const r = await loadTcgplayer(file, read);
    assert.equal(r.tcgplayer, null, String(file));
    assert.ok(!r.fatal, String(file));
    assert.match(r.warning, /^! catalogo TCGplayer /, String(file));
    assert.ok(r.warning.includes(why), `${file}: ${r.warning}`);
    assert.match(r.warning, /correzioni delle sottoserie .* e della tabella a mano .* NON applicate/);
  }
  // Scaricato ma rovinato: il programma si ferma e resta il cm-prezzi.json di ieri (come prima del rilievo, secondo giro).
  for (const [file, why] of [["rotto.json", "non leggibile"], ["vuoto.json", "vuoto"]]) {
    const r = await loadTcgplayer(file, read);
    assert.equal(r.tcgplayer, null, file);
    assert.equal(r.fatal, true, file);
    assert.ok(r.warning.startsWith("! catalogo TCGplayer scaricato ma " + why), r.warning);
    assert.match(r.warning, /cm-prezzi\.json NON pubblicato, resta quello di ieri/);
  }
});

// ---- Verifica del 28 dicembre 2026: collegamenti sbagliati delle versioni ----

const TP28 = {
  usdEur: 1.07,
  g: { 1428: ["EX Team Rocket Returns", 3], 1423: ["Nintendo Promos", 3], 2282: ["World Championship Decks", 3], 1397: ["Aquapolis", 3], 1404: ["EX Deoxys", 3], 23330: ["My First Battle", 3], 22872: ["SV: Scarlet & Violet Promo Cards", 3], 1367: ["Rising Rivals", 3] },
  p: {
    88767: ["Rocket's Admin.", 1428, "86/109", 20.52],
    477577: ["Rocket's Admin. - 2005 (Curran Hill)", 2282, "86/109", 0.98],
    477580: ["Rocket's Admin. - 2005 (Jeremy Moran)", 2282, "86/109", 2.29],
    477921: ["Rocket's Admin. - 2006 (Hiroki Yano)", 2282, "86/109", 1.94],
    84424: ["Copycat", 1428, "83/109", 6.69],
    477503: ["Copycat - 2005 (Takashi Yoneda)", 2282, "138/165", 1.06],
    477604: ["Copycat - 2006 (Jimmy Ballard)", 2282, "83/109", 7.47],
    477605: ["Copycat - 2006 (Hiroki Yano)", 2282, "83/109", 0.87, 0],
    87167: ["Manectric ex", 1404, "101/107", 233.75],
    477864: ["Manectric ex - 2006 (Jason Klaczynski)", 2282, "101/107", 9.27],
    84612: ["Dark Houndoom - 037/109", 1428, "37/109", 25.06],
    245913: ["Dark Houndoom - 37/109 (Prerelease)", 1423, "37/109", 301.65],
    85813: ["Golduck (50a)", 1397, "050a/147", 21.48],
    85814: ["Golduck (50b)", 1397, "050b/147", 19.85],
    524029: ["Potion (Squirtle)", 23330, "", 0.21, 0],
    610757: ["Eevee - 173 (Pokemon Center Exclusive)", 22872, "173", 51.34],
    610758: ["Eevee - 173", 22872, "173", 7.66],
    86888: ["Lucario GL", 1367, "8/111", 28.31],
    479910: ["Lucario GL - 2009 (Tsubasa Nakamura)", 2282, "8/111", 45.95],
  },
};
const single = (name, idExpansion, idMetacard) => ({ name, idExpansion, idMetacard });

test("mazzi dei Mondiali: ogni versione col prodotto del suo giocatore, mai quello della carta normale", async () => {
  const { worldsLinks, worldsFill } = await import("../src/cm-prezzi.js");
  const normal = { normal: [21.95, 22], "reverse-holofoil": [98.98, 98.95] };
  const admin = {
    id: "ex7-86", set: "ex7", localId: "86", name: "Rocket's Admin.", of: 109, cm: 276378, tp: true, tpp: normal,
    vd: ["normal:276378|tp:88767", "reverse:276378|stamp:set-logo|tp:88767", "normal:276378|stamp:curran-hill|tp:88767", "normal:276378|stamp:jeremy-maron|tp:88767", "normal:276378|stamp:hiroki-yano|tp:88767"],
    vt: [normal, normal, normal, normal, normal],
  };
  const { cards: [a], changes } = worldsLinks([admin], TP28);
  assert.deepEqual(a.vd, ["normal:276378|tp:88767", "reverse:276378|stamp:set-logo|tp:88767", "normal:|stamp:curran-hill|tp:477577", "normal:|stamp:jeremy-maron|tp:477580", "normal:|stamp:hiroki-yano|tp:477921"]);
  assert.deepEqual(a.vt, [normal, normal, { normal: [1.05] }, { normal: [2.45] }, { normal: [2.08] }]);
  // I prezzi della carta sono quelli della normale, che resta al suo posto.
  assert.deepEqual(a.tpp, normal);
  assert.equal(changes.length, 3);

  const block = { normal: [7.15, 7.54] };
  const copycat = {
    id: "ex7-83", set: "ex7", localId: "83", name: "Copycat", of: 109, cm: 276375, tp: true, tpp: block,
    vd: ["normal:276375|tp:84424", "normal:276375|stamp:takashi-yoneda|tp:84424", "normal:276375|stamp:hiroki-yano|tp:477604", "normal:477604!|stamp:jimmy-ballard|tp:84424"],
    vt: [block, block, null, block],
  };
  const singles = new Map([[276375, single("Copycat", 1545, 7)]]);
  const { cards: [c] } = worldsLinks([copycat], TP28, singles);
  // Takashi Yoneda ha giocato la Copycat 138/165, un'altra stampa: nessun prodotto suo, resta com'è. Hiroki Yano aveva quello
  // di Jimmy Ballard, e Jimmy Ballard un numero TCGplayer nel campo di Cardmarket.
  assert.deepEqual(c.vd, ["normal:276375|tp:84424", "normal:276375|stamp:takashi-yoneda|tp:84424", "normal:|stamp:hiroki-yano|tp:477605", "normal:|stamp:jimmy-ballard|tp:477604"]);
  // Senza prodotto Cardmarket il prezzo del mazzo arriva da worldsFill, come per le altre.
  assert.deepEqual([...worldsFill([c], TP28).get("ex7-83")], [[2, { normal: [0.93] }]]);

  // Il timbro di TCGdex scrive «ross-cawthorn», TCGplayer «Ross Cawthon»: tolto il prodotto della normale, il prezzo del mazzo arriva.
  const cawthon = { ...TP28, p: { ...TP28.p, 480359: ["Chansey - 2011 (Ross Cawthon)", 2282, "58/123", 13.64] } };
  const chansey = { id: "hgss1-58", set: "hgss1", localId: "58", name: "Chansey", of: 123, cm: 279030, vd: ["normal:279030", "normal:279030|stamp:ross-cawthorn|tp:480359"], vt: [null, null] };
  const { cards: [ch] } = worldsLinks([chansey], cawthon);
  assert.equal(ch.vd[1], "normal:|stamp:ross-cawthorn|tp:480359");
  assert.deepEqual([...worldsFill([ch], cawthon).get("hgss1-58")], [[1, { normal: [14.59] }]]);

  // Una versione semplice collegata a un mazzo: collegamento tolto. Quella col timbro giusto resta.
  const lucario = { id: "pl2-8", set: "pl2", localId: "8", name: "Lucario GL", of: 111, cm: 278582, vd: ["holo:278582|tp:86888", "normal:|tp:479910", "holo:868960|stamp:tsubasa-nakamura|tp:479910"], vt: [null, null, null] };
  assert.deepEqual(worldsLinks([lucario], TP28).cards[0].vd, ["holo:278582|tp:86888", "normal:", "holo:868960|stamp:tsubasa-nakamura|tp:479910"]);
  // Senza niente da correggere o senza catalogo, la stessa carta.
  assert.equal(worldsLinks([a], TP28).cards[0], a);
  assert.equal(worldsLinks([admin], null).cards[0], admin);
});

test("mazzi dei Mondiali: vale il prezzo TCGplayer del mazzo; il prodotto Cardmarket solo se manca e la tendenza è credibile", async () => {
  const { worldsLinks } = await import("../src/cm-prezzi.js");
  // Tre versioni del 2006 che TCGdex collega già bene dicono che i mazzi di quell'anno stanno nell'espansione 1755.
  const p = { ...TP28.p };
  const known = [1, 2, 3].map((n) => {
    p[900 + n] = [`Carta ${n} - 2006 (Jason Klaczynski)`, 2282, `${n}/107`, 1];
    return { id: `ex8-${n}`, set: "ex8", localId: String(n), name: `Carta ${n}`, of: 107, cm: 5000 + n, vd: [`normal:${8000 + n}|stamp:jason-klaczynski|tp:${900 + n}`], vt: [null] };
  });
  const manectric = {
    id: "ex8-101", set: "ex8", localId: "101", name: "Manectric ex", of: 107, cm: 276504, tp: true, tpp: { holofoil: [250, 229.99] },
    vd: ["holo:276504|tp:87167", "normal:276504|stamp:jason-klaczynski|tp:87167"], vt: [{ holofoil: [250, 229.99] }, { holofoil: [250, 229.99] }],
  };
  const singles = new Map([
    ...known.flatMap((c, i) => [[c.cm, single(c.name, 1546, 100 + i)], [8001 + i, single(c.name, 1755, 100 + i)]]),
    [276504, single("Manectric ex [Disconnect | Mega Shot]", 1546, 42)],
    [783554, single("Manectric ex [Disconnect | Mega Shot]", 5713, 42)],
    [869534, single("Manectric ex [Disconnect | Mega Shot]", 1755, 42)],
  ]);
  const catalog = { ...TP28, p };
  const good = new Map([[869534, { trend: 12, avg30: 10, low: 5 }]]);
  const last = (s, { guide = good, eur = 9.27 } = {}) =>
    worldsLinks([...known, manectric], { ...catalog, p: { ...p, 477864: [...p[477864].slice(0, 3), eur] } }, s, guide).cards.at(-1);
  // Con un prezzo su TCGplayer il prodotto della normale si toglie e quello del mazzo non si scrive (82,78 € contro 9,27).
  assert.equal(last(singles).vd[1], "normal:|stamp:jason-klaczynski|tp:477864");
  assert.deepEqual(last(singles).vt[1], { normal: [9.92] });
  // Senza prezzo su TCGplayer: il prodotto del mazzo, se è l'unico della carta nell'espansione dell'anno...
  assert.equal(last(singles, { eur: null }).vd[1], "normal:869534|stamp:jason-klaczynski|tp:477864");
  // ...e se la tendenza c'è e non sta oltre 3 volte sopra la media o il minimo. Se no resta com'è.
  const same = "normal:276504|stamp:jason-klaczynski|tp:477864";
  for (const row of [{ trend: 0, avg: 33.94 }, { trend: 90, avg30: 20, low: 40 }, { trend: 90, avg30: 60, low: 20 }]) {
    assert.equal(last(singles, { eur: null, guide: new Map([[869534, row]]) }).vd[1], same);
  }
  assert.equal(last(singles, { eur: null, guide: null }).vd[1], same);
  assert.equal(last(new Map([...singles, [869535, single("Manectric ex", 1755, 42)]]), { eur: null }).vd[1], same);
});

test("correzioni a mano di una versione sola: la prerelease si sposta, la normale e i suoi prezzi restano", async () => {
  const { manualLinks, manualVariantProducts, variantTag } = await import("../src/cm-prezzi.js");
  const block = { normal: [26.8, 25.58], "reverse-holofoil": [79.26, 549.99] };
  const houndoom = { id: "ex7-37", localId: "37", name: "Dark Houndoom", cm: 276329, tp: true, tpp: block, vd: ["normal:276329|tp:84612", "normal:276329|stamp:pre-release|tp:84612"], vt: [block, block] };
  assert.equal(variantTag("normal:276329!|stamp:pre-release|tp:84612|t:4c9"), "normal|stamp:pre-release");
  const { cards: [a], stale } = manualLinks([houndoom], { "ex7-37": [{ da: 84612, a: 245913, variante: "normal|stamp:pre-release" }] }, TP28);
  assert.deepEqual(a.vd, ["normal:276329|tp:84612", "normal:276329|stamp:pre-release|tp:245913"]);
  assert.deepEqual(a.vt, [block, { normal: [322.77] }]);
  assert.deepEqual(a.tpp, block);
  assert.deepEqual(stale, []);
  assert.deepEqual(manualLinks([a], { "ex7-37": [{ da: 84612, a: 245913, variante: "normal|stamp:pre-release" }] }, TP28).stale, ["ex7-37 84612"]);
  // Due versioni scambiate: ognuna passa al prodotto dell'altra (senza la versione, la seconda correzione riporterebbe indietro la prima).
  const eevee = { id: "svp-173", localId: "173", name: "Eevee", cm: 805370, tp: true, tpp: { holofoil: [54.49, 84.46] }, vd: ["holo:805370|tp:610757", "holo:806407|stamp:pokemon-center|tp:610758"], vt: [{ holofoil: [54.49, 84.46] }, { holofoil: [7.91, 9.56] }] };
  const swap = { "svp-173": [{ da: 610757, a: 610758, variante: "holo" }, { da: 610758, a: 610757, variante: "holo|stamp:pokemon-center" }] };
  const { cards: [e] } = manualLinks([eevee], swap, TP28);
  assert.deepEqual(e.vd, ["holo:805370|tp:610758", "holo:806407|stamp:pokemon-center|tp:610757"]);
  assert.deepEqual(e.vt, [{ holofoil: [8.2] }, { holofoil: [54.93] }]);
  assert.deepEqual(e.tpp, { holofoil: [8.2] });
  // Prodotto Cardmarket della sola prerelease; «da» 0 = la versione non ne ha.
  const table = { "ex7-37": [{ variante: "normal|stamp:pre-release", da: 276329, a: 881787 }], "gym1-9": [{ variante: "holo", da: 0, a: 274145 }], "x-1": [{ variante: "normal", da: 1, a: 2 }] };
  const seadra = { id: "gym1-9", vd: ["holo:|tp:87541", "holo:274145|stamp:1st-edition|tp:87541"] };
  const v = manualVariantProducts([a, seadra], table);
  assert.deepEqual(v.cards[0].vd, ["normal:276329|tp:84612", "normal:881787|stamp:pre-release|tp:245913"]);
  assert.deepEqual(v.cards[1].vd, ["holo:274145|tp:87541", "holo:274145|stamp:1st-edition|tp:87541"]);
  assert.deepEqual(v.stale, ["x-1 normal"]);
  assert.equal(manualVariantProducts([a], null).cards[0], a);
  // «a» null: il prodotto della normale si toglie e vale il prezzo TCGplayer della versione.
  const off = manualVariantProducts([a], { "ex7-37": [{ variante: "normal|stamp:pre-release", da: 276329, a: null }] });
  assert.deepEqual(off.cards[0].vd, ["normal:276329|tp:84612", "normal:|stamp:pre-release|tp:245913"]);
  assert.deepEqual([off.changes[0].to, off.stale], [null, []]);
  // «prezzo»: «catalogo»: la versione prende il prezzo del catalogo anche se TCGdex non gliene dava uno.
  const bare = { ...houndoom, vt: [block, null] };
  const row = { da: 84612, a: 245913, variante: "normal|stamp:pre-release" };
  assert.deepEqual(manualLinks([bare], { "ex7-37": [row] }, TP28).cards[0].vt, [block, null]);
  assert.deepEqual(manualLinks([bare], { "ex7-37": [{ ...row, prezzo: "catalogo" }] }, TP28).cards[0].vt, [block, { normal: [322.77] }]);
});

test("versioni timbrate senza nessun prodotto su TCGdex: il loro di TCGplayer col prezzo, la normale tiene il suo", async () => {
  const { manualLinks, missingLinks } = await import("../src/cm-prezzi.js");
  const catalog = { ...TP28, p: { ...TP28.p, 88119: ["Piloswine", 1369, "46/100", 0.8], 213015: ["Piloswine - 46/100 (Prerelease)", 1423, "46/100", 15.65], 213016: ["Piloswine - 46/100 (Prerelease) [Staff]", 1423, "46/100", null] } };
  const root = { normal: [0.91, 0.53] };
  const piloswine = { id: "dp7-46", set: "dp7", localId: "46", name: "Piloswine", cm: 278344, tp: true, tpp: root, vd: ["normal:", "reverse:", "normal:|stamp:pre-release", "normal:|stamp:pre-release|stamp:staff"], vt: [null, null, null, null], fl: "nrR" };
  const table = { "dp7-46": [{ da: 0, a: 213015, variante: "normal|stamp:pre-release", semplici: 88119 }, { da: 0, a: 213016, variante: "normal|stamp:pre-release|stamp:staff" }] };
  const { cards: [c], changes, stale, unpriced } = missingLinks([piloswine], table, catalog);
  // Le versioni semplici ricevono il prodotto della carta: se no l'app darebbe loro quello della prerelease (tcgplayerIdOf).
  assert.deepEqual(c.vd, ["normal:|tp:88119", "reverse:|tp:88119", "normal:|stamp:pre-release|tp:213015", "normal:|stamp:pre-release|stamp:staff"]);
  assert.deepEqual(c.vt, [null, null, { normal: [16.75] }, null]);
  assert.deepEqual(c.tpp, root);
  // La Staff, senza prezzo nel catalogo, resta com'è e il registro lo dice.
  assert.deepEqual([changes.length, stale, unpriced], [1, [], ["dp7-46 normal|stamp:pre-release|stamp:staff"]]);
  // Le righe con «da»: 0 non sono di manualLinks, che non le segnala.
  assert.deepEqual(manualLinks([piloswine], table, catalog).stale, []);
  assert.equal(manualLinks([piloswine], table, catalog).cards[0], piloswine);
  // Quando TCGdex collega la versione la riga non serve più.
  assert.deepEqual(missingLinks([{ ...piloswine, vd: ["normal:", "normal:|stamp:pre-release|tp:213015"] }], table, catalog).stale.length, 2);
  assert.equal(missingLinks([piloswine], table, null).cards[0], piloswine);
  // Carta che TCGdex dava senza prezzi TCGplayer: nel file va tra quelle con i prezzi.
  const { out, manualUnpriced } = buildCmPrices([{ ...piloswine, tp: false, tpp: undefined }], { priceGuides: [] }, [], { tcgplayer: catalog, manual: table });
  assert.equal(out.ct["dp7-46"], "278344;normal:|tp:88119;reverse:|tp:88119;normal:|stamp:pre-release|tp:213015|t:0;normal:|stamp:pre-release|stamp:staff;:nrR");
  assert.deepEqual([out.t, manualUnpriced.length], [["normal=16.75"], 1]);
});

test("numero con la lettera in fondo e prodotti scritti al contrario", async () => {
  const { galleryLinks, swappedIds } = await import("../src/cm-prezzi.js");
  const block = { normal: [22.97, 22.9] };
  const golduck = (l) => ({ id: `ecard2-50${l}`, localId: `50${l}`, name: "Golduck", cm: 275122, tp: true, tpp: block, vd: ["normal:275122|tp:85813"], vt: [block] });
  const { cards: [a, b] } = galleryLinks([golduck("a"), golduck("b")], TP28);
  assert.equal(a.vd[0], "normal:275122|tp:85813");
  assert.equal(b.vd[0], "normal:275122|tp:85814");
  assert.deepEqual(b.tpp, { normal: [21.24] });

  const singles = new Map([[742007, single("Potion", 5526, 1)], [742019, single("Potion", 5526, 1)], [742020, single("Switch", 5526, 2)]]);
  const potion = { id: "mfb-33", vd: ["normal:742007|stamp:pikachu|tp:524028", "normal:524029!|stamp:squirtle|tp:742019"] };
  assert.deepEqual(swappedIds([potion], TP28, singles).cards[0].vd, ["normal:742007|stamp:pikachu|tp:524028", "normal:742019|stamp:squirtle|tp:524029"]);
  // Nomi diversi: non sono i due numeri della stessa carta.
  const other = { id: "mfb-33", vd: ["normal:524029!|stamp:squirtle|tp:742020"] };
  assert.equal(swappedIds([other], TP28, singles).cards[0], other);
  assert.equal(swappedIds([potion], TP28, null).cards[0], potion);
});

test("tabelle a mano del repository: ogni correzione ha versione, prodotti e prova", async () => {
  const read = async (f) => JSON.parse(await (await import("node:fs/promises")).readFile(new URL(`../dati/${f}`, import.meta.url), "utf8"));
  const tag = /^(normal|holo|reverse)(\|(stamp|foil|size|subtype):[a-z0-9-]+)*$/;
  for (const l of Object.values((await read("tcgplayer-a-mano.json")).carte)) for (const x of l) {
    assert.ok((x.da > 0 ? x.a === null || x.a > 0 : x.da === 0 && x.a > 0 && x.variante) && x.a !== x.da && x.prova.length > 40);
    if (x.variante !== undefined) assert.match(x.variante, tag);
    if (x.semplici !== undefined) assert.ok(x.da === 0 && x.semplici > 0 && x.semplici !== x.a);
    assert.ok([undefined, "catalogo"].includes(x.prezzo));
  }
  for (const l of Object.values((await read("cardmarket-a-mano.json")).varianti)) for (const x of l) {
    assert.match(x.variante, tag);
    assert.ok((x.a === null ? x.da > 0 : x.da >= 0 && x.a > 0) && x.a !== x.da && x.prova.length > 40);
  }
});
