import test from "node:test";
import assert from "node:assert/strict";
import { buildOnePiece, buildLorcana, buildDragonBall, buildYuGiOh, cardFromBlueprint, dropThinOutliers, fixSharedNumbers, foilCoefficient, FOIL_SET_MIN, hasFoilChoice, isFoilSetCard, isPlaceholderPrice, languageCoefficients, repeatedPrices } from "../src/onepiece.js";
import { estimate } from "../src/stats.js";
import { CardTrader } from "../src/cardtrader.js";
import { ebayValueEstimate, editionEstimate } from "../src/yugioh-set.js";
import { ctCents } from "../src/storico.js";

// Blueprint come arrivano da CardTrader (ottobre 2026, accorciati).
const alvida = {
  id: 244442, name: "Alvida", version: null, category_id: 192, expansion_id: 3332,
  fixed_properties: { collector_number: "OP01-064", onepiece_rarity: "Common" },
  image: { url: "/uploads/blueprints/image/244442/alvida.jpg", show: { url: "/uploads/blueprints/image/244442/show_alvida.jpg" } },
};
const alvidaAlt = {
  ...alvida, id: 244449, version: "Alternate Art | Fixed Reprint",
  fixed_properties: { collector_number: "OP01-064b", onepiece_rarity: "Alternate Art" },
};
const box = { id: 244177, name: "Romance Dawn Booster Box", version: "", category_id: 193, expansion_id: 3332, fixed_properties: {} };

test("stampa da blueprint: numero, rarità, versione; i prodotti sigillati no", () => {
  assert.deepEqual(cardFromBlueprint(alvida), {
    id: 244442, n: "Alvida", num: "OP01-064", r: "Common", v: null, s: 3332,
    img: "/uploads/blueprints/image/244442/show_alvida.jpg",
  });
  assert.equal(cardFromBlueprint(alvidaAlt).v, "Alternate Art | Fixed Reprint");
  assert.equal(cardFromBlueprint(alvidaAlt).num, "OP01-064b");
  assert.equal(cardFromBlueprint(box), null);
});

test("catalogo e prezzi per lingua (inglese e giapponese)", async () => {
  const offer = (bp, cents, lang, condition = "Near Mint") => ({
    blueprint_id: bp, price: { cents, currency: "EUR" }, quantity: 1,
    properties_hash: { condition, onepiece_language: lang },
  });
  const fetchFn = async (url) => {
    const u = new URL(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.pathname.endsWith("/games")) return json([{ id: 5, name: "Pokémon" }, { id: 15, name: "One Piece", display_name: "One Piece" }, { id: 18, name: "Lorcana", display_name: "Disney Lorcana" }]);
    if (u.pathname.endsWith("/expansions")) return json([
      { id: 3332, game_id: 15, code: "op01", name: "OP-01: Romance Dawn" },
      { id: 3324, game_id: 15, code: "promo", name: "Solo sigillati" },
      { id: 1, game_id: 5, code: "x", name: "Pokémon" },
    ]);
    if (u.pathname.endsWith("/blueprints/export")) {
      return json(u.searchParams.get("expansion_id") === "3332" ? [alvida, alvidaAlt, box] : [box]);
    }
    if (u.pathname.endsWith("/marketplace/products") && u.searchParams.get("blueprint_id")) {
      // Offerte di una carta: le gradate dell'Alternate Art (78 €, quindi "di valore").
      const g = (cents, lang, description) => ({
        blueprint_id: 244449, price: { cents, currency: "EUR" }, quantity: 1, graded: true, description,
        properties_hash: { condition: "Near Mint", onepiece_language: lang },
      });
      return json({ 244449: [
        g(30000, "en", "PSA 10"), g(32000, "en", "[PSA 10]"), g(15000, "en", "BGS 9.5"),
        g(25000, "jp", "PSA 10 Gem Mint"), g(1000064, "en", "PSA 10"), // segnaposto: scartato
        g(9000, "en", "graduato 9"), // senza ente: scartato
        offer(244449, 7800, "en"), // non gradata
      ] });
    }
    if (u.pathname.endsWith("/marketplace/products")) {
      const lang = u.searchParams.get("language");
      if (lang === "en") return json({ 244442: [offer(244442, 11, "en"), offer(244442, 15, "en")], 244449: [offer(244449, 7800, "en")] });
      return json({ 244449: [offer(244449, 7000, "jp", "Slightly Played")] });
    }
    return { ok: false, status: 404, json: async () => null };
  };
  const ct = new CardTrader({ token: "t", fetchFn, marketGapMs: 0, catalogGapMs: 0 });
  const { data, log } = await buildOnePiece({ ct, now: new Date("2026-10-26T02:00:00Z") });
  assert.deepEqual(data.sets, [{ id: 3332, code: "op01", name: "OP-01: Romance Dawn", n: 2 }]);
  const [a, alt] = data.cards;
  // Due offerte (0,11 e 0,15 €): la più bassa (prima la media, 0,13 €).
  assert.deepEqual(a.en, [0.11, 2]);
  assert.equal(a.jp, undefined);
  assert.deepEqual(alt.en, [78, 1]);
  // Slightly Played riportata a Near Mint: 70 / 0,85.
  assert.deepEqual(alt.jp, [82.35, 1]);
  assert.ok(log.some((l) => l.includes("2 carte")));
  // Gradate: solo l'Alternate Art vale almeno 10 €; prezzi per ente, voto e lingua.
  assert.equal(a.g, undefined);
  assert.deepEqual(alt.g, { en: { "PSA 10": [310, 2], "BGS 9.5": [150, 1] }, jp: { "PSA 10": [250, 1] } });
  // Condizione misurata: servono almeno 3 offerte Near Mint e 3 di un'altra condizione (qui no).
  assert.equal(a.c, undefined);
});

test("condizione misurata sul mercato per lingua (campo c), come per i Pokémon", async () => {
  const offer = (bp, cents, lang, condition = "Near Mint") => ({
    blueprint_id: bp, price: { cents, currency: "EUR" }, quantity: 1,
    properties_hash: { condition, onepiece_language: lang },
  });
  const fetchFn = async (url) => {
    const u = new URL(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.pathname.endsWith("/games")) return json([{ id: 15, name: "One Piece", display_name: "One Piece" }]);
    if (u.pathname.endsWith("/expansions")) return json([{ id: 3332, game_id: 15, code: "op01", name: "OP-01: Romance Dawn" }]);
    if (u.pathname.endsWith("/blueprints/export")) return json([alvida]);
    if (u.pathname.endsWith("/marketplace/products") && u.searchParams.get("blueprint_id")) return json({});
    if (u.pathname.endsWith("/marketplace/products")) {
      if (u.searchParams.get("language") !== "en") return json({});
      return json({ 244442: [
        offer(244442, 1000, "en"), offer(244442, 1050, "en"), offer(244442, 1100, "en"),
        offer(244442, 700, "en", "Slightly Played"), offer(244442, 720, "en", "Slightly Played"), offer(244442, 750, "en", "Slightly Played"),
      ] });
    }
    return { ok: false, status: 404, json: async () => null };
  };
  const ct = new CardTrader({ token: "t", fetchFn, marketGapMs: 0, catalogGapMs: 0 });
  const { data } = await buildOnePiece({ ct, now: new Date("2026-11-04T02:00:00Z") });
  const [a] = data.cards;
  // Le Slightly Played riportate a NM (/ 0,85) stanno tra le 5 più economiche: mediana 8,82.
  assert.deepEqual(a.en, [8.82, 6]);
  // Per condizione solo prezzo e offerte (dal 2 dicembre 2026 senza i cinque numeri delle misure chiuse).
  assert.deepEqual(a.c, { en: { NM: [10.5, 3], EX: [7.2, 3] } });
});

test("prezzi segnaposto (5.000, 10.000 € e simili) scartati", () => {
  // Anche con la commissione di CardTrader sopra (10.000 € = 10.122,14 €) e i prezzi da milioni (9 novembre 2026).
  for (const p of [5000.43, 10000.64, 15001, 1000, 10122.14, 10122.16, 5061, 24711831.88]) assert.equal(isPlaceholderPrice(p), true, String(p));
  for (const p of [999.99, 1532.8, 4675.46, 11765.46, 0.11, 1300, 15899.5]) assert.equal(isPlaceholderPrice(p), false, String(p));
});

test("con una o due offerte vale la più bassa, e le stime fuori dal mondo si tolgono", () => {
  const offer = (price) => ({ price, currency: "EUR", quantity: 1, bundle: 1, graded: false, condition: "Near Mint" });
  // Due offerte: la più bassa (prima la media: 601,50 €); da tre in su la mediana delle più economiche, come sempre.
  assert.deepEqual(estimate([offer(1200), offer(3)], "n", "EUR", { thinLowest: true }), [3, 2]);
  assert.deepEqual(estimate([offer(1200), offer(3)], "n"), [601.5, 2]);
  assert.deepEqual(estimate([offer(5), offer(3), offer(4)], "n", "EUR", { thinLowest: true }), [4, 3]);

  const common = (id, en) => ({ id, s: 1, r: "Common", v: null, en });
  const cards = [
    // "Son Goku FB05-053": carta normale a 1.200 € con una offerta, le compagne del set a 2 €.
    common(1, [1200.64, 1]),
    ...[2, 3, 4, 5, 6].map((id) => common(id, [2, 8])),
    // Altra lingua con abbastanza offerte: 900 € in inglese (2 offerte) contro 12 € in giapponese (9) = tolta.
    { id: 7, s: 1, r: "Rare", v: null, en: [900, 2], jp: [12, 9], c: { en: { NM: [900, 3] }, jp: { NM: [12, 3] } } },
    // Stampa speciale senza compagne (Manga): resta, anche se vale cento volte le comuni.
    { id: 8, s: 1, r: "Common", v: "Manga", en: [2500, 1] },
    // Sotto i 50 € non si tocca; con tre offerte nemmeno.
    common(9, [45, 1]),
    common(10, [800, 3]),
    // 1ª edizione Yu-Gi-Oh!: stessa regola sul campo "en1".
    { id: 11, s: 2, r: "Common", v: null, en: [1, 9], en1: [26522414.31, 1], it1: [1.5, 6] },
  ];
  assert.equal(dropThinOutliers(cards, ["en", "jp", "it"]), 3);
  assert.equal(cards[0].en, undefined);
  assert.equal(cards[6].en, undefined);
  assert.deepEqual(cards[6].c, { jp: { NM: [12, 3] } });
  assert.deepEqual(cards[6].jp, [12, 9]);
  assert.deepEqual(cards[7].en, [2500, 1]);
  assert.deepEqual(cards[8].en, [45, 1]);
  assert.deepEqual(cards[9].en, [800, 3]);
  assert.equal(cards[10].en1, undefined);
  assert.deepEqual(cards[10].en, [1, 9]);
});

test("Sealed One Piece: blueprint senza numero collegati a Cardmarket, offerte per lingua", async () => {
  const sealedBox = { ...box, card_market_ids: [691245], image: { show: { url: "/uploads/blueprints/image/244177/show_box.jpg" } },
    editable_properties: [{ name: "onepiece_language", default_value: "en" }] };
  const uta = { id: 250000, name: "Film Red Uta Promo Pack", category_id: 194, expansion_id: 3324, fixed_properties: {},
    card_market_ids: [695312], editable_properties: [{ name: "onepiece_language", default_value: "jp" }] };
  const mk = (bp, cents, lang, sealed = true) => ({
    blueprint_id: bp, price: { cents, currency: "EUR" }, quantity: 1, properties_hash: { onepiece_language: lang, sealed },
  });
  const fetchFn = async (url) => {
    const u = new URL(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.pathname.endsWith("/games")) return json([{ id: 15, name: "One Piece" }]);
    if (u.pathname.endsWith("/expansions")) return json([
      { id: 3332, game_id: 15, code: "op01", name: "OP-01: Romance Dawn" },
      { id: 3324, game_id: 15, code: "promo", name: "Promo" },
    ]);
    if (u.pathname.endsWith("/blueprints/export")) {
      return json(u.searchParams.get("expansion_id") === "3332" ? [alvida, sealedBox] : [uta]);
    }
    if (u.pathname.endsWith("/marketplace/products")) {
      const lang = u.searchParams.get("language");
      if (u.searchParams.get("expansion_id") === "3324") return json(lang === "jp" ? { 250000: [mk(250000, 2500, "jp")] } : {});
      if (lang === "en") return json({ 244177: [mk(244177, 30000, "en"), mk(244177, 31000, "en"), mk(244177, 9000, "en", false)] });
      return json({ 244177: [mk(244177, 40000, "jp")] });
    }
    return { ok: false, status: 404, json: async () => null };
  };
  const ct = new CardTrader({ token: "t", fetchFn, marketGapMs: 0, catalogGapMs: 0 });
  const { sealed } = await buildOnePiece({ ct });
  assert.deepEqual(sealed.ctProducts.get(691245), { bp: 244177, img: "/uploads/blueprints/image/244177/show_box.jpg", lang: "en" });
  assert.equal(sealed.ctProducts.get(695312).lang, "jp");
  // La confezione aperta (90 €) non conta; il giapponese è "ja" come nell'app.
  assert.deepEqual(sealed.ctPrices.en.get(691245), [305, 2]);
  assert.deepEqual(sealed.ctPrices.ja.get(691245), [400, 1]);
  // Espansione con soli prodotti Sealed: letta lo stesso.
  assert.deepEqual(sealed.ctPrices.ja.get(695312), [25, 1]);
  assert.equal(sealed.ctExpLangs.get(3324), "jp");
});

test("Lorcana: stesso catalogo da CardTrader, rarità lorcana_rarity", async () => {
  const elsa = { id: 9001, name: "Elsa - Snow Queen", version: "Enchanted", expansion_id: 3469, fixed_properties: { collector_number: "207", lorcana_rarity: "Enchanted" }, card_market_ids: [729400], image: { show: { url: "/uploads/elsa.jpg" } } };
  assert.deepEqual(cardFromBlueprint(elsa, "lorcana_rarity"), { id: 9001, n: "Elsa - Snow Queen", num: "207", r: "Enchanted", v: "Enchanted", s: 3469, img: "/uploads/elsa.jpg" });
  // Il campo della rarità di One Piece non c'è: null.
  assert.equal(cardFromBlueprint(elsa).r, null);
  const calls = [];
  const ct = {
    async get(path) { calls.push(path); return [{ id: 15, name: "One Piece" }, { id: 18, name: "Lorcana", display_name: "Disney Lorcana" }]; },
    async expansions(gameId) { assert.equal(gameId, 18); return [{ id: 3469, code: "ch1", name: "The First Chapter" }]; },
    async blueprints() { return [elsa]; },
    async offersByExpansion(id, lang) {
      const price = { en: 50, fr: 40, de: 45, it: 30, es: 35, jp: 60 }[lang];
      return new Map([[9001, [{ price, currency: "EUR", condition: "Near Mint", graded: false, bundle: 1, quantity: 1 }, { price: price + 2, currency: "EUR", condition: "Near Mint", graded: false, bundle: 1, quantity: 1 }, { price: price + 4, currency: "EUR", condition: "Near Mint", graded: false, bundle: 1, quantity: 1 }]]]);
    },
    async offersByBlueprint() { return []; },
  };
  const { data, log } = await buildLorcana({ ct });
  assert.equal(data.sets.length, 1);
  assert.equal(data.cards[0].r, "Enchanted");
  // Sei lingue, ognuna col suo prezzo.
  assert.deepEqual(data.cards[0].it, [32, 3]);
  assert.deepEqual(data.cards[0].jp, [62, 3]);
  assert.ok(log.some((l) => /^Lorcana: 1 espansioni/.test(l)));
});

test("Dragon Ball: gioco 'Dragon Ball Super' (anche Fusion World), rarità dragonball_rarity, foil delle comuni escluse dalla stima", async () => {
  const goku = {
    id: 180695, name: "Self-Restraint SS Son Goku", version: null, category_id: 138, expansion_id: 2629,
    fixed_properties: { collector_number: "BT14-096", dragonball_rarity: "Uncommon" },
    // Le comuni e non comuni esistono normali e foil: il venditore sceglie "dragonball_foil" sull'offerta.
    editable_properties: [{ name: "condition" }, { name: "signed" }, { name: "altered" }, { name: "dragonball_language" }, { name: "dragonball_foil" }],
    image: { url: "/uploads/blueprints/image/180695/goku.jpg", show: { url: "/uploads/blueprints/image/180695/show_goku.jpg" } },
  };
  const offer = (cents, foil) => ({
    blueprint_id: 180695, price: { cents, currency: "EUR" }, quantity: 1,
    properties_hash: { condition: "Near Mint", dragonball_language: "en", dragonball_foil: foil },
  });
  const fetchFn = async (url) => {
    const u = new URL(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.pathname.endsWith("/games")) return json([{ id: 9, name: "Dragon Ball Super", display_name: "Dragon Ball Super" }, { id: 15, name: "One Piece" }]);
    if (u.pathname.endsWith("/expansions")) return json([{ id: 2629, game_id: 9, code: "bt14", name: "Cross Spirits" }, { id: 3602, game_id: 9, code: "fb01", name: "Fusion World: Awakened Pulse" }]);
    if (u.pathname.endsWith("/blueprints/export")) return json(u.searchParams.get("expansion_id") === "2629" ? [goku] : []);
    if (u.pathname.endsWith("/marketplace/products") && u.searchParams.get("blueprint_id")) return json({});
    if (u.pathname.endsWith("/marketplace/products")) {
      if (u.searchParams.get("language") !== "en") return json({});
      return json({ 180695: [offer(20, false), offer(25, false), offer(300, true), offer(350, true)] });
    }
    return { ok: false, status: 404, json: async () => null };
  };
  const ct = new CardTrader({ token: "t", fetchFn, marketGapMs: 0, catalogGapMs: 0 });
  const { data, log } = await buildDragonBall({ ct, now: new Date("2026-11-04T02:00:00Z") });
  assert.deepEqual(data.sets, [{ id: 2629, code: "bt14", name: "Cross Spirits", n: 1 }]);
  const [c] = data.cards;
  assert.equal(c.num, "BT14-096");
  assert.equal(c.r, "Uncommon");
  // Le due offerte foil (3 e 3,50 €) non entrano nella stima della carta normale.
  assert.deepEqual(c.en, [0.2, 2]);
  assert.ok(log.some((l) => l.startsWith("Dragon Ball")));
});

test("Dragon Ball: le carte che esistono solo foil hanno un prezzo, nelle comuni la foil resta fuori", async () => {
  // Blueprint e offerte veri (workflow "Esplora CardTrader", 18 novembre 2026). La non comune BT14-113 ha "dragonball_foil"
  // tra le proprietà da scegliere; la Rare BT14-112 e la Super Rare EB1-62 no, e le loro offerte hanno tutte
  // "dragonball_foil: true" (il 3 novembre le stesse tre offerte della EB1-62 avevano "false"): scartate, 4.788 carte
  // delle rarità solo foil restavano senza prezzo (catalogo del 17 novembre).
  const props = (...more) => ["condition", "signed", "altered", "dragonball_language", ...more].map((name) => ({ name }));
  const uncommon = { id: 180692, name: "Super 17, Hellish Amalgamation", version: null, category_id: 138, expansion_id: 2629, fixed_properties: { collector_number: "BT14-113", dragonball_rarity: "Uncommon" }, editable_properties: props("dragonball_foil") };
  const rare = { id: 180694, name: "Super 17, Powers Combined", version: null, category_id: 138, expansion_id: 2629, fixed_properties: { collector_number: "BT14-112", dragonball_rarity: "Rare" }, editable_properties: props() };
  const superRare = { id: 181982, name: "Android 17 & Android 18, Siblings Revived", version: null, category_id: 138, expansion_id: 2631, fixed_properties: { collector_number: "EB1-62", dragonball_rarity: "Super Rare" }, editable_properties: props() };
  assert.equal(hasFoilChoice(uncommon), true);
  assert.equal(hasFoilChoice(rare), false);
  assert.equal(hasFoilChoice(superRare), false);
  // Proprietà scritte come semplici nomi, o assenti: nessuna scelta.
  assert.equal(hasFoilChoice({ editable_properties: ["condition", "dragonball_foil"] }), true);
  assert.equal(hasFoilChoice({}), false);
  const offer = (bp, cents, foil, rarity, num) => ({
    blueprint_id: bp, price: { cents, currency: "EUR" }, quantity: 1, graded: false,
    properties_hash: { condition: "Near Mint", signed: false, altered: false, collector_number: num, tournament_legal: true, dragonball_language: "en", dragonball_rarity: rarity, dragonball_foil: foil },
  });
  const fetchFn = async (url) => {
    const u = new URL(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.pathname.endsWith("/games")) return json([{ id: 9, name: "Dragon Ball Super", display_name: "Dragon Ball Super" }]);
    if (u.pathname.endsWith("/expansions")) return json([{ id: 2629, game_id: 9, code: "bt14", name: "Cross Spirits" }, { id: 2631, game_id: 9, code: "eb1", name: "Battle Evolution Booster" }]);
    if (u.pathname.endsWith("/blueprints/export")) return json(u.searchParams.get("expansion_id") === "2629" ? [uncommon, rare] : [superRare]);
    if (u.pathname.endsWith("/marketplace/products") && u.searchParams.get("blueprint_id")) return json({});
    if (u.pathname.endsWith("/marketplace/products")) {
      if (u.searchParams.get("language") !== "en") return json({});
      if (u.searchParams.get("expansion_id") === "2629") {
        return json({
          // Non comune: tre offerte normali (0,11 / 0,11 / 0,12 €) e due foil (1,50 e 2 €), che restano fuori.
          180692: [offer(180692, 11, false, "Uncommon", "BT14-113"), offer(180692, 11, false, "Uncommon", "BT14-113"), offer(180692, 12, false, "Uncommon", "BT14-113"), offer(180692, 150, true, "Uncommon", "BT14-113"), offer(180692, 200, true, "Uncommon", "BT14-113")],
          180694: [offer(180694, 25, true, "Rare", "BT14-112"), offer(180694, 30, true, "Rare", "BT14-112"), offer(180694, 45, true, "Rare", "BT14-112")],
        });
      }
      // Le tre offerte vere della Super Rare, tutte segnate foil.
      return json({ 181982: [offer(181982, 71, true, "Super Rare", "EB1-62"), offer(181982, 128, true, "Super Rare", "EB1-62"), offer(181982, 532, true, "Super Rare", "EB1-62")] });
    }
    return { ok: false, status: 404, json: async () => null };
  };
  const ct = new CardTrader({ token: "t", fetchFn, marketGapMs: 0, catalogGapMs: 0 });
  const { data, log } = await buildDragonBall({ ct, now: new Date("2026-11-18T02:00:00Z") });
  const byNum = Object.fromEntries(data.cards.map((c) => [c.num, c]));
  assert.deepEqual(byNum["BT14-113"].en, [0.11, 3]); // solo le normali
  // La foil della non comune a parte (splitFoil, 19 novembre 2026): due offerte, la più economica.
  assert.deepEqual(byNum["BT14-113"].en1, [1.5, 2]);
  assert.equal(byNum["BT14-113"].fb, 1);
  assert.equal(byNum["BT14-112"].fb, undefined);
  // Con due sole offerte foil la carta non conta nel rapporto foil/normale: nessun rapporto.
  assert.equal(data.foil, undefined);
  assert.deepEqual(byNum["BT14-112"].en, [0.3, 3]); // Rare: solo foil, contano tutte
  assert.equal(byNum["BT14-112"].en1, undefined); // e niente seconda stima: esiste solo foil
  assert.deepEqual(byNum["EB1-62"].en, [1.28, 3]); // Super Rare: prima senza prezzo
  assert.ok(log.includes("Dragon Ball: 1 carte normali e foil (stima della foil a parte), 2 in una sola finitura (tutte le offerte)"));
  assert.ok(!log.some((l) => l.startsWith("! Dragon Ball: nessun blueprint")));
});

test("Dragon Ball: francese e italiano chiesti solo dove il catalogo dice che il set e la carta esistono", async () => {
  // 17 dicembre 2026: "dragonball_language" delle offerte vale en/fr/it. Francese da BT1 a BT32, italiano solo dalla Serie 5
  // alla 9 (cardlist ufficiali Bandai), mai Fusion World. Le offerte italiane su un set Fusion World (venditori che sbagliano)
  // non si chiedono nemmeno.
  const props = ["condition", "dragonball_language"].map((name) => ({ name }));
  const bp = (id, exp, num) => ({ id, name: `Carta ${num}`, version: null, category_id: 138, expansion_id: exp, fixed_properties: { collector_number: num, dragonball_rarity: "Rare" }, editable_properties: props });
  const cards = { 2634: [bp(1, 2634, "BT7-001")], 2629: [bp(2, 2629, "BT14-001")], 5000: [bp(3, 5000, "FB01-001")], 2680: [bp(4, 2680, "P-001"), bp(5, 2680, "P-002")] };
  const offer = (id, cents, lang) => ({ blueprint_id: id, price: { cents, currency: "EUR" }, quantity: 1, graded: false, properties_hash: { condition: "Near Mint", dragonball_language: lang } });
  const asked = [];
  const fetchFn = async (url) => {
    const u = new URL(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (u.pathname.endsWith("/games")) return json([{ id: 9, name: "Dragon Ball Super", display_name: "Dragon Ball Super" }]);
    if (u.pathname.endsWith("/expansions")) return json([
      { id: 2634, game_id: 9, code: "bt7", name: "Assault of the Saiyans" }, { id: 2629, game_id: 9, code: "bt14", name: "Cross Spirits" },
      { id: 5000, game_id: 9, code: "fb01", name: "Fusion World: Awakened Pulse" }, { id: 2680, game_id: 9, code: "mpromo", name: "Masters Promo" },
    ]);
    if (u.pathname.endsWith("/blueprints/export")) return json(cards[u.searchParams.get("expansion_id")] ?? []);
    if (u.pathname.endsWith("/marketplace/products") && u.searchParams.get("blueprint_id")) return json({});
    if (u.pathname.endsWith("/marketplace/products")) {
      const exp = Number(u.searchParams.get("expansion_id"));
      const lang = u.searchParams.get("language");
      asked.push(`${exp}:${lang}`);
      const ids = (cards[exp] ?? []).map((c) => c.id);
      const price = { en: 1000, fr: 800, it: 700, jp: 900 }[lang];
      return json(Object.fromEntries(ids.map((id) => [id, [offer(id, price, lang), offer(id, price, lang), offer(id, price, lang)]])));
    }
    return { ok: false, status: 404, json: async () => null };
  };
  const setLangs = { 2634: ["en", "fr", "it"], 2629: ["en", "fr"], 5000: ["en", "jp"], 2680: ["en", "fr"] };
  // Promo Masters: in francese solo la P-001.
  const langsOf = { set: (s) => setLangs[s.id] ?? null, card: (c, s) => (s.id === 2680 && c.num !== "P-001" ? ["en"] : setLangs[s.id]) };
  const ct = new CardTrader({ token: "t", fetchFn, marketGapMs: 0, catalogGapMs: 0 });
  const { data, log } = await buildDragonBall({ ct, langsOf, now: new Date("2026-12-17T02:00:00Z") });
  const byNum = Object.fromEntries(data.cards.map((c) => [c.num, c]));
  // Francese: tre set; italiano: solo BT7. Inglese e giapponese come prima, in tutti i set.
  assert.deepEqual(asked.filter((a) => a.endsWith(":fr")).sort(), ["2629:fr", "2634:fr", "2680:fr"]);
  assert.deepEqual(asked.filter((a) => a.endsWith(":it")), ["2634:it"]);
  assert.equal(asked.filter((a) => a.endsWith(":en")).length, 4);
  assert.equal(asked.filter((a) => a.endsWith(":jp")).length, 4);
  assert.deepEqual(byNum["BT7-001"].it, [7, 3]);
  assert.deepEqual(byNum["BT7-001"].fr, [8, 3]);
  assert.deepEqual(byNum["BT14-001"].fr, [8, 3]);
  assert.equal(byNum["BT14-001"].it, undefined);
  assert.equal(byNum["FB01-001"].fr, undefined);
  assert.equal(byNum["FB01-001"].it, undefined);
  assert.deepEqual(byNum["P-001"].fr, [8, 3]);
  assert.equal(byNum["P-002"].fr, undefined); // la promo non uscita in francese: offerte lette, prezzo no
  assert.deepEqual(byNum["P-002"].en, [10, 3]);
  assert.ok(log.some((l) => l === "Dragon Ball fr: 3 carte con offerte (3 set in questa lingua nel catalogo)"));
  // Senza le lingue del catalogo francese e italiano non si chiedono affatto.
  asked.length = 0;
  const r2 = await buildDragonBall({ ct: new CardTrader({ token: "t", fetchFn, marketGapMs: 0, catalogGapMs: 0 }) });
  assert.ok(!asked.some((a) => a.endsWith(":fr") || a.endsWith(":it")));
  assert.ok(r2.log.includes("! Dragon Ball fr: lingue dei set non lette, nessuna offerta chiesta in questa lingua"));
});

test("lo stesso prezzo alto su carte diverse è un prezzo per non vendere", async () => {
  // Cataloghi del 17 novembre 2026. Yu-Gi-Oh!: 10.225,00 € su sei carte di sei set (qui quattro). One Piece: 2.500,64 € su
  // tre premi di torneo diversi e 1.200,64 € su cinque Manga sono prezzi veri (sotto i 5.000 € le cifre tonde si ripetono).
  // Yu-Gi-Oh!: le Grand Master Rare dello stesso set a 7.500,64 e 7.500,63 € sono carte sorelle.
  const cards = new Map([
    [83258, { s: 1202, r: "Ultra Rare" }], [171348, { s: 2616, r: "Common" }], [247896, { s: 3366, r: "Rare" }], [70533, { s: 1088, r: "Common" }],
    [282211, { s: 3333, r: "Promo" }], [345986, { s: 3945, r: "Promo" }], [330450, { s: 4123, r: "Special Rare" }],
    [422708, { s: 4800, r: "Grand Master Rare" }], [422728, { s: 4800, r: "Grand Master Rare" }], [422736, { s: 4800, r: "Grand Master Rare" }],
    [357623, { s: 3879, r: "Uncommon" }], [357642, { s: 3879, r: "Common" }], [360701, { s: 4411, r: "Uncommon" }],
  ]);
  const seen = new Map([
    [10225, new Set([83258, 171348, 247896, 70533])],
    [2501, new Set([282211, 345986, 330450])], // sotto la soglia
    [7501, new Set([422708, 422728, 422736])], // tre carte sorelle: stesso set, stessa rarità
    [10260, new Set([357623, 357642, 360701])], // Dragon Ball: due set
    [38805, new Set([422708])], // una carta sola
    [14996, new Set([83258, 171348])], // due carte: non bastano
  ]);
  assert.deepEqual([...repeatedPrices(seen, (id) => cards.get(id))].sort((a, b) => a - b), [10225, 10260]);

  // Dentro la costruzione del catalogo: le stime si rifanno senza quelle offerte.
  const bp = (id, name, num, rarity, exp) => ({ id, name, version: rarity, fixed_properties: { collector_number: num, yugioh_rarity: rarity }, expansion_id: exp });
  const o = (price, firstEdition, condition = "Near Mint") => ({ price, currency: "EUR", condition, firstEdition, graded: false, bundle: 1, quantity: 1 });
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [{ id: 1202, code: "dt01", name: "Duel Terminal 1" }, { id: 2616, code: "dem6", name: "Speed Duel: Demo Deck 2020" }, { id: 1088, code: "db2", name: "Dark Beginning 2" }, { id: 1221, code: "stbl", name: "Starstrike Blast" }, { id: 4800, code: "mams", name: "Magnificent Maestros" }],
    blueprints: async (exp) => ({
      1202: [bp(83258, "Mist Wurm", "032", "Ultra Rare", 1202)],
      2616: [bp(171348, "Copycat", "014", "Common", 2616)],
      1088: [bp(70533, "Twin-Headed Behemoth", "174", "Common", 1088)],
      1221: [bp(68020, "Supreme Arcanite Magician", "038ul", "Ultimate Rare", 1221)],
      4800: [bp(422708, "Galaxy-Eyes Photon Change Dragon", "011m", "Grand Master Rare", 4800), bp(422728, "Borreload Liberator Dragon", "016m", "Grand Master Rare", 4800), bp(422736, "Triple Borrel Launch", "018m", "Grand Master Rare", 4800)],
    })[exp],
    async offersByExpansion(exp, lang) {
      if (lang !== "en") return new Map();
      return new Map(Object.entries({
        1202: { 83258: [o(10225, true)] }, // la sola offerta
        2616: { 171348: [o(1.2, false), o(1.29, false), o(1.29, false), o(1.4, false), o(10225, true)] },
        1088: { 70533: [o(0.45, false), o(0.48, false), o(0.5, false), o(10225, true, "Slightly Played")] }, // 12.029,41 € a Near Mint
        1221: { 68020: [o(10225, false, "Slightly Played"), o(50, true), o(52.18, true), o(55, true)] },
        // Carte sorelle con lo stesso prezzo vero: restano.
        4800: { 422708: [o(7500.64, false)], 422728: [o(7500.63, false)], 422736: [o(7500.64, false)] },
      }[exp] ?? {}).map(([k, v]) => [Number(k), v]));
    },
    offersByBlueprint: async () => [],
  };
  const { data, log } = await buildYuGiOh({ ct, setCache: null });
  const byNum = Object.fromEntries(data.cards.map((c) => [c.num, c]));
  assert.equal(byNum["DT01-032"].en, undefined);
  assert.equal(byNum["DT01-032"].en1, undefined);
  assert.deepEqual(byNum["DEM6-014"].en, [1.29, 4]);
  assert.equal(byNum["DEM6-014"].en1, undefined);
  assert.deepEqual(byNum["DB2-174"].en, [0.48, 3]);
  assert.equal(byNum["DB2-174"].en1, undefined);
  // Senza l'offerta finta delle unlimited il prezzo base torna quello delle 1ª edizione (solo quelle hanno offerte).
  assert.deepEqual(byNum["STBL-038ul"].en, [52.18, 3]);
  assert.deepEqual(byNum["STBL-038ul"].en1, [52.18, 3]);
  assert.deepEqual(byNum["MAMS-011m"].en, [7500.64, 1]);
  assert.deepEqual(byNum["MAMS-016m"].en, [7500.63, 1]);
  assert.ok(log.some((l) => l.includes('1 prezzi "per non vendere" ripetuti su carte diverse (10225 €), 4 stime rifatte senza')));
});

test("stime con tre o più offerte fuori dal mondo rispetto alle altre lingue", () => {
  // Valori veri del catalogo Yu-Gi-Oh! del 17 novembre 2026.
  const cards = [
    // Solemn Judgment MAGO-051: 615,87 € su 5 offerte (solo 1ª edizione: il base è la stessa stima), 5,86 € in italiano.
    { id: 150798, s: 2079, r: "Gold Rare", v: "Premium Gold Rare", en: [615.87, 5], en1: [615.87, 5], it: [5.86, 3], it1: [6.64, 1], de: [3.3, 1], de1: [3.3, 1], es: [4.01, 1], es1: [4.01, 1] },
    // Smashing Ground DR2-094, comune: 401,86 € su 3 offerte, 1,64 € in italiano su 12.
    { id: 67345, s: 1097, r: "Common", v: "Common", en: [401.86, 3], it: [1.64, 12], c: { it: { NM: [1.62, 4, 1.54, 1.6, 1.64], PO: [2.6, 5, 2.03, 2.54, 2.6] } }, de: [1.41, 1] },
    // Dark Magician SDY-006: la 1ª edizione inglese vale davvero 20 volte l'italiana (TCGplayer 234 €): resta.
    { id: 79757, s: 1032, r: "Ultra Rare", v: "Ultra Rare", en: [0.27, 99], en1: [406.14, 6], it: [4.32, 36], it1: [20.44, 18], de: [35.76, 1], de1: [35.76, 1], es: [10.4, 4], es1: [10.4, 4] },
    // Raigeki LOB-053 1ª edizione: 233,36 € contro 20,40 € (TCGplayer 199 €): resta.
    { id: 80749, s: 1030, r: "Super Rare", v: "©1996", en: [5.19, 33], en1: [233.36, 4], it: [10, 19], it1: [20.4, 11] },
    // Sotto i 50 € non si tocca, anche a cento volte.
    { id: 1, s: 1, r: "Common", v: null, en: [45, 4], it: [0.2, 9] },
    // Altra lingua con una o due offerte: non fa da riferimento.
    { id: 2, s: 1, r: "Common", v: null, en: [300, 4], it: [1, 2] },
  ];
  assert.equal(dropThinOutliers(cards, ["en", "it", "fr", "de", "es", "pt", "jp"]), 3);
  assert.equal(cards[0].en, undefined);
  assert.equal(cards[0].en1, undefined); // la stessa stima: via insieme
  assert.deepEqual(cards[0].it, [5.86, 3]);
  assert.equal(cards[1].en, undefined);
  assert.deepEqual(cards[1].c, { it: { NM: [1.62, 4, 1.54, 1.6, 1.64], PO: [2.6, 5, 2.03, 2.54, 2.6] } });
  assert.deepEqual(cards[2].en1, [406.14, 6]);
  assert.deepEqual(cards[3].en1, [233.36, 4]);
  assert.deepEqual(cards[4].en, [45, 4]);
  assert.deepEqual(cards[5].en, [300, 4]);
});

test("rapporto lingua/inglese del gioco (campo coef): totale, per set, e italiano prestato a fr/es", () => {
  // 40 carte con offerte inglesi e italiane (3 offerte ciascuna): italiano al 70% dell'inglese, nel set 2 al 50%.
  const cards = [];
  for (let i = 0; i < 40; i++) {
    const set = i < 30 ? 1 : 2;
    cards.push({ id: i, s: set, en: [10, 3], it: [set === 1 ? 7 : 5, 3] });
  }
  // Tedesco: una carta sola, troppo poche per un rapporto. Giapponese: nessuna offerta.
  cards[0].de = [9, 3];
  // Comuni a prezzo minimo (sotto 2 € in inglese): non contano, anche se in italiano costano il triplo.
  for (let i = 100; i < 150; i++) cards.push({ id: i, s: 1, en: [0.11, 3], it: [0.33, 3] });
  const log = [];
  const coef = languageCoefficients(cards, ["en", "fr", "de", "it", "es", "jp"], log, "Lorcana");
  assert.deepEqual(coef.it.all, [0.7, 40]); // mediana
  assert.deepEqual(coef.it[1], [0.7, 30]);
  assert.deepEqual(coef.it[2], [0.5, 10]);
  assert.equal(coef.jp, undefined);
  // Francese, spagnolo e tedesco: sempre il rapporto dell'italiano, segnato (anche il tedesco che ne avrebbe uno suo).
  assert.deepEqual(coef.fr, { ...coef.it, from: "it" });
  assert.equal(coef.es.from, "it");
  assert.deepEqual(coef.de, { ...coef.it, from: "it" });
  assert.equal(coef.it.from, undefined);
  assert.ok(log.some((l) => l === "Lorcana rapporto it/en: 70% su 40 carte"));
  // Senza inglese non c'è nessun rapporto.
  assert.deepEqual(languageCoefficients([{ id: 1, s: 1, it: [5, 3] }], ["en", "it"]), {});
});

test("Yu-Gi-Oh!: 1ª edizione a parte (en1), numero col codice dell'espansione, carte con sole 1ª edizione", async () => {
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [{ id: 1030, code: "lob", name: "Legend of Blue Eyes White Dragon" }],
    blueprints: async () => [
      { id: 1, name: "Blue-Eyes White Dragon", version: "Ultra Rare", fixed_properties: { collector_number: "001", yugioh_rarity: "Ultra Rare" }, expansion_id: 1030 },
      { id: 2, name: "Dark Magician", version: "Ultra Rare", fixed_properties: { collector_number: "005", yugioh_rarity: "Ultra Rare" }, expansion_id: 1030 },
    ],
    async offersByExpansion(id, lang) {
      if (lang !== "en") return new Map();
      const o = (price, firstEdition) => ({ price, currency: "EUR", condition: "Near Mint", firstEdition, graded: false, bundle: 1, quantity: 1 });
      return new Map([
        [1, [o(100, false), o(110, false), o(900, true), o(950, true)]],
        [2, [o(60, true), o(65, true)]], // solo 1ª edizione
      ]);
    },
    offersByBlueprint: async () => [],
  };
  const { data } = await buildYuGiOh({ ct, setCache: null });
  const [bewd, dm] = data.cards;
  assert.equal(bewd.num, "LOB-001");
  assert.deepEqual(bewd.en, [100, 2]); // unlimited (con due offerte la più bassa)
  assert.deepEqual(bewd.en1, [900, 2]); // 1ª edizione
  assert.deepEqual(dm.en, [60, 2]); // solo 1ª edizione: il base è quello
  assert.deepEqual(dm.en1, [60, 2]);
});

/** Coi prezzi per condizione della seconda versione nel catalogo (PREZZI_CONDIZIONI=1): di partenza è spento. */
async function conCondizioni(fn) {
  const before = process.env.PREZZI_CONDIZIONI;
  process.env.PREZZI_CONDIZIONI = "1";
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.PREZZI_CONDIZIONI;
    else process.env.PREZZI_CONDIZIONI = before;
  }
}

test("Prezzi in vendita per condizione anche della 1ª edizione (c1) e da una o due offerte (q, t), queste solo nel file della misura", async () => {
  const o = (price, condition, firstEdition = false) => ({ price, currency: "EUR", condition, firstEdition, graded: false, bundle: 1, quantity: 1 });
  const offers = {
    // Tutte e due le edizioni: 3 Near Mint + 3 Played unlimited, 3 + 3 di 1ª edizione, una Good di 1ª edizione.
    1: [
      ...[10, 11, 12].map((p) => o(p, "Near Mint")), ...[4, 5, 6].map((p) => o(p, "Played")),
      ...[100, 110, 120].map((p) => o(p, "Near Mint", true)), ...[40, 50, 60].map((p) => o(p, "Played", true)), o(75, "Moderately Played", true),
    ],
    // Due offerte in tutto di 1ª edizione: solo "t1".
    2: [o(30, "Near Mint", true), o(20, "Slightly Played", true), ...[8, 9, 10].map((p) => o(p, "Near Mint"))],
    // Carta da centesimi: "c" e "c1" sì, "q" e "t" no (sotto i 2 €).
    3: [...[0.1, 0.1, 0.2].map((p) => o(p, "Near Mint")), ...[0.1, 0.1, 0.1].map((p) => o(p, "Played")), ...[0.3, 0.3, 0.4].map((p) => o(p, "Near Mint", true)), ...[0.2, 0.2, 0.2].map((p) => o(p, "Played", true))],
    // Il prezzo «per non vendere» uguale in tre condizioni non entra in "q".
    4: [...[5, 5.5, 6].map((p) => o(p, "Near Mint")), o(4, "Played"), o(4.5, "Played"), ...["Near Mint", "Slightly Played", "Played"].map((c) => o(200.64, c))],
  };
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [{ id: 1, code: "s1", name: "Set 1" }],
    blueprints: async () => [1, 2, 3, 4].map((i) => ({ id: i, name: `Carta ${i}`, version: "Common", fixed_properties: { collector_number: `00${i}`, yugioh_rarity: "Common" }, expansion_id: 1 })),
    async offersByExpansion(id, lang) { return lang === "en" ? new Map(Object.entries(offers).map(([k, v]) => [Number(k), v])) : new Map(); },
    offersByBlueprint: async () => [],
  };
  // Spento di partenza: il catalogo del telefono non ha "c1", che sta solo nel file della misura.
  const off = await buildYuGiOh({ ct, setCache: null });
  assert.ok(off.data.cards.every((c) => ["c1", "q", "q1", "t", "t1"].every((f) => !(f in c))));
  assert.deepEqual(off.measure.cards[1].c1, { en: { NM: [110, 3], PL: [50, 3] } });
  const { data, measure } = await conCondizioni(() => buildYuGiOh({ ct, setCache: null }));
  // Acceso cambia solo quel campo.
  assert.deepEqual(data.cards.map(({ c1, ...c }) => c), off.data.cards);
  const by = Object.fromEntries(data.cards.map((c) => [c.id, c]));
  const m = measure.cards;
  // Il catalogo che scarica il telefono non ha i campi della misura; stessa notte nei due file.
  for (const c of data.cards) for (const f of ["q", "q1", "t", "t1"]) assert.ok(!(f in c), `${c.id} ${f}`);
  assert.equal(measure.updated, data.updated);
  // La prima versione come prima, la seconda nel campo suo.
  assert.deepEqual(by[1].c, { en: { NM: [11, 3], PL: [5, 3] } });
  assert.deepEqual(by[1].c1, { en: { NM: [110, 3], PL: [50, 3] } });
  // "q1" ha anche la Good da una sola offerta; con 3 offerte in su niente "t1".
  assert.deepEqual(m[1].q1, { en: { NM: [110, 3], PL: [50, 3], GD: [75, 1] } });
  assert.equal(m[1].t1, undefined);
  assert.deepEqual(m[2].t1, { en: { NM: [30, 1], EX: [20, 1] } });
  assert.equal(m[2].q1, undefined);
  assert.equal(by[2].c1, undefined);
  // Una sola condizione con 3 offerte: "c" no (ne vuole due), "q" sì: la condizione del prezzo si sa.
  assert.equal(by[2].c, undefined);
  assert.deepEqual(m[2].q, { en: { NM: [9, 3] } });
  assert.ok(by[3].c.en && by[3].c1.en);
  assert.equal(m[3], undefined);
  assert.deepEqual(m[4].q, { en: { NM: [5.5, 3], PL: [4.25, 2] } });
});

test("Set a sola 1ª edizione: condizioni solo in c1; foil di Lorcana e Dragon Ball nel campo della seconda finitura", async () => {
  const o = (price, condition, x = {}) => ({ price, currency: "EUR", condition, graded: false, bundle: 1, quantity: 1, ...x });
  const six = (k, x) => [...[10, 11, 12].map((p) => o(p * k, "Near Mint", x)), ...[4, 5, 6].map((p) => o(p * k, "Played", x))];
  const yg = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [{ id: 1, code: "s1", name: "Set 1" }],
    blueprints: async () => [{ id: 1, name: "Carta", version: "Common", fixed_properties: { collector_number: "001", yugioh_rarity: "Common" }, expansion_id: 1 }],
    async offersByExpansion(id, lang) { return lang === "en" ? new Map([[1, six(1, { firstEdition: false })]]) : new Map(); },
    offersByBlueprint: async () => [],
  };
  const { data, measure } = await conCondizioni(() => buildYuGiOh({ ct: yg, setCache: { v: 1, s: { 1: { p: "x", l: ["en"], ed: { en: "1" } } } } }));
  assert.equal(data.cards[0].c, undefined);
  assert.deepEqual(measure.cards[1], { q1: { en: { NM: [11, 3], PL: [5, 3] } } });
  assert.deepEqual(data.cards[0].c1, { en: { NM: [11, 3], PL: [5, 3] } });
  const lor = {
    get: async (p) => (p === "games" ? [{ id: 18, name: "Lorcana", display_name: "Lorcana" }] : []),
    expansions: async () => [{ id: 1, code: "ch1", name: "The First Chapter" }],
    blueprints: async () => [{ id: 1, name: "Elsa", version: "", fixed_properties: { collector_number: "1", lorcana_rarity: "Rare" }, expansion_id: 1, editable_properties: [{ name: "lorcana_foil", type: "boolean", possible_values: [true, false] }] }],
    async offersByExpansion(id, lang) { return lang === "en" ? new Map([[1, [...six(1, { foil: false }), ...six(3, { foil: true })]]]) : new Map(); },
    offersByBlueprint: async () => [],
  };
  assert.equal((await buildLorcana({ ct: lor })).data.cards[0].c1, undefined);
  const l = (await conCondizioni(() => buildLorcana({ ct: lor }))).data.cards[0];
  assert.equal(l.fb, 1);
  assert.deepEqual(l.c, { en: { NM: [11, 3], PL: [5, 3] } });
  assert.deepEqual(l.c1, { en: { NM: [33, 3], PL: [15, 3] } });
});

test("carte senza foto con quella della stessa carta in un'altra stampa", async () => {
  const { sharedPhotos } = await import("../src/onepiece.js");
  const cards = [
    { id: 1, n: "Yamcha, Merciless Barrage", num: "BT10-008", img: "/holo.jpg" },
    { id: 2, n: "Yamcha, Merciless Barrage", num: "BT10-008" },
    { id: 3, n: "Towa, Dark Demon Realm Madness", num: "P-540", img: "/towa.jpg" },
    { id: 4, n: "Towa, Dark Demon Realm Madness", num: "P-540c" },
    { id: 5, n: "Android 17", num: "BT17-135", img: "/a17.jpg" },
    { id: 6, n: "Android 17", num: "BT17-135l2" },
    { id: 7, n: "Monkey.D.Luffy", num: "OP01-024", img: "/luffy1.jpg" },
    { id: 8, n: "Monkey.D.Luffy", num: "OP05-119" },
  ];
  assert.equal(sharedPhotos(cards), 3);
  assert.equal(cards[1].img, "/holo.jpg");
  assert.equal(cards[3].img, "/towa.jpg");
  assert.equal(cards[5].img, "/a17.jpg");
  // Stesso nome, altra carta (One Piece): niente foto senza byName.
  assert.equal(cards[7].img, undefined);
  const yg = [{ id: 1, n: "Black Thunder", num: "SDBT-020", img: "/bt.jpg" }, { id: 2, n: "Black Thunder", num: "OP20-035" }];
  assert.equal(sharedPhotos(yg, { byName: true }), 1);
  assert.equal(yg[1].img, "/bt.jpg");
});

test("foto di un'altra stampa solo se è la stessa carta (stesso nome)", async () => {
  const { sharedPhotos } = await import("../src/onepiece.js");
  const cards = [
    { id: 1, n: "The Queen - Wicked and Vain", num: "056", img: "/regina.jpg" },
    { id: 2, n: "Buzz Lightyear - On the Way", num: "056" },
    { id: 3, n: "Krillin, Tournament Entry", num: "BT25-030", img: "/krillin.jpg" },
    { id: 4, n: "Krillian, Tournament Entry", num: "BT25-030" },
    { id: 5, n: "SS Trunks, Tournament Battle to the Death // Trunks", num: "BT25-070", img: "/trunks.jpg" },
    { id: 6, n: "Trunks // SS Trunks, Tournament Battle to the Death", num: "BT25-070" },
  ];
  assert.equal(sharedPhotos(cards), 2);
  assert.equal(cards[1].img, undefined);
  assert.equal(cards[3].img, "/krillin.jpg");
  assert.equal(cards[5].img, "/trunks.jpg");
});

test("rapporto foil/normale dei giochi con la finitura da scegliere", () => {
  const cards = [
    { s: 1, fb: 1, en: [0.1, 10], en1: [1.0, 4] }, // 10 volte
    { s: 1, fb: 1, en: [0.5, 6], en1: [1.5, 3] }, // 3 volte
    { s: 1, fb: 1, en: [2, 5], en1: [8, 5] }, // 4 volte
    { s: 2, fb: 1, en: [1, 5], en1: [100, 5] }, // oltre 50: 50
    { s: 2, fb: 1, en: [1, 5], en1: [5, 2] }, // due sole offerte foil: fuori
    { s: 2, en: [1, 5], en1: [5, 5] }, // senza la scelta (solo foil): fuori
  ];
  const log = [];
  const k = foilCoefficient(cards, log, "Dragon Ball");
  assert.deepEqual(k.all, [7, 4]); // mediana di 3, 4, 10, 50
  assert.equal(k[1], undefined); // meno di FOIL_SET_MIN carte nel set
  assert.ok(log.includes("Dragon Ball rapporto foil/normale: 7 su 4 carte"));
  assert.equal(foilCoefficient([{ s: 1, en: [1, 5] }]), null);
});

test("A4: il rapporto foil/normale solo dalle carte di set, e per un set solo da 10 carte", () => {
  // Dati veri del catalogo del 19 novembre 2026: Lorcana "Errata Cards" (set 3581) dava 50 volte su 6 carte.
  assert.ok(!isFoilSetCard({ r: "Common", v: 'Errata Card | "Pasha"' }, "Errata Cards"));
  assert.ok(!isFoilSetCard({ r: "Promo", v: "1/P1" }, "Promos Year 1"));
  assert.ok(!isFoilSetCard({ r: "Common", v: "Pre-Release Stamped" }, "Series 7"));
  assert.ok(!isFoilSetCard({ r: "Common", v: "Gold Stamped" }, "History of Z"));
  assert.ok(isFoilSetCard({ r: "Uncommon", v: null }, "Cross Spirits"));
  // "World Martial Arts Tournament" è un set di buste: il nome del set non basta a escluderlo.
  assert.ok(isFoilSetCard({ r: "Common", v: null }, "World Martial Arts Tournament"));
  const card = (s, r, v = null) => ({ s, r, v, fb: 1, en: [0.1, 5], en1: [5, 5] });
  const cards = [];
  for (let i = 0; i < FOIL_SET_MIN; i++) cards.push({ ...card(1, "Common"), en1: [0.3, 5] }); // set 1: 3 volte, 10 carte
  for (let i = 0; i < 6; i++) cards.push(card(2, "Common", "Errata Card")); // le carte errata: fuori dal rapporto
  for (let i = 0; i < 6; i++) cards.push(card(3, "Common")); // set 3: 6 carte, niente rapporto suo
  const k = foilCoefficient(cards, [], "Lorcana", new Map([[1, "The First Chapter"], [2, "Errata Cards"], [3, "Rise of the Floodborn"]]));
  assert.deepEqual(k[1], [3, FOIL_SET_MIN]);
  assert.equal(k[2], undefined);
  assert.equal(k[3], undefined);
  assert.equal(k.all[1], FOIL_SET_MIN + 6);
});

test("tendenza Cardmarket di ogni carta dai prodotti che CardTrader collega (punto 4 della riverifica)", async () => {
  const { addCmTrends } = await import("../src/onepiece.js");
  const data = { cards: [{ id: 1 }, { id: 2 }, { id: 3, cmt: [5, 0] }] };
  const cmIds = new Map([[1, [10, 11]], [2, [20]]]);
  const guide = { priceGuides: [{ idProduct: 10, trend: 0, "trend-foil": 0 }, { idProduct: 11, trend: 9.654, "trend-foil": 12 }, { idProduct: 20, trend: null }] };
  assert.equal(addCmTrends(data, cmIds, guide), 1);
  // Il primo prodotto con una tendenza; senza nessuna, nessun campo (anche quello vecchio va via).
  assert.deepEqual(data.cards[0].cmt, [9.65, 12]);
  assert.equal(data.cards[1].cmt, undefined);
  assert.equal(data.cards[2].cmt, undefined);
});

test("tendenza Cardmarket sballata: oltre 3 volte dalla media a 30 giorni vale la mediana delle medie (come Valuation.cm)", async () => {
  const { addCmTrends, saneCmTrend } = await import("../src/onepiece.js");
  // Righe vere del listino del 28 dicembre 2026: premio dei Mondiali 2017, Monkey.D.Luffy OP05-060, Elsa 207 (foil).
  const guide = { priceGuides: [
    { idProduct: 394872, low: 599.95, trend: 0.02, avg1: 104.99, avg7: 234.14, avg30: 234.14 },
    { idProduct: 2, low: 1600, trend: 4434.34, avg1: 1500, avg7: 3542.38, avg30: 1246.33, "trend-foil": null },
    { idProduct: 3, trend: 773.87, avg30: 761.1, "trend-foil": 132.73, "avg1-foil": 266, "avg7-foil": 423.12, "avg30-foil": 628.57 },
    { idProduct: 4, trend: 3, avg1: 1, avg7: 1, avg30: 1 }, // tre volte giuste: ancora buona
    { idProduct: 5, trend: 0.02, avg30: null }, // senza media non si sa: resta
  ] };
  const data = { cards: [1, 2, 3, 4, 5].map((id) => ({ id })) };
  const log = [];
  assert.equal(addCmTrends(data, new Map([[1, [394872]], [2, [2]], [3, [3]], [4, [4]], [5, [5]]]), guide, { log }), 5);
  assert.deepEqual(data.cards.map((c) => c.cmt), [[234.14, 0], [1500, 0], [773.87, 423.12], [3, 0], [0.02, 0]]);
  assert.match(log[0], /sballate sostituite con le medie: 3;/);
  assert.equal(saneCmTrend(null), 0);
});

test("tendenza Cardmarket sopra la media: resta se l'ultima vendita e il minimo in vendita la confermano", async () => {
  const { saneCmTrend } = await import("../src/onepiece.js");
  // Righe vere del listino del 28 dicembre 2026: Bubbleman MF03-007, Elsa promo 3/P1 di Lorcana, Luffy OP07-109.
  assert.equal(saneCmTrend({ low: 805.81, trend: 988.9, avg1: 990, avg7: 141.88, avg30: 141.88 }), 988.9);
  assert.equal(saneCmTrend({ low: 5000, trend: 5928.28, avg1: 6000, avg7: 1000.17, avg30: 1000.17 }), 5928.28);
  assert.equal(saneCmTrend({ low: 2500, trend: 2129.85, avg1: 2500, avg7: 567.9, avg30: 567.9 }), 2129.85);
  // Al posto del minimo vale la media a 7 giorni: ultima vendita e settimana stanno sopra la metà della tendenza.
  assert.equal(saneCmTrend({ low: 1300, trend: 4000, avg30: 4000, "low-foil": 1300, "trend-foil": 7433.6, "avg1-foil": 11500, "avg7-foil": 4993.4, "avg30-foil": 2046.59 }, "-foil"), 7433.6);
  assert.equal(saneCmTrend({ low: 0.02, trend: 0.37, avg1: 0.3, avg7: 0.35, avg30: 0.06 }), 0.37); // Pure Hearted Son Goku 61
  // Una conferma sola non basta: minimo alto ma ultima vendita bassa, o il contrario.
  assert.equal(saneCmTrend({ low: 805.81, trend: 988.9, avg1: 141, avg7: 141.88, avg30: 141.88 }), 141.88);
  assert.equal(saneCmTrend({ low: 20, trend: 988.9, avg1: 990, avg7: 141.88, avg30: 141.88 }), 141.88);
  assert.equal(saneCmTrend({ trend: 988.9, avg1: 990, avg7: 141.88, avg30: 141.88 }), 141.88);
  // La tendenza crollata non ha questa eccezione: UFOroid Fighter CRV-034 (vendite TCGplayer 74,52 $).
  assert.equal(saneCmTrend({ low: 3.99, trend: 2.21, avg1: 3.99, avg7: 11.48, avg30: 20.48 }, "", { sold: 74.52, own: false }), 11.48);
});

// Righe vere del listino e di TCGplayer del 28 dicembre 2026 (Dragon Ball). L'app smentisce un'offerta quando tutte le altre fonti
// stanno sotto un decimo, e ignora le tendenze sotto 0,05 €.
const row = (low, trend, avg1, avg7, avg30) => ({ low, trend, avg1, avg7, avg30, "low-foil": low, "trend-foil": trend, "avg1-foil": avg1, "avg7-foil": avg7, "avg30-foil": avg30 });

test("tendenza segnaposto: non diventa una cifra da centesimi che smentisce l'offerta di un'altra stampa", async () => {
  const { saneCmTrend } = await import("../src/onepiece.js");
  // [riga, inserzione TCGplayer più economica in dollari]: resta il segnaposto.
  for (const [name, r, asked] of [
    ["King Vegeta P-355g, dorata del vincitore", row(0.1, 0.02, 0.13, 0.59, 1.73), 40],
    ["Universe 10, Assemble! DB2-064 foil", row(0.02, 0.02, 0.05, 0.05, 1.96), 20],
    ["Cabba DB2-098 foil", row(0.02, 0.02, 0.05, 0.04, 2.49), 7.75],
    ["Gowasu DB2-058 foil", row(0.02, 0.02, 0.05, 0.05, 0.29), 5.84],
  ]) assert.equal(saneCmTrend(r, "-foil", { asked }), 0.02, name);
  // Hyssop DB2-118 foil: la tendenza di partenza (1,16 €) va d'accordo con l'inserzione da 1,99 $, la mediana (0,35 €) no.
  assert.equal(saneCmTrend(row(0.02, 1.16, 0.05, 1.13, 0.35), "-foil", { asked: 1.99 }), 1.16);
  // Shu DB1-036 foil: né 0,05 € né 0,58 € sono di una carta in vendita da 9,99 $.
  assert.equal(saneCmTrend(row(0.02, 0.05, 0.85, 0.52, 0.58), "-foil", { asked: 9.99 }), 0);
  // Una carta davvero da centesimi continua a smentire un'offerta fuori dal mondo: Panchia DB2-144 foil (4,60 €, su TCGplayer da
  // 0,37 $), Basil DB2-111 in francese (7,60 €), Trunks 001 (21,39 €).
  assert.equal(saneCmTrend(row(0.02, 0.02, 0.05, 0.18, 0.27), "-foil", { asked: 0.37 }), 0.05);
  assert.equal(saneCmTrend(row(0.3, 0.02, 0.3, 0.5, 4.94)), 0.5);
  assert.equal(saneCmTrend(row(0.2, 0.02, 0.25, 0.77, 0.95)), 0.25);
});

test("tendenza rialzata dalle medie: mai oltre le vendite TCGplayer, né oltre ultima vendita e minimo se stanno molto sotto", async () => {
  const { saneCmTrend } = await import("../src/onepiece.js");
  // [riga, vendite TCGplayer in dollari, offerta che non deve più sembrare confermata]
  for (const [name, r, sold, offer] of [
    ["Lord Slug DB3-092", row(0.15, 0.85, 0.02, 2.88, 4.51), 1.1, 13.16],
    ["Kakunsa DB2-072", row(1.5, 0.02, 2, 4.63, 7.77), 1, 11.96],
    ["Chilled DB3-044", row(0.96, 0.02, 2, 4.05, 7.26), 0.47, 11.16],
    ["Nuova Shenron BT12-109", row(0.99, 0.8, 2, 4.04, 5.72), 0.55, 9.1],
    ["Piccolo TB2-027 foil", row(0.98, 0.13, 0.95, 0.81, 1.23), 0.45, 8.85],
    ["Double Shot Vegeta 10 (senza prodotto TCGplayer)", row(4, 2.49, 4, 14.38, 14.38), 0, 50.64],
  ]) {
    const t = saneCmTrend(r, "", { sold });
    assert.ok(t >= r.trend && t < offer / 10, `${name}: ${t}`);
  }
  // Beerus Ball BT8-022 foil (0,28 €, dentro le medie): non la tocca nessuna regola.
  assert.equal(saneCmTrend(row(0.3, 0.28, 0.4, 0.45, 0.68), "-foil", { sold: 1.02 }), 0.28);
  // Rialzo confermato: Robelu 154 (minimo 17,50 €, ultima vendita 15,50 €).
  assert.equal(saneCmTrend(row(17.5, 0.36, 15.5, 19.36, 34.9)), 19.36);
  // Vendite da pochi centesimi (Bardock the Resolute BT10-127, 0,03 $): non si torna a un segnaposto che l'app ignora.
  assert.equal(saneCmTrend(row(0.02, 0.02, 0.05, 0.12, 0.29), "", { sold: 0.03 }), 0.05);
  // Yu-Gi-Oh!, una tendenza per due edizioni: le vendite della unlimited non limitano (Trial of Nightmare LOB-012, 0,17 $).
  assert.equal(saneCmTrend(row(0.02, 0.02, 0.99, 0.53, 1.83), "", { sold: 0.17, own: false }), 0.99);
});

test("tendenza Cardmarket: vendite e inserzioni TCGplayer della versione giusta (normale, foil, edizioni)", async () => {
  const { addCmTrends } = await import("../src/onepiece.js");
  const guide = { priceGuides: [{ idProduct: 1, ...row(0.15, 0.85, 0.02, 2.88, 4.51) }, { idProduct: 2, ...row(3.99, 2.21, 3.99, 11.48, 20.48) }] };
  const ids = new Map([[1, [1]], [2, [1]], [3, [2]]]);
  // 1: due finiture, le vendite della foil non limitano la normale; 2: una finitura sola, vale l'unica vendita.
  const data = { cards: [{ id: 1, fb: 1, tm: [1.1, 2] }, { id: 2, tm: [1.1, 0] }] };
  addCmTrends(data, ids, guide, { asks: new Map([[1, [0.5, 30]]]) });
  assert.deepEqual(data.cards[0].cmt, [1.1, 0], "la foil, in vendita da 30 $, non è di quella riga");
  assert.deepEqual(data.cards[1].cmt, [1.1, 1.1]);
  const yugioh = { cards: [{ id: 3, tm: [0, 74.52] }] };
  addCmTrends(yugioh, ids, guide, { editions: true });
  assert.equal(yugioh.cards[0].cmt[0], 11.48);
});

test("Yu-Gi-Oh!: prodotto Cardmarket di un'altra carta del set, corretto solo se quello giusto è uno", async () => {
  const { addCmTrends } = await import("../src/onepiece.js");
  const p = (idProduct, name, idExpansion) => ({ idProduct, name, idExpansion });
  const singles = [p(788766, "Rescue-ACE Monitor", 5735), p(788482, "Borreload Dragon", 5735), p(671655, "Rescue-ACE Monitor", 5136),
    p(10, "Book of Moon (V.1 - Common)", 1), p(11, "Book of Moon (V.2 - Ultra Rare)", 1), p(12, "Kuriboh", 1), p(20, "Marie the Fallen One", 2), p(21, "Darklord Marie", 2)];
  const guide = { priceGuides: [[788766, 0.16], [788482, 0.4], [671655, 1], [10, 5], [11, 9], [12, 0.2], [20, 3], [21, 7]].map(([idProduct, trend]) => ({ idProduct, trend })) };
  const make = () => ({ cards: [
    { id: 301226, n: "Rescue-ACE Monitor", s: 3762 }, { id: 2, n: "Borreload Dragon", s: 3762 },
    { id: 3, n: "Book of Moon", s: 7 }, { id: 4, n: "Kuriboh", s: 7 }, // due prodotti possibili: resta com'è
    { id: 5, n: "Darklord Marie", s: 8 }, // carta rinominata: il prodotto non è di un'altra carta del set
  ] });
  const ids = new Map([[301226, [788482]], [2, [788482]], [3, [12]], [4, [12]], [5, [20]]]);
  const data = make();
  addCmTrends(data, ids, guide, { singles });
  assert.deepEqual(data.cards.map((c) => c.cmt[0]), [0.16, 0.4, 0.2, 0.2, 3]);
  // Senza il catalogo delle carte singole restano i collegamenti di CardTrader.
  const plain = make();
  addCmTrends(plain, ids, guide);
  assert.equal(plain.cards[0].cmt[0], 0.4);
});

test("Yu-Gi-Oh!: l'esistenza di lingue ed edizioni viene dal catalogo dei set, i prezzi dopo", async () => {
  const bp = (id, name, num, exp) => ({ id, name, version: "Ultra Rare", fixed_properties: { collector_number: num, yugioh_rarity: "Ultra Rare" }, expansion_id: exp });
  const o = (price, firstEdition, lang = "en", extra = {}) => ({ price, currency: "EUR", condition: "Near Mint", firstEdition, graded: false, bundle: 1, quantity: 1, language: lang, ...extra });
  // set 1: solo 1ª edizione (inglese e italiano); 2: solo unlimited (inglese); 3: tutte e due (inglese); 4: solo limited; 5: senza fonte
  const exps = [1, 2, 3, 4, 5].map((i) => ({ id: i, code: `s${i}`, name: `Set ${i}` }));
  const offers = {
    1: { 11: { en: [o(10, false), o(12, false), o(14, false, "en", { condition: "Played" })], it: [o(7, false), o(8, false)], fr: [o(5, false)] } },
    2: { 21: { en: [o(3, true), o(4, false), o(5, false), o(2, false, "en", { condition: "Played" }), o(2.1, true, "en", { condition: "Played" }), o(2.2, false, "en", { condition: "Played" })] } },
    3: { 31: { en: [o(20, false), o(22, false), o(300, true), o(310, true)] } },
    4: { 41: { en: [o(2, true), o(3, false)] } },
    5: { 51: { en: [o(9, false), o(40, true)] } },
  };
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => exps,
    blueprints: async (exp) => [bp(exp * 10 + 1, `Carta ${exp}`, "001", exp)],
    async offersByExpansion(exp, lang) {
      return new Map(Object.entries(offers[exp] ?? {}).map(([k, v]) => [Number(k), v[lang] ?? []]).filter(([, v]) => v.length));
    },
    offersByBlueprint: async () => [],
  };
  const setCache = { v: 1, s: {
    1: { p: "x", l: ["en", "it"], ed: { en: "1", it: "1" } },
    2: { p: "x", l: ["en"], ed: { en: "u" } },
    3: { p: "x", l: ["en"], ed: { en: "1u" } },
    4: { p: "x", l: ["en"], ed: { en: "l" } },
  } };
  const { data, log } = await buildYuGiOh({ ct, setCache });
  const by = Object.fromEntries(data.cards.map((c) => [c.s, c]));
  assert.equal(by[1].en1[1], 3);
  // Passaggio (FIRST_ONLY_ALSO_BASE): la stessa stima anche nel campo base, per le app che non leggono "ed".
  assert.deepEqual(by[1].en, by[1].en1);
  assert.deepEqual(by[1].it1, [7, 2]);
  assert.deepEqual(by[1].it, [7, 2]);
  assert.equal(by[1].c, undefined);
  assert.equal(by[1].fr, undefined);
  assert.equal(by[1].fr1, undefined);
  assert.equal(by[2].en[1], 6);
  assert.equal(by[2].en1, undefined);
  assert.ok(by[2].c.en);
  assert.deepEqual(by[3].en, [20, 2]);
  assert.deepEqual(by[3].en1, [300, 2]);
  assert.deepEqual(by[4].en, [2, 2]);
  assert.equal(by[4].en1, undefined);
  assert.deepEqual(by[5].en, [9, 1]);
  assert.deepEqual(by[5].en1, [40, 1]);
  assert.deepEqual(data.sets.find((s) => s.id === 1).ed, { en: "1", it: "1" });
  assert.equal(data.sets.find((s) => s.id === 5).l, undefined);
  assert.ok(log.some((l) => /solo 1ª edizione/.test(l)));
});

test("Yu-Gi-Oh!: con 1ª edizione e unlimited nel catalogo la unlimited senza offerte sue resta senza prezzo (B1)", async () => {
  // 16 dicembre 2026, deciso dall'utente ("Sì, come consigli"): in Yu-Gi-Oh! 1ª edizione e unlimited sono carte diverse. Dove
  // il catalogo (campo "ed" della carta, se no del set) dice che esistono tutte e due, le sole offerte di 1ª edizione non fanno
  // più il prezzo della unlimited. Set di un'edizione sola ed edizioni sconosciute: come prima.
  const bp = (id, exp) => ({ id, name: `Carta ${id}`, version: "Ultra Rare", fixed_properties: { collector_number: `00${id % 10}`, yugioh_rarity: "Ultra Rare" }, expansion_id: exp });
  const o = (price) => ({ price, currency: "EUR", condition: "Near Mint", firstEdition: true, graded: false, bundle: 1, quantity: 1, language: "en" });
  const firstOnly = [o(30), o(32), o(34)];
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [1, 2, 3, 4].map((i) => ({ id: i, code: `s${i}`, name: `Set ${i}` })),
    // set 1 e 2: due carte, la seconda con le edizioni sue (cardEditionsFromGalleries)
    blueprints: async (exp) => [bp(exp * 10 + 1, exp), ...(exp <= 2 ? [bp(exp * 10 + 2, exp)] : [])],
    async offersByExpansion(exp, lang) {
      if (lang !== "en") return new Map();
      return new Map([[exp * 10 + 1, firstOnly], ...(exp <= 2 ? [[exp * 10 + 2, firstOnly]] : [])]);
    },
    offersByBlueprint: async () => [],
  };
  const setCache = { v: 1, s: {
    // set 1: tutte e due le edizioni; la carta 2 solo 1ª edizione (galleria)
    1: { p: "x", l: ["en"], ed: { en: "1u" }, cl: ["en"], c: { "s1-002": ["Carta 12", { en: "1" }] } },
    // set 2: solo 1ª edizione; la carta 2 con tutte e due (galleria)
    2: { p: "x", l: ["en"], ed: { en: "1" }, cl: ["en"], c: { "s2-002": ["Carta 22", { en: "1u" }] } },
    // set 3: lingua stampata ma senza edizioni dalla fonte
    3: { p: "x", l: ["en"] },
    // set 4: senza fonte
  } };
  const { data, log } = await buildYuGiOh({ ct, setCache });
  const by = Object.fromEntries(data.cards.map((c) => [c.id, c]));
  const sets = new Map(data.sets.map((s) => [s.id, s]));
  // Tutte e due le edizioni (dal set o dalla carta): base vuoto, 1ª edizione piena, niente prezzi per condizione.
  for (const id of [11, 22]) {
    assert.equal(by[id].en, undefined, `carta ${id}`);
    assert.deepEqual(by[id].en1, [32, 3], `carta ${id}`);
    assert.equal(by[id].c, undefined, `carta ${id}`);
    // Storico e rapporti di lingua non leggono la 1ª edizione al posto della unlimited (nessun legame tra le due); la rotazione
    // delle ricerche eBay, che servono tutte e due le edizioni, sì (ebayValueEstimate, come prima).
    assert.equal(editionEstimate(by[id], "en", sets.get(by[id].s)), undefined, `carta ${id}`);
    assert.deepEqual(ebayValueEstimate(by[id], "en", sets.get(by[id].s)), [32, 3], `carta ${id}`);
  }
  const cents = ctCents(data, "yg");
  assert.equal(cents["yg-1"]?.[11], undefined);
  assert.equal(cents["yg-2"]?.[22], undefined);
  assert.deepEqual(cents["yg-1"]?.[12], { en: 3200 });
  assert.deepEqual(by[22].ed, { en: "1u" });
  // Solo 1ª edizione (dal set o dalla carta): come prima, la stessa stima anche nel base (FIRST_ONLY_ALSO_BASE).
  for (const id of [12, 21]) {
    assert.deepEqual(by[id].en1, [32, 3], `carta ${id}`);
    assert.deepEqual(by[id].en, by[id].en1, `carta ${id}`);
  }
  // Edizioni sconosciute (set senza "ed" o senza fonte): come prima, il base prende la stima della 1ª edizione.
  for (const id of [31, 41]) {
    assert.deepEqual(by[id].en, [32, 3], `carta ${id}`);
    assert.deepEqual(by[id].en1, [32, 3], `carta ${id}`);
  }
  assert.ok(log.some((l) => /2 divise con tutte e due le edizioni dal catalogo, 1 divise senza edizioni dalla fonte/.test(l)));
});

test("Yu-Gi-Oh!: il rapporto di lingua non conta le unlimited senza prezzo (B1)", () => {
  // Dove esistono tutte e due le edizioni e la unlimited non ha offerte il base è vuoto: quelle carte non entrano nel rapporto
  // (prima ci entravano con la stima della 1ª edizione, mescolando le due edizioni). Il rapporto è quello delle sole carte con
  // le unlimited in vendita.
  const sets = new Map([[1, { id: 1, l: ["en", "it"], ed: { en: "1u", it: "1u" } }]]);
  const unl = [], mixed = [];
  for (let i = 0; i < 40; i++) unl.push({ id: i, s: 1, en: [10, 5], it: [8, 5] });
  for (let i = 0; i < 40; i++) mixed.push(unl[i], { id: 100 + i, s: 1, en1: [10, 5], it1: [5, 5] });
  const a = languageCoefficients(unl, ["en", "it"], [], "", sets), b = languageCoefficients(mixed, ["en", "it"], [], "", sets);
  assert.deepEqual(b, a);
  assert.equal(languageCoefficients(mixed.filter((c) => c.id >= 100), ["en", "it"], [], "", sets).it, undefined);
});

test("Yu-Gi-Oh!: le gradate seguono le edizioni del catalogo", async () => {
  const g = (price, lang, firstEdition) => ({ price, currency: "EUR", condition: "Near Mint", firstEdition, graded: true, description: "PSA 10", bundle: 1, quantity: 1, language: lang });
  const bp = (id, exp) => ({ id, name: `Carta ${id}`, version: "Ultra Rare", fixed_properties: { collector_number: "001", yugioh_rarity: "Ultra Rare" }, expansion_id: exp });
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [{ id: 1, code: "a", name: "A" }, { id: 2, code: "b", name: "B" }],
    blueprints: async (exp) => [bp(exp * 10, exp)],
    async offersByExpansion(exp) {
      return new Map([[exp * 10, [{ price: 500, currency: "EUR", condition: "Near Mint", firstEdition: false, graded: false, bundle: 1, quantity: 1, language: "en" }]]]);
    },
    offersByBlueprint: async () => [g(900, "en", true), g(950, "en", true), g(100, "fr", true)],
  };
  const setCache = { v: 1, s: { 1: { p: "x", l: ["en"], ed: { en: "1" } }, 2: { p: "x", l: ["en", "fr"], ed: { en: "1u", fr: "u" } } } };
  const { data } = await buildYuGiOh({ ct, setCache });
  const by = Object.fromEntries(data.cards.map((c) => [c.s, c]));
  assert.ok(by[1].g.en["PSA 10"]);
  assert.equal(by[1].g.fr, undefined);
  assert.equal(by[2].g?.en, undefined);
  assert.ok(by[2].g.fr["PSA 10"]);
});

test("Yu-Gi-Oh!: rapporto di lingua col campo dell'edizione che esiste (set a sola 1ª edizione)", () => {
  // Set 1: inglese e italiano solo 1ª edizione, prezzi solo in "xx1" (dopo il passaggio). Set 2: senza fonte, come prima.
  const sets = new Map([[1, { id: 1, l: ["en", "it"], ed: { en: "1", it: "1" } }], [2, { id: 2 }]]);
  const cards = [];
  for (let i = 0; i < 40; i++) cards.push({ id: i, s: 1, en1: [10, 5], it1: [7, 5] });
  for (let i = 0; i < 40; i++) cards.push({ id: 100 + i, s: 2, en: [10, 5], it: [7, 5], en1: [50, 5] });
  const withSets = languageCoefficients(cards, ["en", "it"], [], "", sets);
  assert.equal(withSets.it.all[1], 80);
  assert.equal(Math.round(withSets.it.all[0] * 100), 70);
  assert.deepEqual(withSets.it[1], [0.7, 40]);
  // Senza le edizioni dei set le carte del set 1 restano fuori (come prima).
  assert.equal(languageCoefficients(cards, ["en", "it"]).it.all[1], 40);
});

test("Yu-Gi-Oh!: set nuovi non nella cache letti per la notte, con l'avviso nel registro", async () => {
  const bp = (id, exp) => ({ id, name: `Carta ${id}`, version: "Ultra Rare", fixed_properties: { collector_number: "001", yugioh_rarity: "Ultra Rare" }, expansion_id: exp });
  const o = (price, firstEdition) => ({ price, currency: "EUR", condition: "Near Mint", firstEdition, graded: false, bundle: 1, quantity: 1, language: "en" });
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [{ id: 1, code: "a", name: "A" }, { id: 2, code: "b", name: "B" }],
    blueprints: async (exp) => [bp(exp * 10, exp)],
    async offersByExpansion(exp, lang) {
      return lang === "en" ? new Map([[exp * 10, [o(5, false), o(6, true)]]]) : new Map();
    },
    offersByBlueprint: async () => [],
  };
  const setCache = { v: 1, s: { 1: { p: "x", l: ["en"], ed: { en: "1u" } } } };
  let asked = null;
  const refreshSets = async ({ cache, sets, max }) => {
    asked = { ids: sets.map((s) => s.id), max };
    return { cache: { v: 1, s: { ...cache.s, 2: { p: "y", l: ["en"], ed: { en: "1" } } } }, log: ["Yugipedia: 1 set riletti"] };
  };
  const { data, log } = await buildYuGiOh({ ct, setCache, refreshSets });
  assert.equal(asked.max, 0);
  assert.deepEqual(data.sets.find((s) => s.id === 2).ed, { en: "1" });
  assert.deepEqual(data.cards.find((c) => c.s === 2).en1, [5, 2]);
  assert.ok(log.some((l) => /^! .*1 set nuovi non nella cache, 1 letti da Yugipedia/.test(l)));
});

test("Yu-Gi-Oh!: edizione della singola carta (Zexal Collection Tin: Gagagabolt solo Limited, Freezadon solo 1ª edizione)", async () => {
  // 1° dicembre 2026, deciso dall'utente ("Sì, segui i consigli"): nello stesso set «1l» la carta Limited prende tutte le
  // offerte come Limited (campi "it" e "c"), quella di 1ª edizione come 1ª edizione ("it1", e "it" per le app vecchie).
  const bp = (id, name, num) => ({ id, name, version: "Ultra Rare", fixed_properties: { collector_number: num, yugioh_rarity: "Ultra Rare" }, expansion_id: 1290 });
  const o = (price, firstEdition, extra = {}) => ({ price, currency: "EUR", condition: "Near Mint", firstEdition, graded: false, bundle: 1, quantity: 1, language: "it", ...extra });
  const offers = {
    31: [o(10, true), o(12, false), o(14, false), o(5, true, { condition: "Played" }), o(6, false, { condition: "Played" }), o(7, false, { condition: "Played" })],
    32: [o(3, false), o(4, true)],
  };
  const ct = {
    get: async (p) => (p === "games" ? [{ id: 4, name: "Yu-Gi-Oh!", display_name: "Yu-Gi-Oh!" }] : []),
    expansions: async () => [{ id: 1290, code: "ztin", name: "2013 Zexal Collection Tin" }],
    blueprints: async () => [bp(31, "Gagagabolt", "003ul"), bp(32, "Number 19: Freezadon", "003")],
    async offersByExpansion(exp, lang) {
      return lang === "it" ? new Map(Object.entries(offers).map(([k, v]) => [Number(k), v])) : new Map();
    },
    offersByBlueprint: async () => [],
  };
  const setCache = { v: 1, s: { 1290: {
    p: "Zexal Collection Tin", l: ["en", "it"], ed: { en: "1l", it: "1l" }, cl: ["en", "it"],
    c: { "ztin-003": ["Number 19: Freezadon", { en: "1", it: "1" }], "ztin-v03": ["Gagagabolt", { en: "l", it: "l" }] },
  } } };
  const { data, log } = await buildYuGiOh({ ct, setCache });
  const bolt = data.cards.find((c) => c.id === 31);
  const freeze = data.cards.find((c) => c.id === 32);
  assert.deepEqual(bolt.ed, { en: "l", it: "l" });
  assert.equal(bolt.it[1], 6); // tutte le offerte, anche quelle spuntate «1ª edizione»
  assert.equal(bolt.it1, undefined);
  assert.ok(bolt.c.it); // i prezzi per condizione (che l'app legge come quelli della copia non di 1ª edizione)
  assert.deepEqual(freeze.ed, { en: "1", it: "1" });
  assert.equal(freeze.it1[1], 2);
  assert.deepEqual(freeze.it, freeze.it1); // FIRST_ONLY_ALSO_BASE
  assert.equal(freeze.c, undefined);
  assert.deepEqual(data.sets[0].ed, { en: "1l", it: "1l" });
  assert.ok(log.some((l) => /edizioni per carta dalle gallerie di Yugipedia: 2 carte abbinate su 2 \(2 con edizioni diverse dal set\)/.test(l)));
});

test("prezzi veri poco sopra le migliaia tenuti (28 dicembre 2026), la commissione di CardTrader no", () => {
  for (const p of [1024.28, 1036.04, 1027.37, 1045, 2049, 3045]) assert.equal(isPlaceholderPrice(p), false, String(p));
  for (const p of [1000, 1000.64, 1012.2, 2024.4, 3036.6, 4000.64, 5028, 5061, 10000, 10122.14, 20244]) assert.equal(isPlaceholderPrice(p), true, String(p));
});

test("numero copiato su tutto il set (Pre-Release di OP-15): quello della stessa carta negli altri set, solo se è uno", () => {
  const names = ["Sea Cat", "Cabaji", "Cavendish", "Koby", "Enel", "Mai Vista"];
  const cards = [
    ...names.map((n, i) => ({ id: i + 1, n, num: "OP15-004", v: "Pre-Release Stamp", s: 2 })),
    { id: 11, n: "Sea Cat", num: "OP15-004", s: 1 }, { id: 12, n: "Cabaji", num: "OP15-005", s: 1 }, { id: 13, n: "Cavendish", num: "OP15-006", s: 1 },
    { id: 14, n: "Koby", num: "OP15-009", s: 1 }, { id: 15, n: "Koby", num: "OP11-001", s: 3 },
    { id: 16, n: "Enel", num: "OP15-058", s: 1 }, { id: 17, n: "Enel", num: "OP15-060", s: 1 },
  ];
  const r = fixSharedNumbers(cards);
  assert.deepEqual(cards.slice(0, 6).map((c) => c.num), ["OP15-004", "OP15-005", "OP15-006", "OP15-009", "OP15-004", "OP15-004"]);
  assert.equal(r.fixed, 3);
  assert.deepEqual(cards.filter((c) => c.nf).map((c) => c.n), ["Cabaji", "Cavendish", "Koby"], "segno per rifare la ricerca eBay");
  assert.deepEqual(r.left.map((c) => c.n), ["Enel", "Mai Vista"], "due numeri o nessuno: resta com'è");
  // Due nomi con lo stesso numero sono un refuso di un nome, non un numero copiato.
  const two = [{ id: 1, n: "Zoro", num: "OP09-076", s: 1 }, { id: 2, n: "Roronoa Zoro", num: "OP09-076", s: 1 }, { id: 3, n: "Zoro", num: "OP09-001", s: 2 }];
  assert.equal(fixSharedNumbers(two).fixed, 0);
  assert.equal(two[0].num, "OP09-076");
});
