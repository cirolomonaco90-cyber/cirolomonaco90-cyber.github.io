import test from "node:test";
import assert from "node:assert/strict";
import { bucketOf, isAccessory, classic30, titleLang, matches, bucketPrices, plan, buildUniverse, query, sealedWords, sealedBucket, run, intervalFor, dailyDemand, searchKey, CRITERIO, CRITERIO_JA } from "../src/ebay-prezzi.js";
import { baseNumber, printRules, printOk } from "../src/ebay-stampe.js";

test("secchio dal titolo: lingua, variante e voto", () => {
  // Chi non dice la lingua sta nel secchio "xx": su eBay.it sono quasi tutte carte italiane, non inglesi.
  assert.equal(bucketOf("Gengar 11/110 Legendary Collection Reverse Holo NM"), "xx|r");
  assert.equal(bucketOf("Gengar 11/110 Legendary Collection Reverse Holo NM English"), "en|r");
  assert.equal(bucketOf("Charizard 4/102 Set Base 1a Edizione ITA"), "it|1");
  assert.equal(bucketOf("Charizard 4/102 Base Set Shadowless Holo ENG"), "en|s");
  assert.equal(bucketOf("Charizard 4/102 PSA 10 Gem Mint"), "xx|g:PSA 10");
  assert.equal(bucketOf("Pikachu 25/102 BGS 9.5 japanese"), "ja|g:BGS 9.5");
  assert.equal(bucketOf("Articuno di Galar SWSH123 Staff promo"), "xx|st");
  assert.equal(bucketOf("Lugia 9/111 Prerelease stamp italiano"), "it|pr");
  assert.equal(bucketOf("Lugia 9/111 Holo Rare Deutsch"), "de|n");
  // Lotti, falsi, gradate senza voto: scartate.
  assert.equal(bucketOf("Lotto 50 carte Pokemon Charizard 4/102"), null);
  assert.equal(bucketOf("Charizard 4/102 proxy custom"), null);
  assert.equal(bucketOf("Charizard 4/102 graded slab"), null);
  // Ristampe (Celebrations) e copie rovinate fuori; una carta di Celebrations accetta le sue parole.
  assert.equal(bucketOf("Shining Charizard 107/105 Celebrations Classic Collection"), null);
  assert.equal(bucketOf("Shining Charizard 107/105 Celebrations", { reprintOk: true }), "xx|n");
  assert.equal(bucketOf("Charizard 4/102 Base Set Heavily Played HP"), null);
  assert.equal(bucketOf("Charizard 4/102 PSA 9"), "xx|g:PSA 9"); // le gradate restano (il voto dice la condizione)
});

test("lingua: inglese solo se il titolo lo dice (titoli veri di eBay.it, 10 novembre 2026)", () => {
  assert.equal(titleLang("Dragonite 4/62 Fossil Holo Unlimited"), null);
  assert.equal(titleLang("Pokemon Dragonite EX 106/108 XY Evolutions Full Art Ultra Rare ENGLISH"), "en");
  assert.equal(titleLang("Carta Pokemon Dragonite 4/62 Fossil holo inglese near mint"), "en");
  // "EN" in maiuscolo come sigla della lingua; "en" in un titolo spagnolo o in un titolo tutto maiuscolo no.
  assert.equal(titleLang("Wizards of the Coast Dragonite Fossil Holo Rara Illimitata 4/62 EN 1999 100HP"), "en");
  assert.equal(titleLang("Umbreon VMAX - 215/203 - Pokémon Cielos en Evolución Arte Alternativo Ultra Raro"), null);
  assert.equal(titleLang("UMBREON VMAX 215/203 CIELOS EN EVOLUCION"), null);
  // Le altre lingue vincono su un "EN" messo per altro.
  assert.equal(titleLang("One Piece Usopp Op10-042 (Playmat - Edizione Limitata Vol. 3 Promo) JP NM"), "ja");
  assert.equal(titleLang("Charizard 4/102 Set Base ITA EN disponibili"), "it");
  // Prodotti che in italiano non esistono (One Piece): chi non dice la lingua vende la carta inglese.
  assert.equal(bucketOf("Enel OP15-060 Super Rare Adventure on Kami's Island One Piece Foil Near Mint", { plain: "en" }), "en|n");
  assert.equal(bucketOf("Enel OP15-060 SR JAP NM - One Piece Card", { plain: "en" }), "ja|n");
});

test("il titolo parla del prodotto: nome e numero col totale, o le parole del sigillato", async () => {
  const p = { kind: "card", name: "Gengar", number: "11", total: 110 };
  assert.ok(matches("Gengar 11/110 Legendary Collection Reverse", p));
  assert.ok(matches("GENGAR 011/110 LC", p));
  assert.ok(!matches("Gengar 5/110 Legendary Collection", p));
  assert.ok(!matches("Haunter 11/110", p));
  assert.ok(matches("Monkey D. Luffy OP05-119 Parallel", { kind: "card", name: "Monkey.D.Luffy", number: "OP05-119" }));
  const box = { kind: "sealed", must: sealedWords("Evolving Skies Booster Box") };
  assert.ok(matches("Pokemon Evolving Skies Booster Box sealed", box));
  assert.ok(!matches("Evolving Skies Booster Pack", box));
  // Per somiglianza (20 novembre 2026): una lettera diversa, plurali, la serie che manca; il tipo di confezione mai.
  const named = { kind: "sealed", name: "Scarlet & Violet: 151 Ultra-Premium Collection" };
  assert.ok(matches("Pokemon 151 Ultra Premium Collection sealed", named));
  assert.ok(!matches("Pokemon 151 Elite Trainer Box", named));
  assert.ok(matches("Pokemon Evolving Skys Booster Box", { kind: "sealed", name: "Evolving Skies Booster Box" }));
  assert.ok(!matches("Pokemon Evolving Skies Booster Bundle", { kind: "sealed", name: "Evolving Skies Booster Box" }));
  // Titoli tradotti da eBay.it (inserzioni vere del 20 novembre 2026), col nome italiano del set.
  const { sealedNeed } = await import("../src/somiglianza.js");
  const grass = { kind: "sealed", name: "Base Set 2: Grass Chopper Theme Deck" };
  assert.ok(matches('Set Base 2 "Grass Chopper" Mazzo Tematico Precostruito Pokemon TCG WOTC - Sigillato', grass));
  const skies = { kind: "sealed", name: "Evolving Skies Booster Box", need: sealedNeed("Evolving Skies Booster Box", { "Evolving Skies": "Cieli in Evoluzione" }) };
  assert.ok(matches("Pokemon - Scatola di potenziamento Cieli in evoluzione", skies));
  assert.ok(matches("Pokemon TCG Spada e Scudo Cieli in Evoluzione Booster Box SIGILLATO", skies));
  assert.ok(!matches("Pokemon TCG Evolving Skies Elite Trainer Box ETB sigillato in fabbrica", skies));
  assert.ok(!matches("Pokémon TCG Spada e Scudo Cieli in Evoluzione Scatola Allenatore Elite", skies));
  // Carte: nome simile, il numero sempre esatto.
  assert.ok(matches("Pokemon Charizrd 4/102 Base Set", { kind: "card", name: "Charizard", number: "4", total: 102 }));
  assert.ok(matches("Elsa Regina delle Nevi 41/204 Lorcana", { kind: "card", name: "Elsa - Snow Queen", number: "41" }));
  assert.ok(matches("Pikachuex 238/191", { kind: "card", name: "Pikachu ex", number: "238", total: 191 }));
  assert.ok(!matches("Charizard 5/102 Base Set", { kind: "card", name: "Charizard", number: "4", total: 102 }));
});

test("prezzi per secchio: solo euro, solo inserzioni del prodotto, mediana delle più economiche", () => {
  const p = { kind: "card", name: "Gengar", number: "11", total: 110 };
  const items = [
    { title: "Gengar 11/110 Reverse Holo", price: 100, currency: "EUR" },
    { title: "Gengar 11/110 Reverse Holo NM", price: 120, currency: "EUR" },
    { title: "Gengar 11/110 Reverse Holo LP", price: 20, currency: "EUR" }, // giocata: fuori
    { title: "Gengar 11/110 Reverse Holo ITA", price: 90, currency: "EUR" },
    { title: "Gengar 11/110 Holo", price: 40, currency: "EUR" },
    { title: "Gengar 11/110 PSA 9", price: 300, currency: "EUR" },
    { title: "Gengar 11/110 Holo", price: 35, currency: "USD" }, // non euro
    { title: "Haunter 11/110", price: 5, currency: "EUR" }, // altra carta
  ];
  assert.deepEqual(bucketPrices(items, p), { "xx|r": [110, 2], "it|r": [90, 1], "xx|n": [40, 1], "xx|g:PSA 9": [300, 1] });
});

test("frequenza per valore: i cari spesso, i trascurabili di rado, la metà se in collezione", () => {
  assert.equal(intervalFor(4600, false), 2);
  assert.equal(intervalFor(300, false), 4);
  assert.equal(intervalFor(60, false), 7);
  assert.equal(intervalFor(25, false), 14);
  assert.equal(intervalFor(8, false), 30);
  assert.equal(intervalFor(2, false), 90);
  assert.equal(intervalFor(0.1, false), 180);
  assert.equal(intervalFor(60, true), 3.5);
  assert.equal(intervalFor(4600, true), 2); // mai sotto 2 giorni
  assert.equal(dailyDemand([{ id: "a", value: 4600 }, { id: "b", value: 0.1 }], new Set()), 1); // 0,5 + 0,006
});

test("rotazione: dovuti per ritardo, mai cercati come ritardo doppio, entro la quota", () => {
  const u = [
    { id: "cara", value: 1500 }, { id: "media", value: 30 }, { id: "poco", value: 0.5 }, { id: "nuova", value: 10 }, { id: "nuovaPoco", value: 0.2 },
  ];
  // Oggi 200. cara: 6 giorni fa, intervallo 2 → ritardo 3; media: 20 giorni fa, 14 → 1,43; poco: 100 giorni fa, 180 → non ancora.
  const state = { cara: { d: 194, c: CRITERIO }, media: { d: 180, c: CRITERIO }, poco: { d: 100, c: CRITERIO } };
  assert.deepEqual(plan(u, state, new Set(), 200, 10).map((p) => p.id), ["cara", "nuova", "nuovaPoco", "media"]);
  assert.deepEqual(plan(u, state, new Set(), 200, 2).map((p) => p.id), ["cara", "nuova"]);
  // In collezione la poco cara ha intervallo 90: 100 giorni fa → dovuta.
  assert.ok(plan(u, state, new Set(["poco"]), 200, 10).some((p) => p.id === "poco"));
  // Le voci col criterio di prima (somiglianza, 20 novembre 2026) si rifanno: contano come mai cercate.
  assert.ok(plan(u, { ...state, poco: { d: 100, c: 2 } }, new Set(), 200, 10).some((p) => p.id === "poco"));
});

test("universo: carte con numero e totale, giapponesi coi nomi inglesi, giochi CardTrader, sigillati", () => {
  const u = buildUniverse({
    cards: {
      "lc-11": { id: "lc-11", set: "lc", localId: "11", name: "Gengar", cm: 1, variants: [1, 2] },
      "lc-99": { id: "lc-99", set: "lc", localId: "99", name: "Caterpie", cm: 3 },
    },
    cardsJa: { "PMCG5-45": { id: "PMCG5-45", set: "PMCG5", localId: "45", name: "エリカ", cm: 4 } },
    sets: { lc: { official: 110 } },
    asiaEn: { PMCG5: { 45: "Erika's Vileplume Lv.34" } },
    guide: { 1: 12, 2: 300, 3: 0.5, 4: 25 },
    ct: [{ prefix: "op:", label: "one piece", data: { sets: [], cards: [{ id: 7, n: "Luffy", num: "OP01-001", s: 1, en: [40, 3] }, { id: 8, n: "Zoro", num: "OP01-002", s: 1, en: [1, 3] }] } }],
    sealed: { p: [{ id: 9, n: "Evolving Skies Booster Box", cm: { trend: 300 } }, { id: 10, n: "Pack", cm: { trend: 5 } }, { id: 11, n: "Medaglia", t: "object", cm: { trend: 300 } }] },
  });
  // Tutti i prodotti, anche quelli da pochi centesimi (si aggiornano di rado); non gli oggetti da collezione.
  assert.deepEqual(u.map((p) => p.id), ["lc-11", "lc-99", "ja:PMCG5-45", "op:7", "op:8", "sl:9", "sl:10"]);
  assert.equal(u[0].value, 300); // il valore più alto tra i prodotti delle varianti
  assert.equal(u[0].cm, 12); // quello del prodotto della carta base
  assert.equal(query(u[0]), "Gengar 11/110");
  assert.equal(query(u[2]), "Erika's Vileplume Lv.34 45 japanese");
  assert.equal(query(u[3]), "Luffy OP01-001 one piece");
  // Giochi CardTrader: senza carte italiane nel catalogo, chi non dice la lingua vende l'inglese.
  assert.equal(u[3].ct, 1);
  assert.equal(u[3].plain, "en");
  assert.equal(u[0].plain, undefined);
});

test("notte: ricerche entro la quota, si ferma alla quota eBay finita", async () => {
  let calls = 0;
  const ebay = { async search(q) { calls++; if (calls === 3) throw new Error("eBay search: HTTP 429"); return [{ title: `${q} Holo`, price: 10, currency: "EUR" }]; } };
  const universe = [1, 2, 3, 4].map((i) => ({ id: `c${i}`, kind: "card", name: "Gengar", number: String(i), total: 110, value: 10 * i }));
  const state = {};
  const log = await run({ ebay, universe, state, owned: new Set(), today: 200, budget: 10, pauseMs: 0 });
  assert.deepEqual(Object.keys(state).sort(), ["c3", "c4"]); // i due più cari, poi la quota è finita
  assert.deepEqual(state.c4, { d: 200, c: CRITERIO, b: { "xx|n": [10, 1] } }); // il criterio dice all'app come leggere i secchi
  assert.ok(log.some((l) => /quota eBay finita dopo 2/.test(l)));
});

test("carte: inserzioni con più carte fuori, le parole del nome del prodotto restano", async () => {
  const { isBundle } = await import("../src/ebay.js");
  assert.equal(isBundle("Charizard 4/102 + Blastoise 2/102 Base Set"), true);
  assert.equal(isBundle("Charizard 4/102 Blastoise 2/102 Venusaur 15/102"), true);
  assert.equal(isBundle("Charizard 4/102 Base Set Holo x2"), true);
  assert.equal(isBundle("Charizard 4/102 Base Set Holo"), false);
  assert.equal(isBundle("Booster Bundle Scarlatto e Violetto 151", "151 Booster Bundle"), false);
  assert.equal(isBundle("Build & Battle Kit Destined Rivals", "Destined Rivals Build & Battle Kit"), false);
});

test("carte solo TCGplayer in collezione: nell'universo, e le giganti solo con le inserzioni delle giganti", async () => {
  const { tpCard, buildUniverse, bucketPrices, query } = await import("../src/ebay-prezzi.js");
  // Righe vere del catalogo TCGplayer (8 novembre 2026).
  assert.deepEqual(tpCard("Ho-oh - 11/12 (Box Topper)", "011/012", "Jumbo Cards"), { name: "Ho-oh", number: "11", total: 12, extra: "box topper", jumbo: true });
  assert.deepEqual(tpCard("Pikachu - 012 (10th Anniversary)", "012", "Miscellaneous Cards & Products"), { name: "Pikachu", number: "12", total: null, extra: "10th anniversary" });
  assert.equal(tpCard("Sabrina's Gaze", "", "Challenge from the Darkness"), null);
  const tcgplayer = { g: { 1528: ["Jumbo Cards", 3] }, p: { 210853: ["Ho-oh - 11/12 (Box Topper)", 1528, "011/012", null] } };
  const u = buildUniverse({ tcgplayer, owned: ["tp-210853", "base1-4", "tp-999"] });
  assert.equal(u.length, 1);
  assert.equal(u[0].id, "tp-210853");
  assert.equal(u[0].value, 20);
  assert.equal(query(u[0]), "Ho-oh 11/12 box topper");
  const items = [
    { title: "Pokemon Ho-Oh 11/12 Jumbo Box Topper HGSS Holo", price: 700, currency: "EUR" },
    { title: "Ho-oh 11/12 box topper oversized card", price: 800, currency: "EUR" },
    { title: "Ho-Oh 11/12 holo carta normale", price: 5, currency: "EUR" },
  ];
  // La carta normale con lo stesso numero non conta per la gigante; per una carta normale le giganti non contano.
  assert.deepEqual(Object.keys(bucketPrices(items, u[0])), ["xx|n"]);
  assert.equal(bucketPrices(items, u[0])["xx|n"][1], 2);
  assert.equal(bucketPrices(items, { ...u[0], jumbo: undefined })["xx|n"][1], 1);
});

test("voto con la virgola delle inserzioni italiane", () => {
  assert.equal(bucketOf("Pokemon HO-OH Skyridge Box Topper Jumbo 11/12 Crystal Italiano Ita BGS 9,5", { jumbo: true }), "it|g:BGS 9.5");
  assert.equal(bucketOf("Charizard 4/102 PSA 9 ENG"), "en|g:PSA 9");
});

test("sigillati: solo il prodotto intero (Japan Post Stamp Box, inserzioni vere di eBay.it dell'8 novembre 2026)", () => {
  const [p] = buildUniverse({ sealed: { p: [{ id: 580605, n: "Japan Post Stamp Box", t: "box", l: "ja", cm: { trend: 2402.14 } }] } });
  assert.equal(p.lang, "ja");
  const eur = (title, price) => ({ title, price, currency: "EUR" });
  const items = [
    // Pezzi del box, carte singole, gradate, custodie, scatole vuote: fuori.
    eur("Pokemon TCG Japan Post Stamp Box IMBALLO ORIGINALE VUOTO solo scatola", 15),
    eur("Pokemon Japan Post Stamp Box Japanese Promo - No Cards No Stamps", 77.5),
    eur("JAPAN POST Pokemon Stamp Box Foglio Solo 2021 Pikachu Cramorant Inutilizzato", 137.46),
    eur("Pokemon Japan Post Stamp Box Promo Japanese - No Stamps", 2658.7),
    eur("Pikachu 227/S-P & Cramorant 226/S-P Japan Post Stamp Box Promo Sigillato", 2549.09),
    eur("PSA 10 Pikachu 227/S-P Cramorant 226/S-P Japan Post Stamp Box Promo Set JP", 4253.33),
    eur("Acrylic Case FOR Japanese Pokemon Stamp Box Japan Post 6-Magnet Lid", 26.95),
    eur("Pikachu / Charizard / Eevee - Japan Post Stamp Box (Pokemon) Post Card Set", 9.68),
    // Il box completo: anche "Set Completo" (la confezione con tutto, non una serie di prodotti) e "mai aperto".
    eur("Pokemon Stamp Box Card Game Japan Post Limited Beauty Back Moon gun mai aperto", 2640.22),
    eur("Set Completo Pokemon Stamp Box Japan Post Limited Beauty Back Moon gun Raro", 2674.32),
    eur("Pokemon Japan Post Stamp Box Promo Japanese set Complete", 3575.68),
    eur("Pokémon Japan Post Stamp Box Sealed", 4286.7),
    eur("Pokemon Stamp Box - Japan Post Beauty Back Moon Mikaeri Bijin - Sealed Complete", 4585.7),
  ];
  assert.deepEqual(bucketPrices(items, p), { "ja|n": [3575.68, 5] });
  // Sotto il 40% della tendenza Cardmarket: un pezzo o un'altra cosa.
  assert.equal(sealedBucket("Pokemon Japan Post Stamp Box", 900, p), null);
  // La lingua scritta nel titolo vince su quella del prodotto.
  assert.equal(sealedBucket("Pokemon Japan Post Stamp Box Korean", 2600, p), "ko|n");
  // Le parole del nome del prodotto non escludono ("Empty", "Bundle"), e Celebrations/25th non sono ristampe per un sigillato.
  const [c] = buildUniverse({ sealed: { p: [{ id: 570907, n: "Celebrations Ultra-Premium Collection", cm: { trend: 928 } }] } });
  assert.equal(sealedBucket("Pokemon Celebrations Ultra-Premium Collection sealed", 900, c), "xx|n");
  assert.equal(sealedBucket("Pokemon Celebrations Ultra-Premium Collection sealed ENG", 900, c), "en|n");
  const [b] = buildUniverse({ sealed: { p: [{ id: 719695, n: "151 Booster Bundle", cm: { trend: 136 } }] } });
  assert.deepEqual(bucketPrices([eur("Pokemon 151 Booster Bundle sigillato ITA", 130)], b), { "it|n": [130, 1] });
});

test("sigillati degli altri giochi: col nome del gioco nella ricerca", () => {
  const u = buildUniverse({
    sealedGames: [
      { label: "lorcana", data: { p: [{ id: 761836, n: "Ursula's Return Illumineer's Trove", cm: { trend: 39.01 } }] } },
      { label: "one piece", data: { p: [{ id: 700001, n: "Romance Dawn Booster Box", l: "ja", cm: { trend: 300 } }] } },
    ],
  });
  assert.deepEqual(u.map((p) => p.id), ["sl:761836", "sl:700001"]);
  assert.equal(query(u[0]), "lorcana Ursula's Return Illumineer's Trove");
  assert.equal(u[1].lang, "ja");
  assert.deepEqual(bucketPrices([{ title: "Disney Lorcana Ursula's Return Illumineer's Trove Sealed", price: 54.25, currency: "EUR" }], u[0]), { "xx|n": [54.25, 1] });
  // I sigillati di un gioco senza carte in italiano: senza lingua nel titolo sono inglesi.
  const [box] = buildUniverse({
    ct: [{ prefix: "op:", label: "one piece", data: { sets: [], cards: [{ id: 7, n: "Luffy", num: "OP01-001", s: 1, en: [40, 3], jp: [20, 3] }] } }],
    sealedGames: [{ label: "one piece", data: { p: [{ id: 700002, n: "Romance Dawn Booster Box", cm: { trend: 300 } }] } }],
  }).filter((p) => p.kind === "sealed");
  assert.equal(box.plain, "en");
  assert.deepEqual(bucketPrices([{ title: "One Piece Romance Dawn Booster Box OP-01 sealed", price: 320, currency: "EUR" }], box), { "en|n": [320, 1] });
});

test("Dragon Ball: chi non dice la lingua vende l'inglese anche coi set italiani nel catalogo (lingue del catalogo)", () => {
  // 17 dicembre 2026: l'italiano di Dragon Ball esiste in 20 set su 172 (BT5-BT9...). Con le offerte italiane nel catalogo la
  // regola per gioco avrebbe mandato tutto a "xx": le inserzioni senza lingua restano inglesi per ogni carta che esiste in
  // inglese (i prezzi eBay delle copie inglesi non cambiano), una carta solo giapponese non prende l'inglese. Sigillati "en".
  const sets = [{ id: 1, l: ["en", "fr", "it"] }, { id: 2, l: ["en", "fr"] }, { id: 3, l: ["en", "jp"] }, { id: 4, l: ["jp"] }, { id: 5, l: ["en", "fr"] }];
  const cards = [
    { id: 11, n: "Goku", num: "BT7-001", s: 1, en: [5, 3], it: [4, 3] },
    { id: 12, n: "Vegeta", num: "BT14-001", s: 2, en: [5, 3] },
    { id: 13, n: "Gohan", num: "FB01-001", s: 3, en: [5, 3] },
    { id: 14, n: "Piccolo", num: "FS07-001", s: 4, jp: [5, 3] },
    // Promo con «l» propria: in italiano no.
    { id: 15, n: "Broly", num: "P-002", s: 1, l: ["en", "fr"], en: [5, 3] },
  ];
  const u = buildUniverse({
    ct: [{ prefix: "db:", label: "dragon ball", data: { sets, cards } }],
    sealedGames: [{ label: "dragon ball", data: { p: [{ id: 800001, n: "Assault of the Saiyans Booster Box", cm: { trend: 90 } }] } }],
  });
  const by = Object.fromEntries(u.map((p) => [p.id, p]));
  assert.equal(by["db:11"].plain, "en"); // BT7 esiste anche in italiano: senza lingua resta inglese, come prima
  assert.equal(by["db:12"].plain, "en");
  assert.equal(by["db:13"].plain, "en");
  assert.equal(by["db:14"].plain, undefined); // solo giapponese: niente inglese di ripiego
  assert.equal(by["db:15"].plain, "en");
  assert.equal(by["sl:800001"].plain, "en");
  // One Piece e gli altri giochi: la regola di prima, per gioco.
  const [op] = buildUniverse({ ct: [{ prefix: "op:", label: "one piece", data: { sets: [{ id: 1, l: ["en", "jp"] }], cards: [{ id: 7, n: "Luffy", num: "OP01-001", s: 1, en: [40, 3] }] } }] });
  assert.equal(op.plain, "en");
  const [lc] = buildUniverse({ ct: [{ prefix: "lc:", label: "lorcana", data: { sets: [{ id: 1, l: ["en", "fr", "de"] }, { id: 2, l: ["en", "it"] }], cards: [{ id: 7, n: "Elsa", num: "1", s: 1, en: [40, 3] }, { id: 8, n: "Anna", num: "2", s: 2, it: [40, 3] }] } }] });
  assert.equal(lc.plain, undefined);
});

// Box di buste e buste (1 dicembre 2026, punto 13a delle incongruenze, approvato dall'utente: "Sì, segui i consigli"): righe
// vere dei cataloghi del 30 novembre e titoli veri di eBay.it del 1 dicembre 2026. Prima box e busta avevano lo stesso prezzo
// dalle stesse inserzioni («Aura Seeker Booster Box» e «… Booster» 78,98 €, «MEGA Dream ex Booster» 66,73 € su 140).
test("box e buste: ognuno solo i titoli della sua confezione", async () => {
  const { packKindOf, packKindOk, packSiblings, CRITERIO_PACK } = await import("../src/ebay-prezzi.js");
  // Il tipo dal catalogo (categoria Cardmarket) e da productKind, non dal nome: "Booster" sta anche nei box.
  assert.equal(packKindOf("display", "Aura Seeker Booster Box"), "box");
  assert.equal(packKindOf("display", "Team Up Booster Box (18 Boosters)"), "box");
  assert.equal(packKindOf("display", "MEGA Dream ex Booster Box Case"), "case");
  assert.equal(packKindOf("display", "Evolving Skies Booster Bundle"), null);
  // Un display di bundle o di mini tin non è un box di buste.
  assert.equal(packKindOf("display", "Prismatic Evolutions Booster Bundle Display"), null);
  assert.equal(packKindOf("display", "Mini Tin Display"), null);
  // Un titolo che dice Pokémon solo in giapponese o con la sigla del gioco vale.
  assert.equal(packKindOk("ポケモンカード アウラシーカー BOX 未開封", 60, { pk: "box", name: "Aura Seeker Booster Box" }), true);
  assert.equal(packKindOk("PTCG Aura Seeker Booster Box M7 sealed", 60, { pk: "box", name: "Aura Seeker Booster Box" }), true);
  assert.equal(packKindOk("Aura Seeker Booster Box M7 sealed", 60, { pk: "box", name: "Aura Seeker Booster Box" }), false);
  assert.equal(packKindOf("booster", "Aura Seeker Booster"), "pack");
  assert.equal(packKindOf("booster", "Box Promotion Booster"), "pack");
  assert.equal(packKindOf("etb", "Evolving Skies Elite Trainer Box"), null);
  assert.equal(packKindOf(undefined, "Romance Dawn Booster Box"), null);
  const catalog = [
    { id: 918805, n: "Aura Seeker Booster Box", t: "display", l: "ja", cm: { trend: 80.86, low: 63.9 } },
    { id: 918806, n: "Aura Seeker Booster", t: "booster", l: "ja", cm: {} },
    { id: 858380, n: "MEGA Dream ex Booster Box", t: "display", l: "ja", cm: { trend: 74.52, low: 59.89 } },
    // Tendenza sbagliata della busta (minimo in vendita 4,99 €): non fa da riferimento al box.
    { id: 858381, n: "MEGA Dream ex Booster", t: "booster", l: "ja", cm: { trend: 54.1, low: 4.99 } },
    { id: 557543, n: "Expansion Pack Booster Box", t: "display", l: "ja", cm: { low: 30000 } },
    { id: 557545, n: "Expansion Pack Booster", t: "booster", l: "ja", cm: { trend: 914.76, low: 1700 } },
    { id: 918517, n: "CBB7C: Gem Pack Vol. 7 Booster Box", t: "display", l: "zh-cn", cm: { trend: 31.98, low: 33.29 } },
    { id: 918512, n: "CBB7C: Gem Pack Vol. 7 Booster", t: "booster", l: "zh-cn", cm: { low: 1.75 } },
  ];
  const sibs = packSiblings(catalog);
  assert.equal(sibs.get(918806), 80.86); // la busta: metà del box al massimo
  assert.equal(sibs.get(557543), 914.76); // il box: almeno 4 buste
  assert.equal(sibs.get(858380), undefined);
  const u = buildUniverse({ sealed: { p: catalog } });
  const p = Object.fromEntries(u.map((x) => [x.id.slice(3), x]));
  assert.equal(p[918806].pk, "pack");
  assert.equal(p[918806].sib, 80.86);
  assert.equal(p[858380].pk, "box");
  // Box e buste Pokémon col nome del gioco nella ricerca.
  assert.equal(query(p[557543]), "pokemon Expansion Pack Booster Box");
  const eur = (title, price) => ({ title, price, currency: "EUR" });
  const keeps = (prod, title, price) => sealedBucket(title, price, prod) != null;

  // La busta: fuori i box ("Booster Box", "Display", "scatola", anche come la traduce eBay.it), le confezioni di più buste e le
  // inserzioni sopra metà del box.
  const pack = p[918806];
  assert.ok(keeps(pack, "Pokémon Card Game Aura Seeker Booster Pack - Sealed – M7", 4.5));
  assert.ok(!keeps(pack, "Pokemon Card Game TCG Aura Seeker Booster  Box M7 ( It has shrink )", 57.74));
  assert.ok(!keeps(pack, "Display 30 booster Pokémon Aura Seeker (m7)  - Preordine", 87.54));
  assert.ok(!keeps(pack, "Pokemon MEGA Aura Seeker Booster giapponese M7 con scatola termoretraibile##", 82.96));
  assert.ok(!keeps(pack, "Confezione 10 Pokemon Giapponese MEGA Aura Seeker Booster Pack M7 Giapponese 2026 Sigillato", 25.23));
  assert.ok(!keeps(pack, "Prevendita Pokemon MEGA Aura Seeker Booster giapponese M7 con scatola termoretraibile## X10", 634.07));
  const dream = p[858381];
  assert.ok(!keeps(dream, "Pokemon giapponese MEGA Dream ex M2a scatola di potenziamento sigillata", 78.47));
  assert.ok(!keeps(dream, "Pokemon TCG MEGA Dream ex M2a giapponese 10 buste di potenziamento sigillate", 83.93));
  assert.ok(!keeps(dream, "x50 Booster Pokémon Mega Dream EX M2A Giapponese 500 Carte — Osakard", 329.95));
  assert.ok(!keeps(dream, "Pokemon JAPANESE MEGA DREAM EX [M2A] BOOSTER BOX", 73.5));
  const gem = p[918512];
  assert.ok(keeps(gem, "Pokémon TCG: Gem Pack Vol. 7 Booster Pack (CBB7C, Chinese)", 6.08));
  assert.ok(!keeps(gem, "Pokemon TCG Exclusive Chinese Gem Pack Vol.7 CBB7C Booster Scatola Sigillata", 45.24));
  // Una busta presa da un box resta una busta.
  assert.ok(keeps(pack, "Pokemon Aura Seeker Booster Pack M7 fresh from booster box", 5));

  // Il box: solo i titoli che dicono box/display/scatola o un numero di buste da box; niente buste sole, più box o casse.
  const box = p[918805];
  assert.ok(keeps(box, "Pokemon Card Booster pack Aura Seeker Box M7 Japanese w/shrink wrap", 75.98));
  assert.ok(keeps(box, "Pokemon Card Game Aura Seeker Booster Box M7 Japanese", 80));
  assert.ok(!keeps(box, "[Sigillato] 3 scatole MEGA Aura Seeker Booster Box M7 Pokemon giapponese Hado...", 194.09));
  assert.ok(!keeps(box, "Pokemon x12 Box Aura Seeker M7 Booster Box SEALED CASE Jap Japanese", 950));
  assert.ok(!keeps(box, "Pokemon Aura Seeker M7 10x Booster Box pacchetto all'ingrosso JP SIGILLATO US venditore PSL", 795.94));
  assert.ok(!keeps(box, "Pokemon TCG Aura Seeker 1 busta singola dal box M7", 5));
  // "Poke-mon" e "Pokèmo": i venditori storpiano il nome.
  assert.ok(keeps(box, "Poke-mon Card MEGA Aura Seeker Booster Box M7 giapponese con Shrink Hadou Seeker", 112.11));
  const gemBox = p[918517];
  assert.ok(keeps(gemBox, "Pokémon TCG Chinese Gem Pack Vol.7 CBB7C Booster Box sigillato in fabbrica", 30.93));
  assert.ok(keeps(gemBox, "POKEMON GEM PACK VOL.7 BOX CBB7C 18 BUSTINE 72 CARTE HOLO CINESE SIGILLATO", 42.3));
  assert.ok(keeps(gemBox, "Pokemon Gem Pack Vol 7 Booster Box CBB7C Cinese", 40)); // il "7" del nome non sono 7 box
  assert.ok(!keeps(gemBox, "Pokémon Chinese Gem Pack sigillato in fabbrica Vol.7 CBB7C Booster Box 8 scatole IN MAGAZZINO", 255.15));
  assert.ok(!keeps(gemBox, "2026 Pokémon Chinese Cbb7c Gem Pack Vol.7 Booster Box Sealed One Case(20 boxes)", 695.06));
  // Nome generico: le scatole degli altri giochi fuori (senza "Pokémon"), quelle di altri set sotto le 4 buste fuori.
  const exp = p[557543];
  assert.ok(!keeps(exp, "Cranium Booster Box 1 Expansion Pack 800 Carte - Nuovo Sigillato Box", 13.45));
  assert.ok(!keeps(exp, "Pokemon Card Sole Luna Expansion Pack Detective Pikachu Movie Special Booster Box", 969.49));
  assert.deepEqual(bucketPrices([
    eur("Cranium Booster Box 1 Expansion Pack 800 Carte - Nuovo Sigillato Box", 13.45),
    eur("Pokemon Plakoro Exploration Box Booster Pack - Random Blind Box Expansion Pack", 14.61),
    eur("Pokemon Card Mega Expansion Pack Storm Emeralda Booster box M6 sigillato", 59.48),
  ], exp), {});

  // Gli altri giochi: il nome del gioco è già nella ricerca. Yu-Gi-Oh! «The Rarity Collection».
  const [ygBox, ygPack] = buildUniverse({ sealedGames: [{ label: "yu-gi-oh", data: { p: [
    { id: 607478, n: "The Rarity Collection Booster Box", t: "display", l: "en", cm: { trend: 65 } },
    { id: 607479, n: "The Rarity Collection Booster", t: "booster", l: "en", cm: { low: 35 } },
  ] } }] });
  assert.ok(keeps(ygPack, "Konami Yu-Gi-Oh OCG The Rarity Collection Premium Gold Edition Booster Pack", 14.57));
  assert.ok(!keeps(ygPack, "Yu-Gi-Oh! The Rarity Collection TRC1 Booster Display Box (coreano) - NUOVO", 88.99));
  assert.ok(!keeps(ygPack, "NEW - 16 x Yu-Gi-Oh The Rarity Collection Booster Packs Inglese", 55));
  assert.ok(!keeps(ygPack, "YGO - Yugioh Booster Pack - The Rarity Collection - Blister Pack", 7.81));
  assert.ok(keeps(ygBox, "Yugioh Cards \"The Rarity Collection\" Booster Box TRC1-KR / Korean Ver", 109.39));
  // Un numero davanti a "Booster Box" che il nome non ha: un altro volume o più box ("Rarity Collection 2 Booster Box").
  assert.ok(!keeps(ygBox, "Yugioh 25th Anniversary Rarity Collection 2 Booster Box SEALED", 82.45));

  // Le voci di prima dei box e delle buste si rifanno (criterio CRITERIO_PACK); gli altri sigillati restano al loro turno.
  const old = { d: 199, c: CRITERIO, b: {} };
  const bundle = buildUniverse({ sealed: { p: [{ id: 1, n: "151 Booster Bundle", t: "display", cm: { trend: 136 } }] } })[0];
  assert.deepEqual(plan([box, bundle], { [box.id]: old, [bundle.id]: old }, new Set(), 200, 10).map((x) => x.id), [box.id]);
  assert.deepEqual(plan([box], { [box.id]: { d: 199, c: CRITERIO_PACK, b: {} } }, new Set(), 200, 10), []);
});

// Righe vere dei cataloghi del 9 novembre 2026 e titoli veri di eBay.it del 10.
const SHANKS = [
  { id: 244666, n: "Shanks", num: "OP01-120", v: "Secret Rare", r: "Secret Rare", s: 3332, en: [7.13, 23], jp: [1.2, 27] },
  { id: 244667, n: "Shanks", num: "OP01-120a", v: "Alternate Art", r: "Alternate Art", s: 3332, en: [80.62, 15], jp: [35.51, 13] },
  { id: 244668, n: "Shanks", num: "OP01-120m", v: "Manga Panel Alternate Art | Secret Rare", r: "Alternate Art", s: 3332, en: [3599.63, 5], jp: [1142.26, 4] },
  { id: 306600, n: "Shanks", num: "OP01-120m", v: "Manga Panel Alternate Art | Reprint", r: "Alternate Art", s: 3847, en: [1700.64, 3] },
  { id: 310650, n: "Shanks", num: "OP01-120", v: "Reprint | missing pen symbol next to the artist name", r: "Secret Rare", s: 3847, en: [2.6, 37], jp: [1.89, 28] },
  { id: 282240, n: "Shanks", num: "OP01-120", v: "Limited Serial Numbered", r: "Promo", s: 3945, en: [15899.64, 2] },
  { id: 375960, n: "Enel", num: "OP15-060", v: null, r: "Super Rare", s: 4400, en: [0.19, 137], jp: [0.29, 25] },
  { id: 375961, n: "Enel", num: "OP15-060a", v: "Alternate Art", r: "Alternate Art", s: 4400, en: [5.19, 33], jp: [6.05, 10] },
  { id: 375649, n: "Enel", num: "OP15-060", v: "Treasure Cup 2026", r: "Promo", s: 4401, en: [2400.62, 3] },
  { id: 999001, n: "Koby", num: "OP15-061", v: null, r: "Common", s: 4400, en: [0.11, 90] },
];
const OP_SETS = [
  { id: 3332, name: "OP-01: Romance Dawn" }, { id: 3847, name: "PRB-01: The Best - Premium Booster" }, { id: 3945, name: "Championships Promo" },
  { id: 4400, name: "OP-15: Adventure on Kami's Island" }, { id: 4401, name: "Treasure Cup" },
];
const opUniverse = () => buildUniverse({ ct: [{ prefix: "op:", label: "one piece", data: { sets: OP_SETS, cards: SHANKS } }] });
const eur = (title, price) => ({ title, price, currency: "EUR" });

test("stampe: il numero come lo scrive chi vende, senza le lettere di CardTrader", () => {
  assert.equal(baseNumber("OP01-120a"), "OP01-120");
  assert.equal(baseNumber("OP01-120m"), "OP01-120");
  assert.equal(baseNumber("RP01-096sec"), "RP01-096");
  assert.equal(baseNumber("E-128g"), "E-128");
  assert.equal(baseNumber("P-037-foil"), "P-037");
  assert.equal(baseNumber("BT17-135l2"), "BT17-135");
  assert.equal(baseNumber("OP05-119"), "OP05-119");
  assert.equal(baseNumber("206"), "206");
  const u = opUniverse();
  const manga = u.find((p) => p.id === "op:244668");
  assert.equal(manga.number, "OP01-120");
  assert.equal(query(manga), "Shanks OP01-120 one piece"); // con "OP01-120m" eBay non trovava nulla
});

test("stampe: la speciale solo coi titoli che la dicono, la base senza (Shanks OP01-120, Enel OP15-060)", () => {
  const u = opUniverse();
  const p = (id) => u.find((x) => x.id === `op:${id}`);
  const items = [
    eur("Shanks OP01-120 SEC ONE PIECE gioco di carte PRB-01", 2.99),
    eur("One Piece TCG: Shanks SEC OP01-120 Romance Dawn | Near Mint", 4.82),
    eur("one piece Shanks OP01-120", 5.24),
    eur("Shanks OP01-120 Secret Rare ROMANCE DAWN One Piece Japanese Near Mint", 3.27),
    eur("Shanks OP01-120 Alt Art Parallel Romance Dawn One Piece ENG", 85),
    eur("Carta One Piece Shanks OP01-120 SEC Parallela Arte Alternativa", 79),
    eur("Manga Shanks OP01-120  Alt ART - One Piece Card Tcg ENG OP01 Near Mint", 3500),
    eur("OP Shanks (OP01-120) (V.3) Romance Dawn (OP01) 120 Eng NM", 3913.08),
    eur("PSA 10 Shanks OP01-120 SEC Serialized Top Prize Asia Japanese One Piece Card", 5157.95),
    eur("Shanks OP01-120 Serializzato Flagship Battle One Piece Card", 9000),
  ];
  // La Serial Numbered (15.899 € su CardTrader) prima aveva "en|n" 7,99 € su 37 inserzioni: quelle della carta base. Ora solo
  // i titoli che dicono "serial"; quello col premio Flagship è un'altra stampa, che il catalogo non ha.
  assert.deepEqual(bucketPrices(items, p(282240)), { "ja|g:PSA 10": [5157.95, 1] });
  // La carta originale ha una ristampa (PRB-01) che i titoli non distinguono: i titoli senza contrassegni vanno alla ristampa
  // (le più economiche sono le sue) e l'originale resta senza prezzo eBay.
  assert.deepEqual(bucketPrices(items, p(244666)), {});
  assert.deepEqual(bucketPrices(items, p(310650)), { "en|n": [4.82, 3], "ja|n": [3.27, 1] });
  // Alternate Art: "Alt Art", "Parallel" e le traduzioni di eBay; non il Manga né la "V.3" (non si sa quale stampa è).
  assert.deepEqual(bucketPrices(items, p(244667)), { "en|n": [82, 2] });
  // Manga: l'originale e la ristampa non si distinguono, i titoli vanno alla ristampa.
  assert.deepEqual(bucketPrices(items, p(244668)), {});
  assert.deepEqual(bucketPrices(items, p(306600)), { "en|n": [3500, 1] });

  const enel = [
    eur("Enel OP15-060 Super Rare Adventure on Kami's Island One Piece Foil Near Mint", 1.55),
    eur("Enel - OP15-060  - SR One Piece English - NM", 1.9),
    eur("Enel OP15-060 SR JAP NM - One Piece Card", 5.45),
    eur("One Piece Gioco di Carte Enel OP15-060 SR Parallelo Alt Art Avventura sull'Isola di Dio", 256.21),
    eur("Enel SR* OP15-060 One Piece Japanese", 12),
    eur("2026 One Piece Promo Treasure Cup May Top 8 Enel English Promo OP15-060", 3714.55),
    eur("One Piece Enel OP15-060 Premio Evento Usato", 448.98),
  ];
  // La base: né parallele (anche "SR*"), né premi ("Premio Evento": una promo che il catalogo non ha).
  assert.deepEqual(bucketPrices(enel, p(375960)), { "en|n": [1.73, 2], "ja|n": [5.45, 1] });
  assert.deepEqual(bucketPrices(enel, p(375961)), { "en|n": [256.21, 1], "ja|n": [12, 1] });
  assert.deepEqual(bucketPrices(enel, p(375649)), { "en|n": [3714.55, 1] });
  // Una carta con una stampa sola non ha regole: valgono tutti i titoli.
  assert.equal(p(999001).pr, undefined);
  assert.ok(printOk("Koby OP15-061 Alt Art", p(999001)));
});

test("stampe: una versione che non si sa leggere non prende titoli, i numeri distinguono gli eventi", () => {
  const rules = printRules([
    { id: 1, n: "Tashigi", num: "OP14-029", v: null, r: "Rare", s: 1 },
    { id: 2, n: "Tashigi", num: "OP14-029", v: "Dash Pack", r: "Promo", s: 1 },
    { id: 3, n: "Tashigi", num: "OP14-029", v: "Special Rare", r: "Special Rare", s: 2 },
    { id: 4, n: "Tashigi", num: "OP14-029", v: "Championship 2023", r: "Promo", s: 3 },
    { id: 5, n: "Tashigi", num: "OP14-029", v: "Championship 25-26", r: "Promo", s: 3 },
    { id: 6, n: "Tashigi", num: "OP14-029", v: "Pre-Release Stamp", r: "Rare", s: 4 },
    { id: 7, n: "Tashigi", num: "OP14-029", v: "Super Pre-Release Stamp", r: "Rare", s: 4 },
  ], [{ id: 1, name: "OP-14: The Azure Sea's Seven" }]);
  const card = (id) => ({ name: "Tashigi", number: "OP14-029", pr: rules.get(id) });
  assert.deepEqual(rules.get(2), { u: 1 }); // "Dash Pack": nessuna parola che i titoli dicano di sicuro
  assert.ok(!printOk("Tashigi OP14-029 Dash Pack Promo", card(2)));
  assert.ok(printOk("Tashigi OP14-029 R The Azure Sea's Seven NM", card(1)));
  assert.ok(!printOk("Tashigi OP14-029 SP The Azure Sea's Seven", card(1)));
  assert.ok(printOk("Tashigi OP14-029 SP One Piece", card(3)));
  assert.ok(printOk("Tashigi OP14-029 Championship 2023 Promo", card(4)));
  assert.ok(!printOk("Tashigi OP14-029 Championship 2023 Promo", card(5)));
  assert.ok(printOk("Tashigi OP14-029 Campionato 25-26 Promo", card(5)));
  assert.ok(printOk("Tashigi OP14-029 Pre-Release", card(6)));
  assert.ok(!printOk("Tashigi OP14-029 Super Pre-Release", card(6)));
  assert.ok(printOk("Tashigi OP14-029 Super Pre-Release", card(7)));
  // Le parole del nome della carta non sono contrassegni: "Judge" è un personaggio.
  const judge = printRules([
    { id: 1, n: "Vinsmoke Judge", num: "OP06-062", v: null, r: "Leader", s: 1 },
    { id: 2, n: "Vinsmoke Judge", num: "OP06-062a", v: "Alternate Art", r: "Alternate Art", s: 1 },
  ]);
  assert.ok(printOk("Vinsmoke Judge OP06-062 Leader", { name: "Vinsmoke Judge", number: "OP06-062", pr: judge.get(1) }));
});

test("stampe Yu-Gi-Oh!: la rarità scritta nel titolo, e tra l'originale e la ristampa i titoli vanno alla ristampa", () => {
  const cards = [
    { id: 265704, n: "Ash Blossom & Joyous Spring", num: "RA01-008qsec", v: "Quarter Century Secret Rare", r: "Quarter Century Secret Rare", s: 3482, en: [62.52, 1], it: [236.05, 1] },
    { id: 265710, n: "Ash Blossom & Joyous Spring", num: "RA01-008sec", v: "Secret Rare", r: "Secret Rare", s: 3482, en: [5.08, 11], it: [6.14, 1] },
    { id: 265720, n: "Ash Blossom & Joyous Spring", num: "RA01-008u", v: "Ultra Rare", r: "Ultra Rare", s: 3482, en: [4.21, 5], it: [9.88, 2] },
    { id: 265721, n: "Ash Blossom & Joyous Spring", num: "RA01-008", v: "Super Rare", r: "Super Rare", s: 3482, en: [4.27, 2], it: [2.1, 3] },
    { id: 265879, n: "Ash Blossom & Joyous Spring", num: "RA01-008ul", v: "Prismatic Ultimate Rare", r: "Ultimate Rare", s: 3482, en: [13.9, 4], it: [7.14, 1] },
    { id: 74242, n: "Sangan", num: "RP01-036", v: "©1996", r: "Super Rare", s: 1167, en: [106.65, 4], it: [14.41, 26] },
    { id: 298497, n: "Sangan", num: "RP01-036", v: "©2020", r: "Super Rare", s: 3872, en: [10.45, 2] },
  ];
  const sets = [{ id: 3482, name: "25th Anniversary Rarity Collection" }, { id: 1167, name: "Retro Pack" }, { id: 3872, name: "Retro Pack (2024 Reprint)" }];
  const u = buildUniverse({ ct: [{ prefix: "yg:", label: "yu-gi-oh", rarity: true, data: { sets, cards } }] });
  const p = (id) => u.find((x) => x.id === `yg:${id}`);
  // Il catalogo ha carte in italiano: chi non dice la lingua resta in "xx". Una ricerca sola per le cinque rarità.
  assert.equal(p(265704).plain, undefined);
  assert.equal(p(265704).number, "RA01-008");
  assert.equal(new Set([265704, 265710, 265720, 265721, 265879].map((id) => searchKey(p(id)))).size, 1);
  const items = [
    eur("Ash Blossom & Joyous Spring RA01-008 Quarter Century Secret Rare 25th Anniversary Rarity Collection ENG", 70),
    eur("Ash Blossom & Joyous Spring RA01-008 QCSR 1st Edition", 75),
    eur("Ash Blossom & Joyous Spring RA01-008 Rara Segreta ITA", 6),
    eur("Ash Blossom & Joyous Spring RA01-008 Ultra Rare 25th Anniversary Rarity Collection", 5),
    eur("Ash Blossom & Joyous Spring RA01-008 Prismatic Ultimate Rare", 14),
    eur("Ash Blossom & Joyous Spring RA01-008 25th Anniversary Rarity Collection", 3),
  ];
  assert.deepEqual(bucketPrices(items, p(265704)), { "en|n": [70, 1], "xx|1": [75, 1] });
  assert.deepEqual(bucketPrices(items, p(265710)), { "it|n": [6, 1] });
  assert.deepEqual(bucketPrices(items, p(265720)), { "xx|n": [5, 1] });
  assert.deepEqual(bucketPrices(items, p(265879)), { "xx|n": [14, 1] });
  // Senza la rarità nel titolo non si sa quale delle cinque è: di nessuna.
  assert.deepEqual(bucketPrices(items, p(265721)), {});
  // Sangan del 2008 (106 €) e la ristampa del 2024 (10 €): il titolo non dice quale, va alla ristampa.
  const sangan = [eur("Yu-Gi-Oh Sangan RP01-036 Super Rara NM - ITA", 37.1)];
  assert.deepEqual(bucketPrices(sangan, p(74242)), {});
  assert.deepEqual(bucketPrices(sangan, p(298497)), { "it|n": [37.1, 1] });
});

test("Lorcana: ricerca senza il totale del set (col totale del catalogo, 41/217, eBay non trovava nulla)", () => {
  const u = buildUniverse({ ct: [{ prefix: "lc:", label: "lorcana", data: { sets: [{ id: 3469, name: "The First Chapter", n: 217 }], cards: [{ id: 1, n: "Elsa - Snow Queen", num: "41", s: 3469, en: [2.5, 30], it: [2, 12] }] } }] });
  assert.equal(query(u[0]), "Elsa 41 lorcana");
  assert.ok(matches("Elsa - Snow Queen 41/204 Uncommon The First Chapter Lorcana Near Mint", u[0]));
  assert.ok(!matches("Elsa - Snow Queen 141/204 Lorcana", u[0]));
  assert.deepEqual(bucketPrices([eur("Elsa - Snow Queen 41/204 Uncommon The First Chapter Lorcana Near Mint", 2.56)], u[0]), { "xx|n": [2.56, 1] });
});

test("notte: una ricerca sola per le stampe dello stesso numero, e le voci vecchie dei giochi CardTrader si rifanno", async () => {
  const u = opUniverse();
  const queries = [];
  const ebay = { async search(q) { queries.push(q); return [eur(`${q.replace(" one piece", "")} Alt Art ENG`, 80), eur(`${q.replace(" one piece", "")} SEC`, 5)]; } };
  // La Serial è la più cara: la sua ricerca aggiorna anche le altre cinque stampe di Shanks, che non ne spendono un'altra.
  const state = { "op:999001": { d: 199, b: { "en|n": [1, 40] } } };
  const log = await run({ ebay, universe: u, state, owned: new Set(), today: 200, budget: 2, pauseMs: 0 });
  assert.deepEqual(queries, ["Shanks OP01-120 one piece", "Enel OP15-060 one piece"]);
  assert.equal(Object.keys(state).length, 10);
  assert.deepEqual(state["op:244667"], { d: 200, c: CRITERIO, b: { "en|n": [80, 1] } });
  assert.deepEqual(state["op:282240"], { d: 200, c: CRITERIO, b: {} });
  assert.ok(log.some((l) => /2 ricerche, 9 prodotti aggiornati/.test(l)));
  // Koby ha una voce di ieri col criterio vecchio: per i giochi CardTrader conta come mai cercata (resta dovuta), per le
  // carte Pokémon no (l'app sa leggerla).
  assert.deepEqual(plan(u, state, new Set(), 200).map((p) => p.id), ["op:999001"]);
  assert.deepEqual(plan([{ id: "base1-4", kind: "card", value: 300 }], { "base1-4": { d: 199, c: CRITERIO, b: {} } }, new Set(), 200), []);
  // Le ricerche al giorno contano una volta le stampe che dividono la ricerca.
  assert.equal(dailyDemand(u, new Set()), Math.round(1 / 2 + 1 / 2 + 1 / 180));
});

test("sigillati senza valore: posti riservati nella fila, dai più cari in vendita (riverifica del 19 novembre 2026)", async () => {
  const { NO_VALUE_SLOTS } = await import("../src/ebay-prezzi.js");
  // Prima: col valore 0 stavano in fondo e con migliaia di dovuti non arrivavano mai.
  const valued = Array.from({ length: 300 }, (_, i) => ({ id: `c${i}`, kind: "card", value: 50 + i }));
  const zero = [
    { id: "sl:586378", kind: "sealed", value: 0, low: 250 }, // Dragonite Collector's Pin 3-Pack Blister
    { id: "sl:565876", kind: "sealed", value: 0 }, // Empty Legends of Kalos Tins: Yveltal EX Tin
    { id: "sl:271913", kind: "sealed", value: 0, low: 50000 }, // EX FireRed & LeafGreen Booster Box
  ];
  const p = plan([...valued, ...zero], {}, new Set(), 200, 10).map((x) => x.id);
  assert.deepEqual(p.slice(0, 3), ["sl:271913", "sl:586378", "sl:565876"]);
  assert.deepEqual(p.slice(3), ["c299", "c298", "c297", "c296", "c295", "c294", "c293"]);
  // I posti sono al massimo NO_VALUE_SLOTS: le altre ricerche restano ai prodotti di valore.
  const many = Array.from({ length: NO_VALUE_SLOTS + 50 }, (_, i) => ({ id: `sl:${i}`, kind: "sealed", value: 0 }));
  const q = plan([...valued, ...many], {}, new Set(), 200, 300);
  assert.equal(q.filter((x) => x.kind === "sealed").length, NO_VALUE_SLOTS);
  // Cercati da poco: aspettano il loro turno (180 giorni) come gli altri.
  const recent = { d: 199, c: CRITERIO };
  assert.deepEqual(plan(zero, { "sl:586378": recent, "sl:565876": recent, "sl:271913": recent }, new Set(), 200, 10), []);
  // Una voce di un sigillato scritta col criterio di prima (carte sciolte e scatole vuote nel prezzo) conta come mai cercata.
  assert.deepEqual(plan([{ id: "sl:271852", kind: "sealed", value: 344.11 }], { "sl:271852": { d: 199 } }, new Set(), 200, 10).map((x) => x.id), ["sl:271852"]);
  // L'universo porta il minimo Cardmarket solo dei sigillati senza tendenza.
  const uni = buildUniverse({ sealed: { p: [
    { id: 586378, n: "Dragonite Collector's Pin 3-Pack Blister", t: "blister", cm: { low: 250 } },
    { id: 271846, n: "EX Holon Phantoms Booster", t: "booster", cm: { trend: 1799.3, low: 849.99 } },
  ] } });
  assert.equal(uni.find((x) => x.id === "sl:586378").low, 250);
  assert.equal(uni.find((x) => x.id === "sl:271846").low, undefined);
});

test("carte giapponesi in collezione nella ricerca eBay, con la chiave che legge l'app", async () => {
  const { buildUniverse, query, jaKey } = await import("../src/ebay-prezzi.js");
  // Copie vere delle collezioni (19 novembre 2026): TCGdex senza nome inglese, set presi da CardTrader, solo TCGplayer.
  const ownedJa = [
    { id: "VS1-091", name: "Karen's Umbreon", number: "091", value: 2236 },
    { id: "ct-sp-212", name: "Drampa", number: "212", value: null },
    { id: "tp-597392", name: "Pikachu - 208/S-P", number: "208", value: 40 },
    { id: "tp-675400", name: "Lightning Energy", number: null },
    { id: "ct-unp-bp247194", name: "Zapdos", number: "bp247194" },
    { id: "VS1-RRM-UX8-6AM", name: "Psychic Energy", number: "RRM-UX8-6AM" },
    { id: "sl:732595", name: "Ancient Roar Booster Box", number: "" },
    { id: "SV4a-343", name: "Nemona", number: "343" },
  ];
  const cardsJa = { "SV4a-343": { id: "SV4a-343", set: "SV4a", localId: "343", cm: 1 } };
  const u = buildUniverse({ cardsJa, asiaEn: { SV4a: { 343: "Nemona" } }, guide: { 1: 12 }, ownedJa });
  assert.deepEqual(u.map((p) => p.id), ["ja:SV4a-343", "ja:VS1-091", "ja:ct-sp-212", "tp-597392"]);
  assert.equal(query(u[1]), "Karen's Umbreon 91 japanese");
  assert.equal(u[1].value, 2236);
  assert.equal(u[2].value, 20);
  assert.equal(query(u[3]), "Pikachu 208 japanese");
  assert.equal(jaKey("tp-1"), "tp-1");
  assert.equal(jaKey("yg:72045"), "yg:72045");
});

test("Yu-Gi-Oh!: numero con la regione nei titoli, lingua dalla regione (punto 10 della riverifica)", async () => {
  const { yugiohNumberIn, matches, bucketPrices, plan, CRITERIO_YG } = await import("../src/ebay-prezzi.js");
  // Titoli veri di eBay.it (19 novembre 2026, ricerca "Dark Magician LOB-005 yu-gi-oh").
  assert.deepEqual(yugiohNumberIn("Dark Magician LOB-EN005 Ultra Rare Unlimited NM Near Mint Yugioh", "LOB-005"), { lang: "en" });
  assert.deepEqual(yugiohNumberIn("Yu-Gi-Oh Mago Nero Dark Magician LDD-I003 1° Edizione LOB italiana", "LDD-003"), { lang: "it" });
  assert.deepEqual(yugiohNumberIn("Blue-Eyes White Dragon SDK-E001 1a Edizione Stampa Europa", "SDK-001"), { lang: "en" });
  assert.deepEqual(yugiohNumberIn("Carta Yu Gi Oh - Blue Eyes White Dragon - SDK 001", "SDK-001"), { lang: null });
  assert.equal(yugiohNumberIn("Dark Magician LOB-EN015", "LOB-005"), null);
  const p = { id: "yg:1", kind: "card", name: "Dark Magician", number: "LOB-005", yg: 1, ct: 1 };
  // Il nome in italiano non conta: il numero col codice del set dice la carta.
  assert.equal(matches("Yu-Gi-Oh! Mago Oscuro LOB-005 Unlimited Ultra Rara Holo", p), true);
  const items = [
    { title: "Dark Magician LOB-EN005 Ultra Rare Unlimited NM", price: 27.16, currency: "EUR" },
    { title: "Mago Oscuro LOB-EN005 Drago Bianco (inglese mondiale) MP illimitato", price: 44.46, currency: "EUR" },
    { title: "Dark Magician LOB-EN005 Legend of Blue Eyes - NM", price: 54.31, currency: "EUR" },
    { title: "Mago Nero LOB-I005 italiano", price: 30, currency: "EUR" },
  ];
  const b = bucketPrices(items, p);
  // Tre inglesi dalla regione EN (la «MP», rovinata, resta fuori come sempre) e una italiana dalla regione I.
  assert.equal(b["en|n"][1], 2);
  assert.equal(b["it|n"][1], 1);
  // Le voci Yu-Gi-Oh! col criterio di prima contano come mai cercate.
  const due = plan([{ ...p, value: 10 }], { "yg:1": { d: 200, c: 2, b: {} } }, new Set(), 201, 10);
  assert.equal(due.length, 1);
  // Sotto i 5 € e non in collezione: al suo turno (cercata ieri, non ancora).
  assert.equal(plan([{ ...p, value: 1 }], { "yg:1": { d: 200, c: 2, b: {} } }, new Set(), 201, 10).length, 0);
  assert.equal(plan([{ ...p, value: 1 }], { "yg:1": { d: 200, c: 2, b: {} } }, new Set(["yg:1"]), 201, 10).length, 1);
  assert.equal(plan([{ ...p, value: 1 }], { "yg:1": { d: 200, c: CRITERIO_YG, b: {} } }, new Set(), 201, 10).length, 0);
});

test("carte giapponesi dei set vecchi: nei titoli il numero del Pokédex (Vaporeon di Jungle PMCG2-023 = #134)", async () => {
  const { buildUniverse, query, matches, bucketPrices } = await import("../src/ebay-prezzi.js");
  const u = buildUniverse({ asiaDex: { PMCG2: { 134: "PMCG2-023" } }, ownedJa: [{ id: "PMCG2-023", name: "Vaporeon", number: "023", value: 300 }] });
  assert.equal(u.length, 1);
  assert.equal(query(u[0]), "Vaporeon 134 japanese");
  // Titoli veri di eBay (19 novembre 2026).
  assert.equal(matches("1997 POKEMON JAPANESE JUNGLE #134 VAPOREON-HOLO PSA 8", u[0]), true);
  assert.equal(matches("Vaporeon Holo PSA 8 No.134 Old Back Japanese Jungle Pokemon TCG Card", u[0]), true);
  assert.equal(matches("Vaporeon Holo PSA 8 No.134 Old Back Japanese Pokemon TCG Card", u[0]), false);
  assert.equal(matches("1999 Pokemon Jungle Vaporeon Holo #12 PSA 8", u[0]), false);
  // Altre carte con lo stesso numero del Pokédex (titoli veri di eBay.it, tradotti in italiano).
  assert.equal(matches("1997 POKEMON GIUNGLA GIAPPONESE #134 VAPOREON-HOLO PSA 8 NM-MT", u[0]), true);
  assert.equal(matches("Dark Vaporeon 1997 Japanese Team Rocket Pocket Monsters #134 PSA 8 Newly Graded", u[0]), false);
  assert.equal(matches("PSA 8 LIGHT VAPOREON #134 DARKNESS AND TO LIGHT GIAPPONESE NEO POKEMON POP 75", u[0]), false);
  assert.equal(matches("PSA 8 Vaporeon #134 Bandai Carddass 1997 Japanese Pokemon Card NEAR MINT", u[0]), false);
  const items = [
    { title: "1997 POKEMON JAPANESE JUNGLE #134 VAPOREON-HOLO PSA 8", price: 140, currency: "EUR" },
    { title: "1997 POKEMON JAPANESE JUNGLE #134 VAPOREON-HOLO PSA 8", price: 145, currency: "EUR" },
    { title: "Vaporeon Holo PSA 8 No.134 Old Back Japanese Jungle Pokemon TCG Card", price: 150, currency: "EUR" },
  ];
  assert.deepEqual(Object.keys(bucketPrices(items, u[0])), ["ja|g:PSA 8"]);
});

test("tra i prodotti mai cercati prima quelli in collezione, anche se valgono meno", async () => {
  const { plan } = await import("../src/ebay-prezzi.js");
  const u = [{ id: "a", kind: "card", value: 900 }, { id: "ja:PMCG2-023", kind: "card", value: 30 }, { id: "b", kind: "card", value: 500 }];
  assert.deepEqual(plan(u, {}, new Set(["ja:PMCG2-023"]), 200, 2).map((p) => p.id), ["ja:PMCG2-023", "a"]);
});


test("Yu-Gi-Oh!: ricerca con nome e codice del set, numero anche con gli spazi (YAP1 dell'utente, 20 novembre 2026)", async () => {
  const { query, yugiohNumberIn, matches } = await import("../src/ebay-prezzi.js");
  assert.equal(query({ yg: 1, kind: "card", name: "Blue-Eyes White Dragon", number: "YAP1-001", extra: "yu-gi-oh" }), "Blue-Eyes White Dragon YAP1");
  assert.equal(query({ yg: 1, kind: "card", name: "Red-Eyes B. Dragon", number: "YAP1-002", extra: "yu-gi-oh" }), "Red-Eyes Black Dragon YAP1");
  // Titoli veri di eBay.it.
  assert.ok(yugiohNumberIn("Blue-Eyes White Dragon - Occhi Blu con Drago - YAP1 - 001 - Ultra - Giapponese", "YAP1-001"));
  assert.ok(yugiohNumberIn("Red-Eyes Black Dragon Drago Nero Occhi Rossi YAP1 002 Ultra Giapponese", "YAP1-002"));
  assert.deepEqual(yugiohNumberIn("Yu-Gi-Oh! Drago Bianco Occhi Blu YAP1 JP001 ARS10", "YAP1-001"), { lang: "ja" });
  // La ricerca col codice trova anche le altre carte del set: decide il numero.
  const p = { id: "yg:72045", kind: "card", name: "Red-Eyes B. Dragon", number: "YAP1-002", yg: 1, ct: 1 };
  assert.equal(matches("Yu-gi-oh! 2008 Red Eyes Black Dragon YAP1-JP002 Ultra JP Giapponese OCG Promo", p), true);
  assert.equal(matches("Yu-gi-oh! 2008 Blue Eyes White Dragon YAP1-JP001 Ultra JP giapponese OCG Promo", p), false);
});

test("sigillati: fuori le carte gradate del prodotto, le promo, le confezioni aperte e due prodotti insieme (titoli veri)", async () => {
  const { sealedBucket } = await import("../src/ebay-prezzi.js");
  const upc = { kind: "sealed", name: "151 Ultra-Premium Collection", value: 633.83 };
  assert.equal(sealedBucket("Mewtu SVP 052 CGC Gem Mint 10 Pokémon tedeschi 151 collezione ultra premium", 289.99, upc), null);
  assert.equal(sealedBucket("Pokemon 151 Collezione Ultra Premium e Terapagos Ex Collezione Ultra Premium", 900, upc), null);
  assert.equal(sealedBucket("Pokémon Scarlatto e Viola 151 Collezione Ultra Premium Sigillato!!", 1001.18, upc), "xx|n");
  const deck = { kind: "sealed", name: "Base Set 2: Grass Chopper Theme Deck", value: 129.35 };
  assert.equal(sealedBucket("POKEMON SET BASE 2 MAZZO TEMATICO GRASS CHOPPER - APERTO QUASI COMPLETO - USATO", 55.62, deck), null);
  assert.equal(sealedBucket("Pokemon COMPLETO IN SCATOLA Set Base 2 Mazzi Tema Grass Chopper! CIB APERTO", 166.81, deck), null);
  assert.equal(sealedBucket("WOTC Pokemon Set Base 2 Mazzo Tematico Tagliaerba Sigillato in Fabbrica", 278.11, deck), "xx|n");
  assert.equal(sealedBucket("Pokemon Set Base 2 Mazzo Tematico Grass Chopper mai aperto", 250, deck), "xx|n");
});


test("carte giapponesi: set nel titolo (totale o parole del set), niente carte con lo stesso nome e numero (misura B1)", () => {
  // 21 novembre 2026, titoli veri di eBay.it: in 5 carte su 6 il prezzo eBay era di altre carte.
  const u = buildUniverse({
    cardsJa: { "SMP2-006": { id: "SMP2-006", set: "SMP2", localId: "006", cm: 1 } },
    asiaEn: { SMP2: { 6: "Charizard" } },
    asiaTotals: { "SMP2@ja": 24 },
    asiaLabels: { "ct-mcd2002": "McDonald's 2002", "ct-dragonblade": "Dragon Blade", "ct-vending": "Expansion Sheet (Vending)", "ct-sp": "S-P Promo" },
    asiaDex: { PMCG6: { 94: "PMCG6-054" } },
    ownedJa: [
      { id: "ct-mcd2002-007", name: "Squirtle", number: "007", value: 1174 },
      { id: "ct-dragonblade-008", name: "Magmortar", number: "008", value: 53 },
      { id: "ct-vending-104", name: "Cubone", number: "104", value: 122 },
      { id: "PMCG6-054", name: "Sabrina's Gengar", number: "054", value: 705 },
      { id: "ct-sp-212", name: "Drampa", number: "212", value: 3 },
    ],
  });
  const by = Object.fromEntries(u.map((p) => [p.id, p]));
  // Charizard di Detective Pikachu: il totale del set, cercato come lo stampano.
  const cz = by["ja:SMP2-006"];
  assert.equal(query(cz), "Charizard 006/024");
  assert.equal(matches("Charizard 006/024 Smp2: Grande Detective Pikachu Holo (giapponese)", cz), true);
  assert.equal(matches("Charizard ex 006/165 Pokemon 151 SV2a giapponese", cz), false);
  // Squirtle McDonald's 2002: le parole del set ("McDonald's"), senza l'anno.
  const sq = by["ja:ct-mcd2002-007"];
  assert.deepEqual(sq.setWords, ["mcdonalds"]);
  assert.equal(query(sq), "Squirtle 007 mcdonalds");
  assert.equal(matches("Carta Pokemon Squirtle giapponese McDonald's Holo 007/018 dal Giappone", sq), true);
  assert.equal(matches("Squirtle 007/165 Pokemon 151 SV2a giapponese", sq), false);
  // Magmortar di Dragon Blade: con "8" eBay trovava altri Magmortar.
  const mg = by["ja:ct-dragonblade-008"];
  assert.equal(query(mg), "Magmortar 008 dragon blade");
  assert.equal(matches("Magmortar 008/050 Non Comune BANNED Dragon Blade BW5 Pokemon MP Giapponese", mg), true);
  assert.equal(matches("Magmortar 008/096 DP4 Moonlit Pursuit Pokemon giapponese", mg), false);
  // Cubone del foglio vending: "Vending" nel titolo.
  const cb = by["ja:ct-vending-104"];
  assert.equal(matches("Cubone n.104 Vending Serie 3 Old Back Carta Pokemon Lucida Vintage Giapponese", cb), true);
  assert.equal(matches("Cubone 104 Pokemon giapponese Base Set", cb), false);
  // Promo S-P: nessuna parola utile del set, resta la ricerca di prima.
  assert.equal(by["ja:ct-sp-212"].setWords, undefined);
  // Gengar di Sabrina di Gym 2 (holo, "banned"): non il mazzo Yamabuki City Gym con lo stesso #94.
  const gg = by["ja:PMCG6-054"];
  assert.equal(matches("1999 POKEMON PALESTRA GIAPPONESE 2 #94 SABRINA'S GENGAR-HOLO", gg), true);
  assert.equal(matches("Sabrina's Gengar n.094 Holo Banned Art 1999 Sfida Palestra Carta Pokemon Giapponese", gg), true);
  assert.equal(matches("Sabrina's Gengar #94 Pokemon Yamabuki City Gym Mazzo Tematico Esclusivo Giappone 1999", gg), false);
  assert.equal(matches("Sabrina's Gengar 94 Pokemon Yamabuki City Palestra Giapponese Non Holo 1998", gg), false);
});

test("carte giapponesi cercate col criterio di prima: subito quelle in collezione e da 20 €", () => {
  const today = 20779;
  const u = [
    { id: "ja:ct-mcd2002-007", kind: "card", name: "Squirtle", number: "7", ja: 1, value: 1174 },
    { id: "ja:SMP2-006", kind: "card", name: "Charizard", number: "006", total: 24, ja: 1, value: 6 },
    { id: "ja:SMP2-001", kind: "card", name: "Bulbasaur", number: "001", total: 24, ja: 1, value: 1 },
  ];
  const state = Object.fromEntries(u.map((p) => [p.id, { d: today, c: 3, b: {} }]));
  const ids = plan(u, state, new Set(["ja:SMP2-006"]), today).map((p) => p.id);
  assert.deepEqual(ids.sort(), ["ja:SMP2-006", "ja:ct-mcd2002-007"]);
  const fresh = Object.fromEntries(u.map((p) => [p.id, { d: today, c: CRITERIO_JA, b: {} }]));
  assert.deepEqual(plan(u, fresh, new Set(["ja:SMP2-006"]), today), []);
});

// Titoli veri delle inserzioni salvate nella misura del 17 dicembre 2026 (eBay.it, campione del punto 7 e del punto 9).
test("accessori con nome e numero della carta: fuori dai prezzi delle carte (18 dicembre 2026)", () => {
  const accessori = [
    "Abra 49/82 - Custodia con Artwork Esteso per Carte Pokémon",
    "Reshiram and Charizard GX (217/214) Extended Art Display Case",
    "PSA/TAG Blastoise e Piplup-GX (38/236) custodia estesa classificata artistica",
    "Blastoise e Piplup-GX (38/236) Espositore artistico esteso",
    "Primal Kyogre EX 96/98 - Opera d'arte estesa Gradeguardian per Psa / Cgc / Bg...",
    "Gengar & Mimikyu GX 165/181 Pokemon opera d'arte estesa per PSA CGC BGS o TAG",
    "Mega Primal Kyogre EX 96/98 (Ungraded) Display Case",
    "Lugia V Alternativa 186/195 Tempesta d'Argento - Vetrina",
    "Inserto artistico Lugia V Alt Art Silver Tempest 186/195 (senza scheda)",
    "Gengar VMAX 271/264 Gold Frame and Art Insert",
    "Umbreon ex - 161/131 - SV: Prismatic Evolutions Extended Art Insert (No Card)",
    "Pikachu EX 276/217 SIR Ascended Heroes Extended Art Case - No Card",
    "Gengar VMAX 271/264 SKIN CARTA DI CREDITO",
    "Gengar & Mimikyu-GX 165/181 PSA Skin In Custodia in Pelle Estesa",
    "Dragonite V 192/203 Pokemon TCG Evolving Skies Alt Art Novelty Keychain ",
    "Portachiavi carte Pokemon Umbreon EX 161/131",
    "Pokemon Lugia V 186/195 Silver Tempest Extended Art Print A4 Card Display Mount",
    "Blastoise & Piplup GX HP270 Black Foil Art Fan Display Card 38/236 NM/M",
    "Pikachu ex 276/217 Ascended Heroes Holo Textured Playtest Card",
    "Dragonite V 192/203 - Cieli in Evoluzione | Custodia Classificata Pokémon Estensione Esposizione Arte",
    "Umbreon VMAX 215/203 Pokémon Extended PSA Artwork Custodia Protettiva Carta",
    "Pokemon Mega Charizard EX 125/94 125 110 RAW Extended Artwork Framed Display",
    "LEGGI Pokemon Umbreon Vmax 215/203 Coperta Peluche Morbida Calda 50x60",
    "Umbreon EX 161/131 EVOLUZIONI PRISMATICHE  POKELOTTERIA NB:Leggi Descrizione!",
    "1 su 100 MISTERO a UMBREON EX - 161/131",
    "Pokemon🔥UMBREON VMAX 215/203🔥GOLD FOIL da collezione🔥Evolving Skies🔥",
    "Beast 210/204 Rise Of Floodborn Lorcana opera d'arte estesa per PSA CGC BGS TAG RAW",
  ];
  for (const t of accessori) assert.equal(bucketOf(t), null, t);
  // Anche "per PSA 10": l'accessorio non diventa una gradata.
  assert.equal(bucketOf("Lugia V 186/195 Extended Artwork for PSA 10 slab"), null);
  // Le carte vere vendute con la custodia, le bustine o il toploader restano; "da vetrina" = condizioni perfette.
  assert.equal(bucketOf("Pokémon TCG Blastoise, 31/149, (in custodia protettiva)"), "xx|n");
  assert.equal(bucketOf("Pikachu ex 276/217 Pokémon TCG: Eroi Ascesi SIR Holo PSA 10 con custodia sfondo"), "xx|g:PSA 10");
  assert.equal(bucketOf("Pokémon TCG Umbreon ex SIR Holo Sv: Evoluzioni Prismatiche 161/131 EN PSA 9 W Custodia"), "en|g:PSA 9");
  assert.equal(bucketOf("Madam Mim Purple Dragon Enchanted 208/204 Lorcana - Fresh Pull - Double Sleeved", { stamps: false }), "xx|n");
  assert.equal(bucketOf("Magikarp & Wailord GX - 161/181 - Pokemon Team Up Sun & Moon Full Art Card NM"), "xx|n");
  assert.equal(bucketOf("Charizard 4/102 Set Base carta da vetrina"), "xx|n");
  // Le parole del nome della carta non contano (Lorcana ha carte "Insert" nel catalogo).
  assert.equal(isAccessory("Lore Insert 3/12 The First Chapter", "Lore Insert"), false);
  assert.equal(isAccessory("Lore Insert 3/12 The First Chapter"), true);
});

test("carte vere conservate in vetrina, coperte dal toploader o senza pieghe: non sono accessori (rilievo 22, revisione 0.9.267)", () => {
  // Prima tutte scartate da "vetrin[ae]", "coperta" e "no card" di ACCESSORY.
  assert.equal(bucketOf("Charizard 4/102 Set Base ITA conservata in vetrina"), "it|n");
  assert.equal(bucketOf("Pikachu 58/102 Base Set Italiano sempre tenuta in vetrina"), "it|n");
  assert.equal(bucketOf("Umbreon VMAX 215/203 Cieli in Evoluzione carta coperta da toploader"), "xx|n");
  assert.equal(bucketOf("Blastoise 2/102 base set unlimited eng no card creases"), "en|n");
  assert.equal(bucketOf("Venusaur 15/102 Base Set English holo, no card damage, kept in display case"), "en|n");
  assert.equal(bucketOf("Glurak 4/102 Base Set deutsch holo, keine Knicke, in Vitrine aufbewahrt"), "de|n");
  // Gli accessori restano fuori: la vetrina da sola, la coperta con le misure o il pile, "No Card" alla fine.
  for (const t of [
    "Lugia V Alternativa 186/195 Tempesta d'Argento - Vetrina",
    "Vetrina espositiva Charizard 4/102 Set Base",
    "Pokemon Umbreon VMAX 215/203 coperta in pile 130x150",
    "Coperta Pikachu 58/102 morbida per divano",
    "Umbreon ex - 161/131 - SV: Prismatic Evolutions Extended Art Insert (No Card)",
    "Pikachu EX 276/217 SIR Ascended Heroes Extended Art Case - No Card",
    "Charizard 4/102 display case no card included",
  ]) assert.equal(bucketOf(t), null, t);
});

test("usura negata e vetrina scritta in altri modi: la carta in buone condizioni resta (rilievo 22, secondo giro)", () => {
  // Prima scartate dal filtro delle carte rovinate (WORN non capiva la negazione) o da "vetrin[ae]" di ACCESSORY.
  for (const [t, b] of [
    ["Blastoise 2/102 base set unlimited eng no card scratches", "en|n"],
    ["Blastoise 2/102 base set unlimited eng no crease", "en|n"],
    ["Blastoise 2/102 base set unlimited eng no card bent", "en|n"],
    ["Blastoise 2/102 base set unlimited english no creases or scratches", "en|n"],
    ["Charizard 4/102 Set Base ITA senza graffi e pieghe", "it|n"],
    ["Charizard 4/102 Set Base ITA mai giocata, non piegata", "it|n"],
    ["Glurak 4/102 Base Set deutsch holo ohne Kratzer", "de|n"],
    ["Charizard 4/102 Set Base ITA tenuta in una vetrina", "it|n"],
    ["Charizard 4/102 Set Base ITA conservata nella vetrina", "it|n"],
    ["Charizard 4/102 Set Base ITA tenuta in teca/vetrina", "it|n"],
  ]) assert.equal(bucketOf(t), b, t);
  // L'usura dichiarata resta fuori anche accanto a una negazione: la negazione vale solo per le parole che segue.
  for (const t of [
    "Blastoise 2/102 base set eng no creases, light scratches",
    "Blastoise 2/102 base set eng scratches but no creases",
    "Blastoise 2/102 base set eng heavy played no creases",
    "Charizard 4/102 Set Base ITA giocata, senza pieghe",
    "Lugia V Alternativa 186/195 Tempesta d'Argento - Vetrina",
  ]) assert.equal(bucketOf(t), null, t);
});

test("ristampe dei 30 anni e nomi italiani delle ristampe: fuori dai prezzi delle carte originali (18 dicembre 2026)", () => {
  // Parole che dicono sempre la ristampa (Collezione Classica, sigla 30C, Celebrazioni = Celebrations).
  for (const t of [
    "Shining Celebi Holofoil [30C - 106/105] NM",
    "POKÉMON~SCIZOR EX~108/115~COLLEZIONE CLASSICA~30TH ANNIVERSARIO~ITA~NM",
    "Nintendo Pokemon TCG Mewtwo EX 157/162 30° celebrazioni",
    "Charizard 4/102 Celebrazioni: Collezione Classica TAG 10",
  ]) assert.equal(bucketOf(t), null, t);
  // "30th", "30°", "30esimo" da soli: solo per le carte ristampate dalla 30th Classic Collection.
  assert.equal(classic30("Shining Celebi", "106", 105), true);
  assert.equal(classic30("Scizor ex", "108", 115), true);
  assert.equal(classic30("Gengar", "94", 102, "hgss4"), true);
  assert.equal(classic30("Pikachu ex", "238", 191), false);
  for (const t of ["Pokémon Shining Celebi 106/105 Italiano Olografico 30th", "Scizor ex 108/115 ITA , 30esimo anniversario , Near Mint !", "Pokemon Shining Celebi 106/105 30° CELEBRAZIONE", "Shining Celebi 106/105 ITA 30 anniversario"]) {
    assert.equal(bucketOf(t, { classic: true }), null, t);
  }
  // Sulle altre carte "30th" è solo per farsi trovare: la carta è vera.
  assert.equal(bucketOf("Pikachu ex 238/191 Sv08: Surging Sparks SIR Holo Full Art 30th "), "xx|n");
  assert.equal(bucketOf("Mew ex 151/165 ITA Full Art Olografico 160 PV (2023) 30TH anniversario"), "it|n");
  // Le carte che sono ristampe accettano tutto, come prima.
  assert.equal(bucketOf("Shining Celebi Holofoil [30C - 106/105] NM", { reprintOk: true }), "xx|n");
});

test("set dei 30 anni e dell'era Mega: le parole dell'anniversario sono del loro set (18 dicembre 2026)", () => {
  const sets = { neo4: { official: 105, name: "Neo Destiny" }, mep: { official: null, name: "MEP Black Star Promos" }, "30th-c": { official: 30, name: "30th Classic Collection" }, "30th": { official: 128, name: "30th Celebration" } };
  const cards = {
    "neo4-106": { id: "neo4-106", set: "neo4", localId: "106", name: "Shining Celebi" },
    "mep-059": { id: "mep-059", set: "mep", localId: "059", name: "Fennekin" },
    "30th-c-024": { id: "30th-c-024", set: "30th-c", localId: "024", name: "Shining Celebi" },
    "30th-025": { id: "30th-025", set: "30th", localId: "025", name: "Pikachu" },
  };
  const u = Object.fromEntries(buildUniverse({ cards, sets }).map((p) => [p.id, p]));
  assert.equal(u["neo4-106"].classic30, true);
  assert.equal(u["mep-059"].recent, true);
  assert.equal(u["30th-025"].recent, true);
  assert.equal(u["30th-c-024"].reprint, true);
  assert.equal(u["30th-c-024"].recent, undefined);
  const item = (title, price) => ({ title, price, currency: "EUR" });
  // Shining Celebi di Neo Destiny: le ristampe "30th" non contano, la carta vera sì.
  const celebi = bucketPrices([item("Pokémon Shining Celebi 106/105 Italiano Olografico 30th", 50), item("Shining Celebi 106/105 Neo Destiny Holo ITA", 900)], u["neo4-106"]);
  assert.deepEqual(Object.keys(celebi), ["it|n"]);
  assert.equal(celebi["it|n"][1], 1);
  // Fennekin MEP 059 (promo dei 30 anni): "30th Anniversary" è la carta stessa.
  const fennekin = bucketPrices([item("Fennekin mep 059 - NM (IT) - Pokémon 30th Anniversary", 10.8)], u["mep-059"]);
  assert.deepEqual(Object.keys(fennekin), ["xx|n"]);
});

test("accessori: le carte vere con le stesse parole restano (revisione del 18 dicembre 2026)", () => {
  // Stampe "Extended Art" di One Piece e Yu-Gi-Oh! (versione del catalogo): "extended art" / "arte estesa" sono la carta.
  const brook = buildUniverse({ ct: [{ prefix: "op:", label: "one piece", data: { cards: [{ id: 372470, n: "Brook", num: "EB01-046e", r: "Promo", v: "Let's Start Campaign Promo | Extended Art", s: 3818 }] } }] })[0];
  assert.equal(brook.ext, 1);
  const item = (title, price) => ({ title, price, currency: "EUR" });
  assert.deepEqual(bucketPrices([item("Brook EB01-046 Extended Art Promo One Piece Card Game", 50)], brook), { "en|n": [50, 1] });
  assert.equal(bucketOf("Red-Eyes Dark Dragoon RA05-EN141 Extended Art Ultra Rare 1st Edition NM", { reprintOk: true, stamps: false, name: "Red-Eyes Dark Dragoon", ext: true }), "xx|1");
  assert.equal(bucketOf("Nico Olvia OP09-106 arte estesa promo", { reprintOk: true, stamps: false, name: "Nico Olvia", ext: true }), "xx|n");
  // Senza la stampa Extended Art l'accessorio resta fuori anche nei giochi CardTrader (Lorcana).
  assert.equal(bucketOf("Beast 210/204 Rise Of Floodborn Lorcana opera d'arte estesa per PSA CGC BGS TAG RAW", { reprintOk: true, stamps: false, name: "Beast - Tragic Hero" }), null);
  // Nomi inglesi con "Mystery" / "Insert" scritti in italiano su eBay.it.
  assert.equal(bucketOf("L'Agente del Mistero - La Terra CT13-IT004 Ultra Rara 1a edizione", { reprintOk: true, stamps: false, name: "The Agent of Mystery - Earth" }), "xx|1");
  assert.equal(bucketOf("Lorcana Webby Vanderquack - Appassionata di misteri ITA", { reprintOk: true, stamps: false, name: "Webby Vanderquack - Mystery Enthusiast" }), "it|n");
  assert.equal(bucketOf("Lorcana Isola di Archazia Inserto Puzzle ITA", { reprintOk: true, stamps: false, name: "Archazia's Island - Lore Puzzle Story Insert" }), "it|n");
  // "Mystery" da solo non è una lotteria: set giapponese di Fossil ("Mystery of the Fossils"), promo "Mystery Dungeon".
  const kabutops = { id: "ja:PMCG3-1", kind: "card", name: "Kabutops", number: "141", total: null, extra: "japanese", value: 60, dexSet: "PMCG3", ja: 1 };
  assert.deepEqual(bucketPrices([item("Kabutops Holo Japanese Mystery of the Fossils No.141 Pokemon Card", 40), item("Kabutops No. 141 Japanese Fossil Holo Pokemon", 50)], kabutops), { "ja|n": [45, 2] });
  assert.equal(bucketOf("Wigglytuff Pokemon Mystery Dungeon Promo Card"), "xx|n");
  // Le lotterie restano fuori.
  assert.equal(bucketOf("Pokemon Mystery Box Umbreon Vmax 215 /203 Psa 10 Umbreon Not Guaranted"), null);
  assert.equal(bucketOf("Charizard 4/102  - 30°Anniversario Pokémon (ITA) a sorteggio 30 misteri box"), null);
  // Supporto "porta-card" esteso in acrilico (campione del 17 dicembre).
  assert.equal(bucketOf("Rayquaza VMAX 218/203 Pokémon Porta-card In Piedi Estesa Protezione In Acrilico"), null);
});

test("set dei 30 anni e dell'era Mega: solo le parole dell'anniversario, non le ristampe (revisione del 18 dicembre 2026)", () => {
  const recent = { id: "me02-125", kind: "card", name: "Mega Charizard X ex", number: "125", total: 94, value: 200, recent: true };
  const item = (title, price) => ({ title, price, currency: "EUR" });
  assert.deepEqual(Object.keys(bucketPrices([item("Mega Charizard X ex 125/094 30th Anniversary", 200)], recent)), ["xx|n"]);
  assert.deepEqual(bucketPrices([item("Mega Charizard X ex SIR reprint 125/094", 20), item("Mega Charizard X ex 125/094 ristampa", 15)], recent), {});
  // Carte segnate come ristampate dalla 30th Classic Collection: dove manca il totale, solo i set degli originali.
  assert.equal(classic30("Gengar", "94", 102, "hgss4"), true);
  assert.equal(classic30("Gengar", "094", 165, "sv03.5"), false);
  assert.equal(classic30("Metagross", "11", 101, "ex5"), true);
  assert.equal(classic30("Metagross δ", "11", 113, "ex11"), false);
});
