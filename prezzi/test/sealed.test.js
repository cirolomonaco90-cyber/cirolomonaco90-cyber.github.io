import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSealed, isAsian, asianLang, sealedEstimate, sealedKey, tcgplayerImages } from "../src/sealed.js";

// Dati reali (Cardmarket e CardTrader, ottobre 2026), ridotti.
const products = [
  { idProduct: 719695, name: "151 Booster Bundle", idCategory: 53, categoryName: "Pokémon Display", idExpansion: 5402, dateAdded: "2023-06-21 16:23:49" },
  { idProduct: 719694, name: "151 Booster", idCategory: 52, categoryName: "Pokémon Booster", idExpansion: 5402, dateAdded: "2023-06-21 16:23:05" },
  { idProduct: 719702, name: "151: Dragonite Mini Tin", idCategory: 1014, categoryName: "Pokémon Tins", idExpansion: 5402, dateAdded: "2023-06-21 16:32:57" },
  { idProduct: 1, name: "Forbidden Light JP Booster Box", categoryName: "Pokémon Display", idExpansion: 2000, dateAdded: "2018-05-01" },
  { idProduct: 2, name: "CSV10.5C: Black Bolt S-Ch Booster", categoryName: "Pokémon Booster", idExpansion: 2001, dateAdded: "2025-07-01" },
  { idProduct: 3, name: "MEGA Starter Set: Eevee Coin", categoryName: "Pokémon Coins", idExpansion: 5402, dateAdded: "2025-01-01" },
];
const singles = [{ idProduct: 500, name: "Mew ex", idExpansion: 5402 }];
const guide = { priceGuides: [
  { idProduct: 719695, idCategory: 53, avg: 150.44, low: 84.9, trend: 143.14, avg30: null },
  { idProduct: 719694, idCategory: 52, avg: 25.57, low: 16, trend: 23.35 },
] };
const cmToCtExp = new Map([[719695, 3141], [500, 3141]]);
const ctExpNames = new Map([[3141, "151"]]);
const ctProducts = new Map([[719694, { bp: 258625, img: "/uploads/blueprints/image/258625/show_151-booster-151.jpg" }]]);

test("prodotti asiatici riconosciuti", () => {
  assert.equal(isAsian("Forbidden Light JP Booster Box"), true);
  assert.equal(isAsian("CSV10.5C: Black Bolt S-Ch Booster"), true);
  assert.equal(isAsian("Chinese Happy Set Charizard 8-Pack Blister"), true);
  assert.equal(isAsian("151 Booster Bundle"), false);
  assert.equal(isAsian("Japanese-style"), true); // nel dubbio fuori
  assert.equal(isAsian("Jumbo Booster"), false);
  assert.equal(asianLang("Forbidden Light JP Booster Box"), "ja");
  assert.equal(asianLang("Clay Burst Booster Box", "Clay Burst"), "ja");
  assert.equal(asianLang("CSV10.5C: Black Bolt S-Ch Booster"), "zh-cn");
  assert.equal(asianLang("Blade Awakening Booster Box", "CSV7: Blade Awakening"), "zh-cn");
  assert.equal(asianLang("151C: Collect 151 Gathering Booster Box"), "zh-cn");
  assert.equal(asianLang("Traditional Chinese 5th Anniversary Premium Card Set Box"), "zh-tw");
  assert.equal(asianLang("Black & White ID/TH Booster"), "id");
});

test("le confezioni aperte non contano nel prezzo", () => {
  const o = (price, sealed) => ({ price, currency: "EUR", graded: false, bundle: 1, quantity: 1, sealed, condition: null });
  // Con offerte sigillate, quelle segnate "non sigillata" sono confezioni aperte: fuori dal prezzo.
  assert.deepEqual(sealedEstimate([o(27.4, true), o(30.39, true), o(42.64, true), o(10, false)]), [30.39, 3]);
  // Nessun venditore spunta "sigillato" (Booster Bundle, valigetta The Glory of Team Rocket: 11 offerte
  // giapponesi da 335 a 450 €, tutte "non sigillate"): la casella è solo vuota, le offerte contano tutte.
  assert.deepEqual(sealedEstimate([o(185.63, false), o(298.75, false)]), [242.19, 2]);
  assert.deepEqual(sealedEstimate([o(335.64, false), o(340.64, false), o(375.62, false), o(406.3, false), o(411.28, false), o(418.27, false)]), [375.62, 6]);
  assert.deepEqual(sealedEstimate([o(5000.5, true), o(130, true)]), [130, 1]); // prezzo segnaposto
  // Buste: CardTrader non chiede se sono sigillate.
  assert.deepEqual(sealedEstimate([o(19.27, null)]), [19.27, 1]);
});

test("catalogo dei sigillati", () => {
  const { data } = buildSealed({
    products, singles, guide, cmToCtExp, ctExpNames, ctProducts,
    // Inglese: due offerte a 5.076 € per un prodotto da 143 € su Cardmarket -> scartate.
    ctPrices: { it: new Map([[719694, [20.27, 13]]]), en: new Map([[719695, [5076.58, 2]]]) },
    now: new Date("2026-10-28T00:00:00Z"),
  });
  assert.deepEqual(data.exp, { 5402: "151" });
  // Niente monete; i prodotti asiatici restano, con la loro lingua.
  assert.deepEqual(data.p.map((p) => p.id), [719695, 719694, 719702, 1, 2]);
  assert.equal(data.p.find((p) => p.id === 1).l, "ja");
  assert.equal(data.p.find((p) => p.id === 2).l, "zh-cn");
  assert.equal(data.p.find((p) => p.id === 719694).l, undefined);
  const booster = data.p.find((p) => p.id === 719694);
  assert.deepEqual(booster, {
    id: 719694, n: "151 Booster", t: "booster", e: 5402, d: "2023-06-21",
    img: "/uploads/blueprints/image/258625/show_151-booster-151.jpg", bp: 258625,
    cm: { trend: 23.35, low: 16 }, ct: { it: [20.27, 13] },
  });
  assert.deepEqual(data.p.find((p) => p.id === 719695).ct, {});
  const tin = data.p.find((p) => p.id === 719702);
  assert.equal(tin.cm, null);
  assert.equal(tin.img, null);
  assert.equal(data.p[0].t, "display");
});

test("set giapponesi con nome inglese riconosciuti dalla lingua di CardTrader", () => {
  const prods = [
    { idProduct: 10, name: "Clay Burst Booster Box", categoryName: "Pokémon Display", idExpansion: 6000 },
    { idProduct: 11, name: "Paldea Evolved Booster Box", categoryName: "Pokémon Display", idExpansion: 6001 },
    { idProduct: 12, name: "Black Kyurem ex Box", categoryName: "Pokémon Box Set", idExpansion: 6002 },
    { idProduct: 13, name: "Islands Await You Booster", categoryName: "Pokémon Booster", idExpansion: 6003 },
    { idProduct: 14, name: "WCD 2016: Ninja Blitz", categoryName: "Pokémon Theme Decks", idExpansion: 6004 },
    { idProduct: 15, name: "Eevee Heroes VMAX Special Set", categoryName: "Pokémon Box Set", idExpansion: 6005 },
    { idProduct: 16, name: "Korean Terastal Festival ex Binder Set", categoryName: "Pokémon Box Set", idExpansion: 6006 },
  ];
  const { data } = buildSealed({
    products: prods,
    guide: { priceGuides: [] },
    // Lingue CardTrader reali (ottobre 2026): Clay Burst, Islands Await You, Eevee Heroes VMAX Special Set
    // e Terastal Festival ex solo giapponesi; World Championship Decks 2016 in inglese. Islands Await
    // You Booster non è collegato a nessun blueprint.
    cmToCtExp: new Map([[10, 100], [11, 101], [12, 102], [902, 103], [14, 104], [15, 105], [16, 106]]),
    ctExpNames: new Map([[100, "Clay Burst"], [101, "Paldea Evolved"], [102, "Scarlet & Violet Products"], [103, "Islands Await You"],
      [104, "World Championship Decks 2016"], [105, "Eevee Heroes VMAX Special Set"], [106, "Terastal Festival ex"]]),
    ctProducts: new Map([[10, { bp: 1, lang: "jp" }], [11, { bp: 2, lang: "en" }], [12, { bp: 3, lang: "en" }], [14, { bp: 4, lang: "en" }],
      [15, { bp: 5, lang: "jp" }], [16, { bp: 6, lang: "jp" }]]),
    ctExpLangs: new Map([[100, "jp"], [101, "en"], [102, "en"], [103, "jp"], [104, "en"], [105, "jp"], [106, "jp"]]),
  });
  assert.deepEqual(data.p.map((p) => [p.n, p.l]), [
    ["Clay Burst Booster Box", "ja"],
    ["Paldea Evolved Booster Box", undefined],
    ["Black Kyurem ex Box", undefined],
    ["Islands Await You Booster", "ja"],
    ["WCD 2016: Ninja Blitz", undefined],
    ["Eevee Heroes VMAX Special Set", "ja"],
    ["Korean Terastal Festival ex Binder Set", "ko"], // il nome vince sulla lingua di CardTrader
  ]);
});

test("prodotti cinesi 151C e resto di un'espansione asiatica", () => {
  // Nomi reali di Cardmarket (espansione 6099 "Collect 151", ottobre 2026): CardTrader non dà la lingua.
  const names = ["151C: Collect 151 Journey Booster Box", "151C: Collect 151 Journey Jumbo Booster Box",
    "151C: Collect 151 Hope Booster Box", "151C: Collect 151 Surprises Booster Box",
    "Collect 151: First Partner Premium Gift Box Bulbasaur"];
  const { data } = buildSealed({
    products: [
      ...names.map((name, i) => ({ idProduct: 20 + i, name, categoryName: "Pokémon Display", idExpansion: 6099 })),
      // Espansione inglese con un solo prodotto asiatico: gli altri restano senza lingua.
      { idProduct: 30, name: "CSV1C: Eternal Birth Booster Box", categoryName: "Pokémon Display", idExpansion: 5402 },
      { idProduct: 31, name: "151 Booster Bundle", categoryName: "Pokémon Display", idExpansion: 5402 },
    ],
    guide: { priceGuides: [] },
    cmToCtExp: new Map(), ctExpNames: new Map(), ctProducts: new Map(), ctExpLangs: new Map(),
  });
  assert.deepEqual(data.p.map((p) => p.l), ["zh-cn", "zh-cn", "zh-cn", "zh-cn", "zh-cn", "zh-cn", undefined]);
});

test("Sealed One Piece: categorie di Cardmarket One Piece, lotti esclusi", async () => {
  const { ONE_PIECE_SEALED_TYPES } = await import("../src/sealed.js");
  const { data } = buildSealed({
    products: [
      { idProduct: 691245, name: "Romance Dawn Booster Box", categoryName: "One Piece Booster Boxes", idExpansion: 5229, dateAdded: "2022-12-02" },
      { idProduct: 691243, name: "Romance Dawn Booster", categoryName: "One Piece Booster", idExpansion: 5229, dateAdded: "2022-12-02" },
      { idProduct: 695312, name: "Film Red Uta Promo Pack", categoryName: "One Piece Promo Products", idExpansion: 5300, dateAdded: "2022-08-06" },
      { idProduct: 1, name: "Full Set - Romance Dawn (OP01)", categoryName: "One Piece Lots", idExpansion: 5229, dateAdded: "2022-12-02" },
      // Nomi reali: la lingua scritta nel nome vince su quella di CardTrader.
      { idProduct: 2, name: "Romance Dawn Booster Box Case (12x Booster Box) (Non-English)", categoryName: "One Piece Booster Boxes", idExpansion: 5229, dateAdded: "2022-07-08" },
      { idProduct: 3, name: "2nd Japanese Anniversary Set (English Version)", categoryName: "One Piece Promo Products", idExpansion: 5300, dateAdded: "2024-07-01" },
    ],
    guide: { priceGuides: [{ idProduct: 691245, trend: 310.5 }] },
    cmToCtExp: new Map([[691245, 3332], [695312, 3324], [2, 3332], [3, 3324]]),
    ctExpNames: new Map([[3332, "OP-01: Romance Dawn"], [3324, "Promo"]]),
    ctProducts: new Map([[691245, { bp: 244177, img: null, lang: "en" }], [695312, { bp: 250000, img: null, lang: "jp" }]]),
    ctExpLangs: new Map([[3332, "en"], [3324, "jp"]]),
    ctPrices: { ja: new Map([[691245, [400, 1]]]) },
    types: ONE_PIECE_SEALED_TYPES,
    westernLang: "en",
  });
  // Su Cardmarket ogni prodotto One Piece ha una lingua: senza "(Non-English)" è inglese.
  assert.deepEqual(data.p.map((p) => [p.n, p.t, p.l]), [
    ["Romance Dawn Booster Box", "display", "en"],
    ["Romance Dawn Booster", "booster", "en"],
    ["Film Red Uta Promo Pack", "box", "ja"],
    ["Romance Dawn Booster Box Case (12x Booster Box) (Non-English)", "display", "ja"],
    ["2nd Japanese Anniversary Set (English Version)", "box", "en"],
  ]);
  assert.deepEqual(data.p[0].ct, { ja: [400, 1] });
});

test("tipo dei prodotti solo su CardTrader", async () => {
  const { guessType } = await import("../src/sealed.js");
  assert.equal(guessType("The Glory of Team Rocket Attaché Case"), "box");
  assert.equal(guessType("ETB Mew Construction of Advanced Fusion"), "etb");
  assert.equal(guessType("Heat Wave Arena Booster Box"), "display");
  assert.equal(guessType("Lugia V Tin"), "tin");
});

test("doppioni dei sigillati e foto TCGplayer", () => {
  // Nomi reali (ottobre 2026): due "Alolan Raichu Box" su Cardmarket, "Empty Level Ball Tin" anche solo su
  // CardTrader, "Battle Partners Booster Box" senza foto CardTrader ma su TCGplayer ("SV9: Battle Partners").
  assert.equal(sealedKey("SV9: Battle Partners Booster Box"), "battle partners booster box");
  assert.equal(sealedKey("V Battle Deck: Venusaur V"), sealedKey("V Battle Deck [Venusaur V]"));
  assert.equal(sealedKey("Ultra Prism Booster Box (18 Boosters)"), "ultra prism booster box");
  const { data, log } = buildSealed({
    products: [
      { idProduct: 300361, name: "Alolan Raichu Box", categoryName: "Pokémon Box Set", idExpansion: 1645 },
      { idProduct: 311973, name: "Alolan Raichu Box", categoryName: "Pokémon Box Set", idExpansion: 1645 },
      { idProduct: 565214, name: "Empty Level Ball Tin", categoryName: "Pokémon Tins", idExpansion: 1645 },
      { idProduct: 804827, name: "Battle Partners Booster Box", categoryName: "Pokémon Display", idExpansion: 6000 },
      { idProduct: 613900, name: "Sword & Shield Ultra-Premium Collection - Charizard", categoryName: "Pokémon Box Set", idExpansion: 6001 },
    ],
    guide: { priceGuides: [{ idProduct: 300361, trend: 131.24 }, { idProduct: 565214, trend: 1.95 }] },
    cmToCtExp: new Map([[804827, 100]]), ctExpNames: new Map([[100, "Battle Partners"], [200, "Sword & Shield Merchandise"], [300, "Sword & Shield: Ultra-Premium Collection | Charizard"]]),
    ctExpLangs: new Map([[100, "jp"]]),
    ctProducts: new Map([
      [804827, { bp: 1, img: null, lang: "jp", name: "Battle Partners Booster Box", ctExp: 100 }],
      [580945, { bp: 2, img: "/x.jpg", lang: "en", name: "Empty Level Ball Tin", ctExp: 200 }],
      [818103, { bp: 3, img: "/y.jpg", lang: "en", name: "The Glory of Team Rocket Attaché Case", ctExp: 200 }],
      // Senza lingua predefinita: quella dell'espansione CardTrader (100 = giapponese).
      [818096, { bp: 5, img: null, lang: null, name: "Team Rocket Damage Counter Case", ctExp: 100 }],
      // Parte del nome nell'espansione CardTrader: doppione del prodotto Cardmarket 613900.
      [700000, { bp: 4, img: "/z.jpg", lang: "en", name: "Ultra-Premium Collection | Charizard", ctExp: 300 }],
    ]),
    // SV9 Battle Partners è un set giapponese (categoria 85 di TCGplayer): lingua "ja", come il prodotto Cardmarket.
    tpProducts: [{ id: 614707, name: "Booster Box", group: "SV9: Battle Partners", eur: 120.5, lang: "ja" }, { id: 1, name: "Alolan Raichu Box", group: "Promos", eur: 99 }],
  });
  assert.deepEqual(data.p.map((p) => [p.id, p.img]), [
    // Due "Alolan Raichu Box" nella stessa espansione, nessuno collegato a CardTrader: restano tutti e due (il prezzo non
    // decide quale esiste, 30 novembre 2026).
    [300361, "tp:1"],
    [311973, "tp:1"],
    [565214, null], // il "solo CardTrader" 580945 con lo stesso nome non si aggiunge
    [804827, "tp:614707"],
    [613900, null],
    [818103, "/y.jpg"], // 700000 non c'è: doppione
    [818096, null],
  ]);
  assert.equal(data.p.find((p) => p.id === 818096).l, "ja");
  assert.equal(data.p.find((p) => p.id === 818103).l, undefined);
  // Prezzo TCGplayer solo a chi non ha né Cardmarket né CardTrader.
  assert.deepEqual(data.p.find((p) => p.id === 804827).cm, { tcgplayer: 120.5 });
  assert.deepEqual(data.p.find((p) => p.id === 300361).cm, { trend: 131.24 });
  assert.ok(log.some((l) => l.includes("2 doppioni")));
  assert.deepEqual([...tcgplayerImages([{ id: 5, name: "Elite Trainer Box", group: "ME01: Mega Evolution" }]).keys()], ["en|elite trainer box", "en|mega evolution elite trainer box"]);
});

test("prodotto TCGplayer senza foto: nessuna foto tp:, ma andamento e prezzo sì", () => {
  // Dragon Ball reale (7 novembre 2026): "Unison Warrior Series Tournament Pack Vol. 6" ha imageCount 0 su TCGplayer, e il
  // "tp:283577" lasciava il prodotto senza foto nell'app e chiudeva la strada alle foto a mano e a eBay.
  const { data, log } = buildSealed({
    products: [{ idProduct: 696769, name: "Unison Warrior Series Tournament Pack Vol.6", categoryName: "Pokémon Booster", idExpansion: 1 }],
    guide: { priceGuides: [] },
    cmToCtExp: new Map(), ctExpNames: new Map(), ctExpLangs: new Map(), ctProducts: new Map(),
    tpProducts: [{ id: 283577, name: "Unison Warrior Series Tournament Pack Vol. 6", group: "Dragon Ball Super Promotion Cards", groupId: 1963, eur: 4.5, noImg: true }],
  });
  const p = data.p.find((x) => x.id === 696769);
  assert.equal(p.img ?? null, null);
  assert.deepEqual(p.tp, [283577, 1963]);
  assert.deepEqual(p.cm, { tcgplayer: 4.5 });
  assert.ok(log.some((l) => l.includes("senza foto, lasciati alle altre fonti: 1")));
});

test("rapporto lingua/inglese dei sigillati, con riserva dalle carte", async () => {
  const { sealedCoefficients } = await import("../src/sealed.js");
  // 25 prodotti con offerte in italiano e inglese (italiano al 70%), 2 in francese, nessuno in portoghese.
  const out = [];
  for (let i = 0; i < 25; i++) out.push({ id: i, e: 1, ct: { it: [70, 2], en: [100, 3] } });
  out.push({ id: 100, e: 1, ct: { fr: [150, 1], en: [100, 3] } }, { id: 101, e: 1, ct: { fr: [160, 1], en: [100, 3] } });
  out.push({ id: 200, e: 1, l: "ja", ct: { ja: [50, 4], en: [100, 3] } }); // asiatico: non conta
  const coef = sealedCoefficients(out, { it: 0.72, fr: 1.58, pt: 2.2 });
  assert.deepEqual(coef.it, [0.7, 25]); // dai sigillati (almeno 20 prodotti)
  // Francese e portoghese (e tedesco, spagnolo): sempre il rapporto dell'italiano, segnato, come per le carte.
  assert.deepEqual(coef.fr, [0.7, 25, "it"]);
  assert.deepEqual(coef.pt, [0.7, 25, "it"]);
  assert.deepEqual(coef.de, [0.7, 25, "it"]);
  // Senza rapporto dell'italiano restano i loro (qui dalle carte).
  const noIt = sealedCoefficients(out.slice(25), { fr: 1.58 });
  assert.deepEqual(noIt.fr, [1.58, 0]);
  assert.equal(coef.en, undefined);
  assert.equal(coef.ja, undefined);
  // Senza riserva dalle carte e senza sigillati: nessun rapporto.
  assert.deepEqual(sealedCoefficients(out.slice(25)), {});
});

test("foto TCGplayer per somiglianza del nome, solo dello stesso tipo e senza dubbi", async () => {
  const { fuzzyIndex, fuzzyMatch, productKind } = await import("../src/sealed.js");
  const tp = [
    { id: 1, name: "Prismatic Evolutions Elite Trainer Box", group: "SV: Prismatic Evolutions" },
    { id: 2, name: "Prismatic Evolutions Booster Bundle", group: "SV: Prismatic Evolutions" },
    { id: 3, name: "Prismatic Evolutions Booster Pack", group: "SV: Prismatic Evolutions" },
    { id: 4, name: "Romance Dawn Booster Box", group: "Romance Dawn" },
    { id: 5, name: "Paramount War Booster Box", group: "Paramount War" },
  ];
  const idx = fuzzyIndex(tp);
  assert.equal(productKind("Prismatic Evolutions Elite Trainer Box"), "etb");
  assert.equal(productKind("Memorial Collection (12x Booster Box) (Non-English)"), "box");
  assert.equal(productKind("Memorial Collection - Booster Pack"), "booster");
  assert.equal(productKind("Collection Moon Booster"), "booster");
  // Stesso prodotto scritto in un altro modo: trovato.
  // Il nome Cardmarket senza il set ("Elite Trainer Box" nell'espansione Prismatic Evolutions): conta il set.
  assert.equal(fuzzyMatch("Prismatic Evolutions Elite Trainer Box", "Elite Trainer Box", idx)?.id, 1);
  assert.equal(fuzzyMatch("Romance Dawn Booster Box Display", "Romance Dawn Booster Box Display", idx)?.id, 4);
  // Tipo diverso: mai (il bundle non è la busta).
  assert.equal(fuzzyMatch("Prismatic Evolutions Booster", "Prismatic Evolutions Booster", idx)?.id, 3);
  assert.equal(fuzzyMatch("Gem Pack Vol. 1 Booster", "Gem Pack Vol. 1 Booster", idx), null);
  // Lo stesso tin in due gruppi TCGplayer e "1-Pack" = "Single Pack": trovati.
  const idx2 = fuzzyIndex([
    { id: 7, name: "V Powers Tin [Pikachu V]", group: "Miscellaneous Cards & Products" },
    { id: 8, name: "V Powers Tin [Pikachu V]", group: "SWSH: Promos" },
    { id: 9, name: "V Powers Tin [Eevee V]", group: "Miscellaneous Cards & Products" },
    { id: 10, name: "Darkness Ablaze Single Pack Blister [Hatenna]", group: "SWSH03: Darkness Ablaze" },
    { id: 11, name: "Code Card - Darkness Ablaze Single Pack Blister [Hatenna]", group: "SWSH03: Darkness Ablaze" },
  ]);
  assert.equal(fuzzyMatch("Pokémon Products V Powers Tins: Pikachu V Tin", "V Powers Tins: Pikachu V Tin", idx2)?.id, 7);
  assert.equal(fuzzyMatch("Darkness Ablaze Darkness Ablaze: Hatenna 1-Pack Blister", "Darkness Ablaze: Hatenna 1-Pack Blister", idx2)?.id, 10);
  // Numeri, anni e "pack" non obbligatori; il set di Cardmarket non deve essere nel gruppo TCGplayer.
  const idx3 = fuzzyIndex([
    { id: 20, name: "Lost Origin Booster Box Case", group: "SWSH11: Lost Origin" },
    { id: 21, name: "Stellar Crown Booster Pack", group: "SV07: Stellar Crown" },
    { id: 22, name: "Stellar Crown Sleeved Booster Pack", group: "SV07: Stellar Crown" },
    { id: 23, name: "Team Rocket Tin [Team Rocket's Nidoking ex]", group: "Miscellaneous Cards & Products" },
    { id: 24, name: "Team Rocket Tin [Team Rocket's Nidoking ex] (International Version)", group: "Miscellaneous Cards & Products" },
    { id: 25, name: "Pokemon Stacking Tins: Fighting-Fire-Darkness Display", group: "SWSH11: Lost Origin" },
  ]);
  assert.equal(fuzzyMatch("Lost Origin Lost Origin 6 Booster Box Case", "Lost Origin 6 Booster Box Case", idx3)?.id, 20);
  assert.equal(fuzzyMatch("Stellar Crown Stellar Crown Booster (6 Cards)", "Stellar Crown Booster (6 Cards)", idx3)?.id, 21);
  assert.equal(fuzzyMatch("Destined Rivals Team Rocket Tins: Team Rocket's Nidoking ex Tin (US Version)", "Team Rocket Tins: Team Rocket's Nidoking ex Tin (US Version)", idx3)?.id, 23);
  assert.equal(fuzzyMatch("Pokémon Products 2022 Fire, Fighting & Darkness Stacking Tin Display", "2022 Fire, Fighting & Darkness Stacking Tin Display", idx3)?.id, 25);
  // Parentesi che dicono il prodotto; set giapponese senza lingua su Cardmarket; ma un prodotto generico no.
  const idx4 = fuzzyIndex([
    { id: 30, name: "First Partner Pack (Johto)", group: "First Partner Pack" },
    { id: 31, name: "First Partner Pack (Kanto)", group: "First Partner Pack" },
    { id: 32, name: "Advent of Arceus Booster Pack", group: "DPt4: Advent of Arceus", lang: "ja" },
    { id: 33, name: "Thunderstorm Theme Deck", group: "Japanese Theme Decks", lang: "ja" },
  ]);
  assert.equal(fuzzyMatch("Pokémon Products First Partner Pack US Version (Johto)", "First Partner Pack US Version (Johto)", idx4)?.id, 30);
  assert.equal(fuzzyMatch("Advent of Arceus Advent of Arceus Booster", "Advent of Arceus Booster", idx4)?.id, 32);
  assert.equal(fuzzyMatch("Pokémon Products Thunderstorm Theme Deck", "Thunderstorm Theme Deck", idx4), null);
  // Prodotto giapponese: niente foto del prodotto inglese.
  assert.equal(fuzzyMatch("Romance Dawn Booster Box Display", "Romance Dawn Booster Box Display", idx, "ja"), null);
});

test("foto TCGplayer per la sola foto: regole più larghe, ma mai un altro prodotto", async () => {
  const { fuzzyIndex, fuzzyMatch } = await import("../src/sealed.js");
  const idx = fuzzyIndex([
    { id: 1, name: "Premium Gold: Return of the Bling Mini-Booster Pack", group: "Premium Gold: Return of the Bling" },
    { id: 2, name: "The Dark Side of Dimensions Movie Pack: Gold Edition Box", group: "The Dark Side of Dimensions Movie Pack: Gold Edition" },
    { id: 3, name: "The Dark Side of Dimensions Movie Pack: Secret Edition Pack", group: "The Dark Side of Dimensions Movie Pack: Secret Edition" },
    { id: 4, name: "Absolute Powerforce - Booster Pack [Unlimited Edition]", group: "Absolute Powerforce" },
  ]);
  const photo = (full, name, genericSet = true) => fuzzyMatch(full, name, idx, "en", false, { photo: true, genericSet })?.id ?? null;
  // Il numero è il prodotto: "Premium Pack 2022" non è "Premium Gold".
  assert.equal(photo("Premium Pack 2022 Booster", "Premium Pack 2022 Booster"), null);
  assert.equal(photo("Gold Pack 2016 Booster", "Gold Pack 2016 Booster"), null);
  // Una busta non ha la foto del box.
  assert.equal(photo("The Dark Side of Dimensions Movie Pack Gold Booster", "The Dark Side of Dimensions Movie Pack Gold Booster"), null);
  assert.equal(photo("The Dark Side of Dimensions Movie Pack Secret Edition Booster", "The Dark Side of Dimensions Movie Pack Secret Edition Booster"), 3);
  // La 1ª edizione ha la foto della unlimited.
  assert.equal(photo("Absolute Powerforce 2-Pack Set", "Absolute Powerforce 2-Pack Set", false), 4);
});

test("prodotto TCGplayer per l'andamento: contenuto senza scatola, campionati, volumi e casse", async () => {
  const { fuzzyIndex, fuzzyMatch } = await import("../src/sealed.js");
  const idx = fuzzyIndex([
    { id: 1, name: "Starter Deck 15: RED Edward.Newgate", group: "ST-15: Starter Deck 15 RED Edward.Newgate" },
    { id: 2, name: "Championship 2024 Top Player Pack", group: "One Piece Promotion Cards" },
    { id: 3, name: "CS 25-26 Top Player Pack", group: "One Piece Promotion Cards" },
    { id: 4, name: "DON!! Card (CS 2023 Celebration Pack)", group: "One Piece Promotion Cards" },
    { id: 5, name: "DON!! Card Pack Vol. 1", group: "One Piece Promotion Cards" },
    { id: 6, name: "Hidden Arsenal - Booster Box [Unlimited Edition]", group: "Hidden Arsenal" },
    { id: 7, name: "Hidden Arsenal 2 - Booster Box [1st Edition]", group: "Hidden Arsenal 2" },
    { id: 8, name: "Celebrations Elite Trainer Box Case", group: "Celebrations" },
    { id: 9, name: "Lost Origin Sleeved Booster Pack Case", group: "SWSH11: Lost Origin" },
    { id: 10, name: "McDonald's Japan Promo Booster (2025)", group: "M-P Promotional Cards", lang: "ja" },
    { id: 11, name: "Learn Together Deck Set", group: "One Piece Products" },
  ]);
  const tp = (full, name, lang = "en") => fuzzyMatch(full, name, idx, lang)?.id ?? null;
  // Il mazzo senza scatola non segue il prezzo del mazzo in scatola.
  assert.equal(tp("ST-15: Starter Deck Edward.Newgate Starter Deck: Edward.Newgate Deck Pack", "Starter Deck: Edward.Newgate Deck Pack"), null);
  // "CS 2024" = "Championship 2024"; il 2023 non è la busta del 2025-26.
  assert.equal(tp("One Piece Products CS 2024 Top Player Pack", "CS 2024 Top Player Pack"), 2);
  assert.equal(tp("One Piece Products CS 2023 Top Players Pack", "CS 2023 Top Players Pack"), null);
  // Le carte DON!! col nome della busta sono carte, non la busta; i DON!! Card Pack sì.
  assert.equal(tp("One Piece Products CS 2023 Celebration Pack", "CS 2023 Celebration Pack"), null);
  assert.equal(tp("One Piece Products DON!! Card Pack Vol.1", "DON!! Card Pack Vol.1"), 5);
  // Il volume conta: il prodotto senza numero è il primo della serie ("Deck Set 01" sì, "Hidden Arsenal 5" no).
  assert.equal(tp("Hidden Arsenal 2 Hidden Arsenal 2 Booster Box", "Hidden Arsenal 2 Booster Box"), 7);
  assert.equal(tp("Hidden Arsenal 5 Hidden Arsenal 5 Booster Box", "Hidden Arsenal 5 Booster Box"), null);
  assert.equal(tp("One Piece Products Learn Together Deck Set 01", "Learn Together Deck Set 01"), 11);
  // Quante confezioni ha una cassa non lo scrive TCGplayer; "Promo Pack" = "Promo Booster".
  assert.equal(tp("Celebrations Celebrations 10 Elite Trainer Box Case", "Celebrations 10 Elite Trainer Box Case"), 8);
  assert.equal(tp("Lost Origin Lost Origin 24 Sleeved Booster Case", "Lost Origin 24 Sleeved Booster Case"), 9);
  assert.equal(tp("M-P Promos McDonald's 2025 Japan Promo Pack", "McDonald's 2025 Japan Promo Pack", "ja"), 10);
});

test("foto dai sigillati CardTrader non collegati a Cardmarket, prima di TCGplayer", async () => {
  const { data, log } = buildSealed({
    products: [
      { idProduct: 900001, name: "CBB7C: Gem Pack Vol. 7 Booster Box (Simplified Chinese)", categoryName: "Pokémon Display", idExpansion: 7000 },
      { idProduct: 900002, name: "Romance Dawn Booster Box", categoryName: "Pokémon Display", idExpansion: 7001 },
    ],
    guide: { priceGuides: [] },
    cmToCtExp: new Map(), ctExpNames: new Map([[50, "Gem Pack Vol. 7"], [51, "Romance Dawn"]]), ctExpLangs: new Map([[50, "zh-CN"]]),
    ctProducts: new Map(),
    ctUnlinked: [
      { bp: 1, name: "Gem Pack Vol. 7 Booster Box", img: "/gem.jpg", lang: "zh-CN", ctExp: 50 },
      { bp: 2, name: "Booster Box", img: "/rd.jpg", lang: "en", ctExp: 51 },
    ],
    tpProducts: [{ id: 9, name: "Romance Dawn Booster Box", group: "Romance Dawn", lang: "en" }],
  });
  const img = Object.fromEntries(data.p.map((p) => [p.id, p.img]));
  assert.equal(img[900001], "/gem.jpg");
  assert.equal(img[900002], "/rd.jpg"); // CardTrader prima di TCGplayer
  assert.ok(log.some((l) => l.includes("Foto CardTrader per nome")));
});

test("prodotto TCGplayer di ogni sigillato, per l'andamento della collezione (tp = [prodotto, gruppo])", async () => {
  const { addSealedTcgplayer } = await import("../src/sealed.js");
  // Prodotti reali del catalogo TCGplayer (gruppo 23237 = SV: Scarlet & Violet 151; 23286 = SV08.5 Prismatic).
  const tp = [
    { id: "503313", name: "151 Elite Trainer Box", group: "SV: Scarlet & Violet 151", groupId: 23237, lang: "en" },
    { id: "501999", name: "151 Pokemon Center Elite Trainer Box (Exclusive)", group: "SV: Scarlet & Violet 151", groupId: 23237, lang: "en" },
    { id: "593355", name: "Prismatic Evolutions Elite Trainer Box", group: "SV: Prismatic Evolutions", groupId: 23821, lang: "en" },
    { id: "9", name: "Pokemon Card 151 Booster Box", group: "SV2a: Pokemon Card 151", groupId: 23599, lang: "ja" },
    // Senza gruppo: non si usa.
    { id: "10", name: "Paldea Evolved Elite Trainer Box", group: "SV02", lang: "en" },
  ];
  const exp = { 5402: "151", 6000: "Prismatic Evolutions", 7000: "Paldea Evolved", 7001: "Pokemon Card 151" };
  const out = [
    { id: 1, n: "151 Elite Trainer Box", e: 5402 },
    { id: 2, n: "Elite Trainer Box", e: 6000 },
    { id: 3, n: "Paldea Evolved Elite Trainer Box", e: 7000 },
    { id: 4, n: "Pokemon Card 151 Booster Box", e: 7001, l: "ja" },
    // Il box giapponese non è il prodotto inglese.
    { id: 5, n: "Prismatic Evolutions Elite Trainer Box", e: 6000, l: "ja" },
  ];
  assert.equal(addSealedTcgplayer(out, tp, exp), 3);
  assert.deepEqual(out.map((p) => p.tp ?? null), [[503313, 23237], [593355, 23821], null, [9, 23599], null]);
});

test("prodotto TCGplayer dei sigillati: stessa confezione e un prodotto a un solo sigillato (riverifica del 19 novembre 2026)", async () => {
  const { addSealedTcgplayer, linkMarks, uniqueSealedLinks } = await import("../src/sealed.js");
  // Nomi veri dei cataloghi del 19 novembre 2026 (Cardmarket) e di TCGplayer (tcgcsv).
  assert.equal(linkMarks("Celestial Storm: Empty Elite Trainer Box"), "empty");
  assert.equal(linkMarks("Team Up Booster Box (18 Boosters)"), "half");
  assert.equal(linkMarks("Chaos Impact Booster Box (18 Booster)"), "half");
  assert.equal(linkMarks("Unleashed Booster (5 Cards)"), "cards:5");
  assert.equal(linkMarks("Wild Survivors (12 Booster Boxes)"), "case");
  assert.equal(linkMarks("Romance Dawn Booster Box Case (12x Booster Box)"), "case");
  assert.equal(linkMarks("Detective Pikachu: Charizard GX Special Case File"), "case");
  assert.equal(linkMarks("Unleashed Booster"), "");
  const tp = [
    { id: "451613", name: "Celestial Storm Elite Trainer Box", group: "SM Celestial Storm", groupId: 2278, lang: "en" },
    { id: "181434", name: "Team Up Booster Box", group: "SM Team Up", groupId: 2377, lang: "en" },
    { id: "83419", name: "Unleashed Booster Pack", group: "HGSS Unleashed", groupId: 1399, lang: "en" },
    { id: "810410", name: "Azure Legends Tins: Dialga ex Tin", group: "Miscellaneous Cards & Products", groupId: 1527, lang: "en" },
  ];
  const exp = { 1: "Celestial Storm", 2: "Team Up", 3: "Unleashed", 8: "Azure Legends" };
  const out = [
    { id: 451624, n: "Celestial Storm: Empty Elite Trainer Box", e: 1 },
    { id: 451613, n: "Celestial Storm Elite Trainer Box", e: 1 },
    { id: 562367, n: "Team Up Booster Box (18 Boosters)", e: 2 },
    { id: 271852, n: "Unleashed Booster", e: 3 },
    { id: 562441, n: "Unleashed Booster (5 Cards)", e: 3 },
    // Stesso nome fuori dalle parentesi: tutti e due tengono il collegamento, come prima.
    { id: 810410, n: "Azure Legends Tins: Dialga ex Tin", e: 8 },
    { id: 810411, n: "Azure Legends Tins: Dialga ex Tin (US Version)", e: 8 },
  ];
  const log = [];
  assert.equal(addSealedTcgplayer(out, tp, exp, null, log), 4);
  assert.deepEqual(Object.fromEntries(out.map((p) => [p.id, p.tp?.[0] ?? null])), {
    451624: null, 451613: 451613, // la confezione vuota non segue l'ETB pieno
    562367: null, // il mezzo box non è il box intero
    271852: 83419, 562441: null, // la busta da 5 carte non è la busta normale
    810410: 810410, 810411: 810410,
  });
  assert.ok(log.some((l) => l.includes("1 senza, perché quello con lo stesso nome è un'altra confezione")), log.join("\n"));

  // Più sigillati collegati allo stesso prodotto (collegamenti dei cataloghi pubblicati il 19 novembre 2026).
  const names = new Map([
    ["84000", { name: "FireRed & LeafGreen Theme Deck - \"LeafGreen\" [Ivysaur]" }],
    ["547546", { name: "First Partner Pack (Galar)" }],
    ["90001", { name: "Double Crisis: Team Magma Blister" }],
    ["763463", { name: "Holon Phantoms Booster Box" }],
  ]);
  const shared = [
    { id: 286523, n: "EX FireRed & LeafGreen: LeafGreen Theme Deck", e: 4, tp: [84000, 1] },
    { id: 286522, n: "EX FireRed & LeafGreen: FireRed Theme Deck", e: 4, tp: [84000, 1] },
    { id: 547551, n: "First Partner Pack US Version (Galar)", e: 5, tp: [547546, 1] },
    { id: 547552, n: "First Partner Pack EU Version (Galar)", e: 5, tp: [547546, 1] },
    { id: 586000, n: "Double Crisis: Team Magma 3-Pack Blister", e: 6, tp: [90001, 1] },
    { id: 586001, n: "Double Crisis: Team Magma 4-Pack Blister", e: 6, tp: [90001, 1] },
    { id: 271915, n: "EX Holon Phantoms Booster Box", e: 7, tp: [763463, 1] },
    { id: 763463, n: "Holon Phantom Booster Box", e: 9000, tp: [763463, 1] },
  ];
  const sharedExp = { 4: "EX FireRed & LeafGreen", 5: "Pokémon Products", 6: "Double Crisis", 7: "EX Holon Phantoms" };
  assert.equal(uniqueSealedLinks(shared, names, sharedExp), 5);
  assert.deepEqual(shared.filter((p) => p.tp).map((p) => p.id), [
    286523, // il mazzo LeafGreen, non quello FireRed
    547551, // TCGplayer è il mercato americano: la versione US
    // 3 o 4 buste? Non si sa: nessuno dei due blister Double Crisis
    271915, // il prodotto senza espansione nel catalogo cede a quello col set
  ]);
});

test("Lorcana: i pacchetti promo «Memories of the Story» sono giapponesi anche senza la lingua nel nome", async () => {
  const { LORCANA_SEALED_TYPES } = await import("../src/sealed.js");
  // Nomi e id reali di Cardmarket; CardTrader collega il Vol.1 a un blueprint con lingua inglese.
  const { data } = buildSealed({
    products: [
      { idProduct: 864938, name: "Fabled: Memories of the Story Special Promotion Pack Vol.1", categoryName: "Lorcana Booster", idExpansion: 6170, dateAdded: "2026-01-06" },
      { idProduct: 874545, name: "Fabled: Memories of the Story Special Promotion Pack Vol.2", categoryName: "Lorcana Booster", idExpansion: 6170, dateAdded: "2026-02-27" },
      { idProduct: 868429, name: "Fabled Participation Booster", categoryName: "Lorcana Booster", idExpansion: 6170, dateAdded: "2026-01-26" },
    ],
    guide: { priceGuides: [] },
    cmToCtExp: new Map([[864938, 4197], [868429, 4197]]),
    ctExpNames: new Map([[4197, "Fabled"]]),
    ctProducts: new Map([[864938, { bp: 365506, img: null, lang: "en" }], [868429, { bp: 372427, img: null, lang: "en" }]]),
    ctExpLangs: new Map([[4197, "en"]]),
    ctPrices: {},
    types: LORCANA_SEALED_TYPES,
    westernLang: "en",
  });
  assert.deepEqual(data.p.map((p) => [p.id, p.l]), [[864938, "ja"], [874545, "ja"], [868429, "en"]]);
});

// ---------------------------------------------------------------- errori sicuri della verifica del 17 novembre 2026

test("tendenza Cardmarket segnaposto o sotto 1 € col minimo dieci volte più su: non è una tendenza", async () => {
  const { saneTrend, YUGIOH_SEALED_TYPES } = await import("../src/sealed.js");
  assert.equal(saneTrend(0.02, 40000), null); // Mega Charizard X Poncho-wearing Pikachu Special Box
  assert.equal(saneTrend(0.02, undefined), null); // EX Team Rocket Returns Booster Box
  assert.equal(saneTrend(0.64, 14), null); // Legendary Dragons of Atlantis Deck Card Pack
  assert.equal(saneTrend(0.08, 0.8), null); // Dragon Ball «Event Pack 12»
  assert.equal(saneTrend(0.28, 1.1), 0.28); // tin vuoto: costa davvero centesimi
  assert.equal(saneTrend(0.34, 0.02), 0.34); // puzzle di Lorcana
  assert.equal(saneTrend(2239.24, 100000), 2239.24); // sopra 1 € il minimo (anche di un venditore solo) non decide
  assert.equal(saneTrend(undefined, 10), null);
  // Nel catalogo: senza la tendenza resta il minimo; con le offerte CardTrader il prodotto ha comunque un prezzo.
  const { data, log } = buildSealed({
    products: [
      { idProduct: 254476, name: "Magician's Force Booster Box", categoryName: "Yugioh Display", idExpansion: 1042, dateAdded: "2007-01-01" },
      { idProduct: 254486, name: "Shadow of Infinity Booster Box", categoryName: "Yugioh Display", idExpansion: 1052, dateAdded: "2007-01-01" },
      { idProduct: 254469, name: "Metal Raiders Booster Box", categoryName: "Yugioh Display", idExpansion: 1035, dateAdded: "2007-01-01" },
    ],
    guide: { priceGuides: [
      { idProduct: 254476, trend: 0.02, low: 12000 },
      { idProduct: 254486, trend: 0.02, low: 2990 },
      { idProduct: 254469, trend: 499.29, low: 465 },
    ] },
    cmToCtExp: new Map(), ctExpNames: new Map(), ctProducts: new Map(),
    ctPrices: { en: new Map([[254486, [3100.64, 2]]]) },
    types: YUGIOH_SEALED_TYPES, westernLang: "en",
  });
  assert.deepEqual(data.p.map((p) => p.cm), [{ low: 12000 }, { low: 2990 }, { trend: 499.29, low: 465 }]);
  // Senza tendenza le offerte non passano dal filtro "oltre il triplo della tendenza": restano.
  assert.deepEqual(data.p[1].ct, { en: [3100.64, 2] });
  assert.ok(log.some((l) => l.startsWith("Tendenze Cardmarket non credibili") && l.endsWith(": 2")));
});

test("Yu-Gi-Oh! (OCG) è giapponese", async () => {
  const { YUGIOH_SEALED_TYPES } = await import("../src/sealed.js");
  const { data } = buildSealed({
    products: [
      { idProduct: 608385, name: "Strike of Neos (OCG) Booster", categoryName: "Yugioh Booster", idExpansion: 4834, dateAdded: "2022-02-07" },
      { idProduct: 607064, name: "Ignition Assault (OCG) Booster", categoryName: "Yugioh Booster", idExpansion: 4570, dateAdded: "2022-01-28" },
      { idProduct: 803859, name: "Legacy of Darkness (Korean) Booster", categoryName: "Yugioh Booster", idExpansion: 1, dateAdded: "2025-01-01" },
      { idProduct: 254469, name: "Metal Raiders Booster Box", categoryName: "Yugioh Display", idExpansion: 1035, dateAdded: "2007-01-01" },
    ],
    guide: { priceGuides: [] },
    cmToCtExp: new Map(), ctExpNames: new Map(), ctProducts: new Map(),
    types: YUGIOH_SEALED_TYPES, westernLang: "en",
  });
  assert.deepEqual(data.p.map((p) => p.l), ["ja", "ja", "ko", "en"]);
});

test("lingua dei sigillati solo dal catalogo, mai dalle offerte (30 novembre 2026)", async () => {
  const { buildSealed, asianSetLangs, setLangOf } = await import("../src/sealed.js");
  // Nomi veri: "names" di asia.json e set TCGdex inglesi del 30 novembre 2026.
  const sets = asianSetLangs(
    { ja: { "VMAX Climax": "S8b", "25th Anniversary Collection": "S8a", "The Glory of Team Rocket": "SV10", "Pokémon GO": "S10b" },
      ko: { "VMAX Climax": "S8b", "Collection Moon": "SM1M" } },
    ["Pokémon GO", "Celebrations", "151"],
  );
  assert.equal(sets.get("vmax climax"), "ja"); // giapponese prima del coreano
  assert.equal(sets.get("collection moon"), "ko");
  assert.equal(sets.has("go"), false); // "Pokémon GO" è anche un set inglese: non dice la lingua
  assert.equal(setLangOf(sets, "", "VMAX Climax Booster Box"), "ja");
  assert.equal(setLangOf(sets, "Pokémon Products", "VMAX Climax"), "ja");
  assert.equal(setLangOf(sets, "", "VMAX Climaxes Booster"), null); // solo il nome intero del set
  const offers = (lang, n) => new Map([[576800, [199.64, n]], [576801, [16.1, n]], [730464, [15.63, n]], [1, [80, n]], [2, [10, n]]]);
  const run = (ctPrices) => buildSealed({
    products: [
      // Blueprint CardTrader con l'inglese predefinito, espansione Cardmarket senza nome: il set lo dice giapponese.
      { idProduct: 576800, name: "VMAX Climax Booster Box", categoryName: "Pokémon Display", idExpansion: 4390 },
      // Nessuna offerta, nessun blueprint: giapponese lo stesso (il catalogo, non chi vende).
      { idProduct: 576801, name: "VMAX Climax Booster", categoryName: "Pokémon Booster", idExpansion: 4390 },
      // Occidentale (set inglese): resta occidentale anche con sole offerte giapponesi.
      { idProduct: 730464, name: "151 Booster Bundle", categoryName: "Pokémon Display", idExpansion: 5402 },
      // "JP" è il nome del mazzo, tra virgolette.
      { idProduct: 1, name: 'WCD 2025: Yuya Okita ""JP Raging Bolt""', categoryName: "Pokémon Theme Decks", idExpansion: 6454 },
      // Giapponese dal nome: resta giapponese anche con sole offerte inglesi.
      { idProduct: 2, name: "Black Bolt JP Booster Box", categoryName: "Pokémon Display", idExpansion: 6200 },
    ],
    guide: { priceGuides: [] },
    cmToCtExp: new Map([[576800, 2917]]), ctExpNames: new Map([[2917, "VMAX Climax"]]),
    ctProducts: new Map([[576800, { bp: 201602, img: null, lang: "en" }]]), ctExpLangs: new Map([[2917, "en"]]),
    ctPrices, asianSets: sets,
  }).data.p.map((p) => [p.id, p.l]);
  const expected = [[576800, "ja"], [576801, "ja"], [730464, undefined], [1, undefined], [2, "ja"]];
  assert.deepEqual(run({}), expected);
  assert.deepEqual(run({ ja: offers("ja", 9) }), expected);
  assert.deepEqual(run({ en: offers("en", 20) }), expected);
  // One Piece: un prodotto dato per giapponese da CardTrader resta giapponese anche con 20 offerte inglesi; uno inglese resta
  // inglese con 9 offerte giapponesi.
  const op = buildSealed({
    products: [
      { idProduct: 869914, name: "One Piece Base Shop Limited Card Collection Vol.1", categoryName: "One Piece Promo Products", idExpansion: 5244 },
      { idProduct: 901327, name: "Round1 Promotion Pack", categoryName: "One Piece Promo Products", idExpansion: 5244 },
    ],
    guide: { priceGuides: [] }, types: (await import("../src/sealed.js")).ONE_PIECE_SEALED_TYPES, westernLang: "en",
    cmToCtExp: new Map(), ctExpNames: new Map(),
    ctProducts: new Map([[869914, { bp: 1, lang: "jp" }], [901327, { bp: 2, lang: "en" }]]), ctExpLangs: new Map(),
    ctPrices: { en: new Map([[869914, [25.3, 20]]]), ja: new Map([[901327, [35.52, 9]]]) },
  });
  assert.deepEqual(op.data.p.map((p) => [p.id, p.l]), [[869914, "ja"], [901327, "en"]]);
  assert.ok(!op.log.some((l) => l.includes("dalle offerte")));
});

test("doppioni dei sigillati: mai decisi dal prezzo, solo col nome intero e il catalogo (30 novembre 2026)", async () => {
  const { buildSealed, cardmarketTwins, DRAGON_BALL_SEALED_TYPES } = await import("../src/sealed.js");
  // Prodotti veri: box intero e box da 18 buste, busta da 5 carte, versione US, due prodotti col nome uguale di cui uno
  // collegato a CardTrader (Battle Styles: Golisopod Stage 1 Blister, 585733 e 585743).
  const products = [
    { idProduct: 562369, name: "Steam Siege Booster Box (18 Boosters)", categoryName: "Pokémon Display", idExpansion: 1716 },
    { idProduct: 300001, name: "Steam Siege Booster Box", categoryName: "Pokémon Display", idExpansion: 1716 },
    { idProduct: 585733, name: "Battle Styles: Golisopod Stage 1 Blister", categoryName: "Pokémon Blisters", idExpansion: 3675 },
    { idProduct: 585743, name: "Battle Styles: Golisopod Stage 1 Blister", categoryName: "Pokémon Blisters", idExpansion: 3675 },
    { idProduct: 897941, name: "Glaceon VSTAR Special Collection (US Version)", categoryName: "Pokémon Box Set", idExpansion: 1645 },
    { idProduct: 897940, name: "Glaceon VSTAR Special Collection", categoryName: "Pokémon Box Set", idExpansion: 1645 },
  ];
  const { data, log } = buildSealed({
    products,
    // Solo il box intero ha la tendenza: il box da 18 buste resta lo stesso.
    guide: { priceGuides: [{ idProduct: 300001, trend: 300 }, { idProduct: 897940, trend: 40 }] },
    cmToCtExp: new Map(), ctExpNames: new Map(), ctExpLangs: new Map(),
    ctProducts: new Map([[585733, { bp: 311092, img: "/g.jpg", lang: "en" }]]),
  });
  // Tutti: anche i due Golisopod col nome intero uguale (il catalogo non dice quale è il vero), segnalati nel registro.
  assert.deepEqual(data.p.map((p) => p.id), [562369, 300001, 585733, 585743, 897941, 897940]);
  assert.ok(log.some((l) => l.includes("Battle Styles: Golisopod Stage 1 Blister: 585733, 585743")));
  // Stesso nome intero ma espansioni diverse: non sono nemmeno segnalati.
  assert.equal(cardmarketTwins([{ id: 1, n: "Alolan Raichu Box", e: 1 }, { id: 2, n: "Alolan Raichu Box", e: 2 }]).length, 0);
  // Dragon Ball: i box "(Version Française)" esistono in francese, non sono doppioni dell'inglese.
  const db = buildSealed({
    products: [
      { idProduct: 384627, name: "Assault of the Saiyans Booster Box (Version Française)", categoryName: "Dragon Ball Super Booster Boxes", idExpansion: 2508 },
      { idProduct: 384600, name: "Assault of the Saiyans Booster Box", categoryName: "Dragon Ball Super Booster Boxes", idExpansion: 2508 },
    ],
    guide: { priceGuides: [{ idProduct: 384600, trend: 90 }] }, types: DRAGON_BALL_SEALED_TYPES, westernLang: "en",
    cmToCtExp: new Map(), ctExpNames: new Map(), ctProducts: new Map(), ctExpLangs: new Map(),
  });
  assert.deepEqual(db.data.p.map((p) => [p.id, p.l]), [[384627, "fr"], [384600, "en"]]);
});

test("prodotti solo su CardTrader con la tendenza del listino Cardmarket (riverifica del 19 novembre 2026)", async () => {
  const { buildSealed } = await import("../src/sealed.js");
  // Casi veri: carte giganti e il set di carte d'oro di Crown Zenith, che CardTrader collega a prodotti Cardmarket fuori
  // dall'elenco dei sigillati. Il listino del 19 novembre 2026 aveva la tendenza; prima il catalogo li scriveva con cm: null.
  const { data, log } = buildSealed({
    products: [],
    guide: { priceGuides: [
      { idProduct: 703215, trend: 1034.02 },
      { idProduct: 572025, trend: 849.99 },
      { idProduct: 362871, trend: 647.8, low: 600 },
      // Segnaposto: la tendenza resta fuori anche qui.
      { idProduct: 575126, trend: 0.02, low: 40000 },
      // Offerte lontanissime dalla tendenza: fuori come per i prodotti Cardmarket.
      { idProduct: 288724, trend: 25 },
    ] },
    cmToCtExp: new Map(), ctExpLangs: new Map(),
    ctExpNames: new Map([[3171, "Crown Zenith"], [2101, "BW Promos"], [1487, "Legendary Collection"], [1469, "Pokémon Products"]]),
    ctProducts: new Map([
      [703215, { bp: 241639, img: null, lang: "en", name: "Crown Zenith: Gold Dialga, Palkia, Giratina & Arceus", ctExp: 3171 }],
      [572025, { bp: 244325, img: null, lang: "jp", name: "Mewtwo EX", ctExp: 2101 }],
      [362871, { bp: 228446, img: null, lang: "en", name: "Charizard", ctExp: 1487 }],
      [575126, { bp: 5, img: null, lang: "en", name: "Mega Charizard X Poncho-wearing Pikachu Special Box", ctExp: 1469 }],
      [288724, { bp: 6, img: null, lang: "en", name: "Ho-Oh Coin (Neo Summer Road)", ctExp: 1469 }],
    ]),
    ctPrices: { it: new Map([[703215, [1700.64, 1]]]), en: new Map([[288724, [250, 3]]]) },
  });
  const by = Object.fromEntries(data.p.map((p) => [p.id, p]));
  assert.deepEqual(by[703215].cm, { trend: 1034.02 });
  assert.deepEqual(by[703215].ct, { it: [1700.64, 1] }); // sotto il triplo della tendenza: resta
  assert.deepEqual(by[572025].cm, { trend: 849.99 });
  assert.equal(by[572025].l, "ja"); // la lingua del prodotto resta quella di CardTrader
  assert.deepEqual(by[362871].cm, { trend: 647.8, low: 600 });
  assert.deepEqual(by[575126].cm, { low: 40000 }); // tendenza segnaposto tolta
  assert.deepEqual(by[288724].cm, { trend: 25 });
  assert.deepEqual(by[288724].ct, {}); // 250 € contro una tendenza di 25 €: fuori mercato
  assert.ok(log.some((l) => l.includes("Sigillati solo su CardTrader: 5") && l.includes("4 con la tendenza del listino")), log.join("\n"));
  assert.ok(log.some((l) => l.includes("scartate: 1")), log.join("\n"));
});

test("un box non vale meno di una sua busta: la tendenza smentita dal suo minimo non si usa (riverifica del 19 novembre 2026)", async () => {
  const { boxBelowBooster } = await import("../src/sealed.js");
  // Listino Cardmarket del 19 novembre 2026.
  const out = [
    { id: 271911, n: "EX Dragon Frontiers Booster Box", t: "display", cm: { trend: 40 } },
    { id: 271843, n: "EX Dragon Frontiers Booster", t: "booster", cm: { trend: 1697.26, low: 1979.99 } },
    { id: 858380, n: "MEGA Dream ex Booster Box", t: "display", l: "ja", cm: { trend: 79.03, low: 67.5 } },
    { id: 858381, n: "MEGA Dream ex Booster", t: "booster", l: "ja", cm: { trend: 80.7, low: 4.99 } },
    // Nessuna delle due vicina al suo minimo: nessuna delle due tendenze (EX Deoxys).
    { id: 271909, n: "EX Deoxys Booster Box", t: "display", cm: { trend: 1468.22 } },
    { id: 271841, n: "EX Deoxys Booster", t: "booster", cm: { trend: 1473.32, low: 499.95 } },
    // Busta sotto il box: niente da fare. Mezzo box tra parentesi: non è la coppia.
    { id: 271910, n: "Team Up Booster Box", t: "display", cm: { trend: 500, low: 480 } },
    { id: 271842, n: "Team Up Booster", t: "booster", cm: { trend: 20, low: 15 } },
    { id: 562367, n: "Team Up Booster Box (18 Boosters)", t: "display", cm: { trend: 10 } },
    // Stesso nome in un'altra lingua: un'altra coppia.
    { id: 900001, n: "MEGA Dream ex Booster Box", t: "display", cm: { trend: 50, low: 45 } },
  ];
  const dropped = boxBelowBooster(out).map((d) => d.id).sort();
  assert.deepEqual(dropped, [271841, 271909, 271911, 858381]);
  const trend = Object.fromEntries(out.map((p) => [p.id, p.cm.trend ?? null]));
  assert.equal(trend[271843], 1697.26);
  assert.equal(trend[858380], 79.03);
  assert.equal(trend[562367], 10);
  assert.equal(trend[900001], 50);
});

test("sigillati senza fonte: Gengar High-Class Deck, codici regionali Yu-Gi-Oh!, accessori col nome di un set (1 dicembre 2026)", async () => {
  const { buildSealed, asianSetLangs, yugiohRegionLang, isAccessory, YUGIOH_SEALED_TYPES } = await import("../src/sealed.js");
  // Gengar VMAX High-Class Deck: tabella fissa col gemello Inteleon come prova, senza offerte e senza set asiatico.
  const poke = buildSealed({
    products: [
      { idProduct: 564169, name: "Gengar VMAX High-Class Deck", categoryName: "Pokémon Theme Decks", idExpansion: 4300 },
      { idProduct: 564168, name: "Inteleon VMAX High-Class Deck", categoryName: "Pokémon Theme Decks", idExpansion: 4301 },
      // Accessori col nome di un set giapponese («Ultra Sun») in un'espansione di Cardmarket: il nome del set non basta.
      { idProduct: 575187, name: "Ultra Sun & Ultra Moon Sleeves", categoryName: "Pokémon Theme Decks", idExpansion: 5001 },
      // Un prodotto vero dello stesso set resta giapponese.
      { idProduct: 3, name: "Ultra Sun Booster Box", categoryName: "Pokémon Display", idExpansion: 5002 },
    ],
    guide: { priceGuides: [] },
    cmToCtExp: new Map(), ctExpNames: new Map(), ctProducts: new Map([[564168, { bp: 1, lang: "jp" }]]), ctExpLangs: new Map(),
    asianSets: asianSetLangs({ ja: { "Ultra Sun": "SM5S", "Scarlet & Violet Products": "SVP" } }, []),
    types: { "Pokémon Theme Decks": "deck", "Pokémon Display": "box" },
  });
  const by = Object.fromEntries(poke.data.p.map((p) => [p.id, p.l]));
  assert.equal(by[564169], "ja");
  assert.equal(by[564168], "ja");
  assert.equal(by[575187], undefined);
  assert.equal(by[3], "ja");
  assert.equal(isAccessory("Ultra Sun & Ultra Moon Sleeves"), true);
  assert.equal(isAccessory("Eevee & Friends Gift Box Playmat Case"), true);
  assert.equal(isAccessory("Ultra Sun Booster Box"), false);
  // Un nome generico («… Products») non è un set giapponese.
  assert.equal(asianSetLangs({ ja: { "Scarlet & Violet Products": "SVP" } }, []).size, 0);
  // Yu-Gi-Oh!: il codice tra parentesi dice la lingua (prefissi regionali di Yugipedia).
  const want = { "Spell Ruler (SDH) Booster": "es", "Spell Ruler (SDM) Booster Box": "it", "Pharaoh's Servant (SDP) Booster Box": "fr", "Pharaoh's Servant (SDF) Booster Box": "it", "Labyrinth of Nightmare (LDC) Booster Box": "fr", "Labyrinth of Nightmare (LDI) Booster Box": "it", "Starter Deck: Yugi (DIY)": "pt", "Starter Deck: Kaiba (DIK)": "pt" };
  for (const [name, lang] of Object.entries(want)) assert.equal(yugiohRegionLang(name), lang, name);
  assert.equal(yugiohRegionLang("Metal Raiders (US Version) Booster"), null);
  const yg = buildSealed({
    products: Object.keys(want).map((name, i) => ({ idProduct: 1000 + i, name, categoryName: Object.keys(YUGIOH_SEALED_TYPES)[0], idExpansion: 9000 + i })),
    guide: { priceGuides: [] }, cmToCtExp: new Map(), ctExpNames: new Map(), ctProducts: new Map(), ctExpLangs: new Map(),
    types: YUGIOH_SEALED_TYPES, westernLang: "en",
  });
  assert.deepEqual(yg.data.p.map((p) => p.l), Object.values(want));
});

// Correzioni della verifica del 28 dicembre 2026: nomi, prezzi e foto veri dei cataloghi di quel giorno (Cardmarket, CardTrader,
// TCGplayer da tcgcsv).
test("prezzo TCGplayer: il mezzo box non prende quello del box intero, la carta gigante non quello della carta normale", async () => {
  const { addTcgplayerPrices, buildSealed } = await import("../src/sealed.js");
  const tp = [
    { id: "91601", name: "XY Booster Box", group: "XY Base Set", groupId: 1387, eur: 9817.66, lang: "en" },
    { id: "624681", name: "Destined Rivals Half Booster Box", group: "SV10: Destined Rivals", groupId: 24269, eur: 304.66, lang: "en" },
    { id: "624680", name: "Destined Rivals Booster Box", group: "SV10: Destined Rivals", groupId: 24269, eur: 600, lang: "en" },
    { id: "575610", name: "Mewtwo", group: "Expansion Pack", groupId: 23721, eur: 101.6, lang: "ja" },
    { id: "87355", name: "Metal Energy (Basic)", group: "Kalos Starter Set", groupId: 1522, eur: 0.94, lang: "en" },
    { id: "759994", name: "Mabosstiff ex Showcase", group: "Miscellaneous Cards & Products", groupId: 1528, eur: 21.22, lang: "en" },
  ];
  const exp = { 1: "XY", 2: "Destined Rivals", 3: "BW Promos", 4: "SM Black Star Promos", 5: "Scarlet & Violet Products" };
  const out = [
    { id: 562378, n: "XY Booster Box (18 Boosters)", t: "display", e: 1, cm: { low: 1200, tcgplayer: 9817.66 }, ct: {} },
    { id: 818575, n: "Destined Rivals Booster Box (18 Boosters)", t: "display", e: 2, cm: null, ct: {} },
    { id: 572021, n: "Mewtwo", t: "box", e: 3, l: "ja", j: 1, cm: { low: 1900 }, ct: {} },
    { id: 362909, n: "Metal Energy", t: "box", e: 4, j: 1, cm: null, ct: {} },
    { id: 759994, n: "Mabosstiff ex Showcase", t: "box", e: 5, cm: null, ct: {} },
  ];
  assert.equal(addTcgplayerPrices(out, tp, exp), 2);
  assert.deepEqual(out.map((p) => p.cm?.tcgplayer), [undefined, 304.66, undefined, undefined, 21.22]);
  assert.deepEqual(out[0].cm, { low: 1200 }); // il minimo resta
  // Il job: la carta singola si riconosce dal catalogo Cardmarket delle carte singole ("j"), la gigante dalla foto CardTrader.
  const built = buildSealed({
    products: [], singles: [{ idProduct: 572021, name: "Mewtwo", idExpansion: 9 }, { idProduct: 580161, name: "Pikachu", idExpansion: 9 }],
    guide: { priceGuides: [] }, cmToCtExp: new Map(), ctExpNames: new Map([[7, "BW Promos"]]), ctExpLangs: new Map([[7, "jp"]]),
    ctProducts: new Map([
      [572021, { bp: 244323, name: "Mewtwo", ctExp: 7, img: "/uploads/blueprints/image/244323/show_mewtwo-jumbo-oversized-bw-promos.jpg" }],
      [580161, { bp: 171624, name: "Pikachu", ctExp: 7, img: "/uploads/blueprints/image/171624/show_pikachu-gold-metal-celebrations.jpg" }],
      [290773, { bp: 104848, name: "Charmander Coin", ctExp: 7, img: null }],
    ]),
    tpProducts: tp,
  }).data.p;
  assert.deepEqual(built.map((p) => [p.id, p.j, p.cm?.tcgplayer]), [[572021, 1, undefined], [580161, 0, undefined], [290773, undefined, undefined]]);
});

test("prodotto TCGplayer dei sigillati: tiratura, numero di buste, set e carte giganti", async () => {
  const { addSealedTcgplayer, packCount, linkMarks, productKind } = await import("../src/sealed.js");
  assert.equal(packCount("Trick or Trade 2024 BOOster Bundle (80 Packs)"), 80);
  assert.equal(packCount("Trick or Trade BOOster Bundle 2024 (35 mini packs)"), 35);
  assert.equal(packCount("Trick or Trade BOOster Bundle (40 ct)"), 40);
  assert.equal(packCount("25th Anniversary Rarity Collection II Booster Box (US Version - 18 Packs)"), 18);
  assert.equal(packCount("Lost Origin 24 Sleeved Booster Case"), 24);
  assert.equal(packCount("The Duelist Genesis 2-Pack Set"), 2);
  assert.equal(packCount("Team Up Booster Box (18 Boosters)"), null); // il mezzo box è un segno a parte
  assert.equal(packCount("Unleashed Booster (5 Cards)"), null);
  assert.equal(packCount("Romance Dawn Booster Box Case (12x Booster Box)"), null);
  assert.equal(linkMarks("Retro Pack Box (4-Pack)", "Retro Pack (2020 Date Reprint)"), "reprint");
  assert.equal(linkMarks("2010 Collectors Tin: Wave 1 - Majestic Red Dragon"), ""); // le ondate dei tin non sono tirature
  assert.equal(productKind("Trick or Trade BOOster Bundle 2023 - Mini Booster Pack"), "booster");

  const link = (out, tp, exp, western = null) => {
    addSealedTcgplayer(out, tp, exp, western);
    return Object.fromEntries(out.map((p) => [p.id, p.tp?.[0] ?? null]));
  };
  // Trick or Trade: ogni misura col suo numero di buste, il bundle senza numero con quella che resta, mai la bustina.
  const G = "Trick or Trade BOOster Bundle 2024";
  const trick = [["579930", `${G} - Mini Booster Pack`], ["558713", `${G} (35 mini packs)`], ["566954", `${G} (80 mini packs)`], ["591211", `${G} (120 ct)`], ["558714", `${G} Case`]]
    .map(([id, name]) => ({ id, name, group: G, groupId: 23561, lang: "en" }));
  assert.deepEqual(link([
    { id: 775964, n: "Trick or Trade 2024 BOOster Bundle", t: "display", e: 1 },
    { id: 789486, n: "Trick or Trade 2024 BOOster Bundle (80 Packs)", t: "display", e: 1 },
    { id: 793692, n: "Trick or Trade 2024 BOOster Bundle (120 Packs)", t: "display", e: 1 },
    { id: 775963, n: "Trick or Trade 2024 BOOster", t: "booster", e: 1 },
  ], trick, { 1: "Trick or Trade 2024" }), { 775964: 558713, 789486: 566954, 793692: 591211, 775963: 579930 });
  // La cassa da 24 buste non è la «Sleeved Booster Case» (144 buste, prezzo da 3 a 8 volte).
  assert.deepEqual(link(
    [{ id: 703163, n: "Paldea Evolved 24 Sleeved Booster Case", t: "display", e: 1 }],
    [{ id: "609027", name: "Paldea Evolved Sleeved Booster Case", group: "SV02: Paldea Evolved", groupId: 23120, lang: "en" }],
    { 1: "Paldea Evolved" }), { 703163: null });
  // Romance Dawn: il box normale è la seconda ondata, il "(Pre-Errata)" la prima.
  const rd = [["450086", "Booster Box (Wave 1 - Blue)"], ["450087", "Booster Box Case (Wave 2 - White)"], ["557280", "Booster Box (Wave 2 - White)"], ["650853", "Booster Box Case (Wave 1 - Blue)"]]
    .map(([id, n]) => ({ id, name: `Romance Dawn - ${n}`, group: "OP01: Romance Dawn", groupId: 3188 }));
  assert.deepEqual(link([
    { id: 691244, n: "Romance Dawn Booster Box", t: "display", l: "en", e: 1 },
    { id: 755369, n: "Romance Dawn Booster Box (Pre-Errata)", t: "display", l: "en", e: 2 },
    { id: 755371, n: "Romance Dawn Booster Box Case (12x Booster Box) (Pre-Errata)", t: "display", l: "en", e: 2 },
  ], rd, { 1: "OP-01: Romance Dawn", 2: "Pre-Errata Cards" }, "en"), { 691244: 557280, 755369: 450086, 755371: 650853 });
  // Yu-Gi-Oh!: ristampa, tutto foil, due buste insieme, kit di un altro set.
  const yg = [
    { id: 451978, name: "Structure Deck: Saga of Blue-Eyes White Dragon (2020 Date Reprint)", group: "Structure Deck: Saga of Blue Eyes White Dragon (2020 Date Reprint)", groupId: 23648 },
    { id: 739111, name: "Structure Deck: HERO Force (All Foil Edition) Deck", group: "Structure Deck: HERO Force (All Foil Edition)", groupId: 24960 },
    { id: 131692, name: "The Duelist Genesis - Unlimited Edition Booster Pack", group: "The Duelist Genesis", groupId: 328 },
    { id: 170302, name: "Sealed Play Battle Kit", group: "Battle Pack: Epic Dawn", groupId: 1 },
    { id: 213479, name: "Sealed Play Battle Kit 3", group: "Battle Pack 3: Monster League", groupId: 2 },
    { id: 170291, name: "Super Starter: Power Box", group: "Super Starter: V for Victory", groupId: 3 },
  ];
  const ygExp = { 1: "Structure Deck: Saga of Blue-Eyes White Dragon", 2: "Structure Deck: HERO Force", 3: "Battle Pack 3: Monster League", 4: "Battle Pack: Epic Dawn" };
  assert.deepEqual(link([
    { id: 263959, n: "Structure Deck: Saga of Blue-Eyes White Dragon", t: "deck", l: "en", e: 1 },
    { id: 669868, n: "Structure Deck: Saga of Blue-Eyes White Dragon (2022 Reprint)", t: "deck", l: "en", e: 1 },
    { id: 927178, n: "Structure Deck: HERO Force", t: "deck", l: "en", e: 2 },
    { id: 927183, n: "Structure Deck: HERO Force (All-Foil Edition)", t: "deck", l: "en", e: 2 },
    { id: 608165, n: "The Duelist Genesis 2-Pack Set", t: "box", l: "en", e: 99 },
    { id: 268044, n: "BP03: Sealed Play Battle Kit", t: "box", l: "en", e: 3 },
    { id: 263283, n: "BP01: Sealed Play Battle Kit", t: "box", l: "en", e: 4 },
    { id: 608890, n: "Starter Box", t: "deck", l: "en", e: 98 },
  ], yg, ygExp, "en"), { 263959: null, 669868: 451978, 927178: null, 927183: 739111, 608165: null, 268044: 213479, 263283: 170302, 608890: null });
  // Dragon Ball: il pacchetto dei vincitori.
  assert.deepEqual(link([
    { id: 475079, n: "Unison Warrior Series Tournament Pack Vol.1 (Winner)", t: "booster", l: "en", e: 1 },
    { id: 578503, n: "Unison Warrior Series Tournament Pack Vol.5 (Winner)", t: "booster", l: "en", e: 1 },
    { id: 578502, n: "Unison Warrior Series Tournament Pack Vol.5", t: "booster", l: "en", e: 1 },
  ], [
    { id: 283575, name: "Unison Warrior Series Tournament Pack Vol. 1", group: "Promotion Cards", groupId: 1963 },
    { id: 283578, name: "Unison Warrior Series Tournament Pack Vol. 5", group: "Promotion Cards", groupId: 1963 },
    { id: 283579, name: "Unison Warrior Series Tournament Pack Vol. 5 (Winner)", group: "Promotion Cards", groupId: 1963 },
  ], { 1: "Masters Promo" }, "en"), { 475079: null, 578503: 283579, 578502: 283578 });
  // Carte giganti: mai la carta normale; la promo gigante della stessa serie solo se è una sola, o quella dell'evento della foto.
  const img = (slug) => `/uploads/blueprints/image/1/show_${slug}-bw-promos.jpg`;
  const bw = (id, name) => ({ id, name, group: "BW-P Promotional cards", groupId: 24342, lang: "ja" });
  assert.deepEqual(link([
    { id: 572022, n: "Pikachu", t: "box", l: "ja", j: 1, e: 1, img: img("pikachu-jumbo-oversized-nagoya-pokemon-center") },
    { id: 572023, n: "Pikachu", t: "box", l: "ja", j: 1, e: 1, img: img("pikachu-jumbo-oversized-beams") },
    { id: 572016, n: "Minccino", t: "box", l: "ja", j: 1, e: 1, img: img("minccino-jumbo-oversized") },
    { id: 572014, n: "Oshawott", t: "box", l: "ja", j: 1, e: 1, img: img("oshawott-jumbo-oversized") },
    { id: 572013, n: "_____'s Oshawott", t: "box", l: "ja", j: 1, e: 1, img: img("s-oshawott-jumbo-oversized") },
    { id: 566490, n: "Rampardos the Attacker", t: "deck", l: "ja", e: 2 },
  ], [
    { id: "575587", name: "Pikachu", group: "Expansion Pack", groupId: 23721, lang: "ja" },
    bw("1", "Pikachu (BEAMS) (Jumbo)"), bw("2", "Pikachu (Summer Carnival) (Jumbo)"),
    bw("707253", "Minccino (Beginner's Battle Conference) (Jumbo)"),
    bw("707259", "Oshawott (Fukuoka Pokemon Center Grand Reopening) (Jumbo)"),
    { id: "609112", name: "Rampardos", group: "Rampardos the Attacker Constructed Half Deck", groupId: 5, lang: "ja" },
  ], { 1: "BW Promos", 2: "Rampardos the Attacker" }), { 572022: null, 572023: 1, 572016: 707253, 572014: null, 572013: null, 566490: null });
});

test("lingua: «(Asia Region Legal)» è l'edizione asiatica, i prodotti francesi sono francesi", async () => {
  const { buildSealed, ONE_PIECE_SEALED_TYPES, westernLangInName } = await import("../src/sealed.js");
  const cat = "One Piece Booster Boxes";
  const { data } = buildSealed({
    products: [
      { idProduct: 910145, name: "The Dominance of God Booster Box Case", categoryName: cat, idExpansion: 1 },
      // Stesso blueprint della cassa inglese, lingua predefinita inglese: prendeva le offerte inglesi (1.540,64 € su 20).
      { idProduct: 927049, name: "The Dominance of God Booster Box Case (Asia Region Legal)", categoryName: cat, idExpansion: 1 },
      { idProduct: 870418, name: "Egghead Crisis Booster Box (Asia Region Lega)", categoryName: cat, idExpansion: 1 }, // scritto così
      { idProduct: 901323, name: "Chinese 3rd Anniversary Set (Asia Region Legal)", categoryName: "One Piece Promo Products", idExpansion: 2 },
      { idProduct: 894158, name: "Mini-tin Pack Set Vol.3 (Monkey.D.Luffy V2)", categoryName: "One Piece Promo Products", idExpansion: 2 },
      { idProduct: 878039, name: "French 1st Anniversary Pack", categoryName: "One Piece Booster", idExpansion: 2 },
    ],
    guide: { priceGuides: [] }, types: ONE_PIECE_SEALED_TYPES, westernLang: "en", cmToCtExp: new Map(), ctExpNames: new Map(),
    ctProducts: new Map([[910145, { bp: 406594, lang: "en" }], [927049, { bp: 406594, lang: "en" }], [894158, { bp: 398978, lang: "jp" }]]),
  });
  assert.deepEqual(Object.fromEntries(data.p.map((p) => [p.id, p.l])), { 910145: "en", 927049: "ja", 870418: "ja", 901323: "zh-cn", 894158: "en", 878039: "fr" });
  assert.equal(westernLangInName("Championship Selection Pack 2023 Vol.1 - French Exclusive Edition -"), "fr");
  assert.equal(westernLangInName("The New Emperors (OP-09) - French Special Output Event Pack"), "fr");
  assert.equal(westernLangInName("Welcome Pack Vol. 1"), null);
});

test("lingua: «Japanese» nel nome vince sull'espansione; mercato TCGplayer in dollari nel catalogo degli altri giochi", async () => {
  const { asianLang, addSealedTcgplayer, addTcgplayerPrices } = await import("../src/sealed.js");
  assert.equal(asianLang("One Piece Card Game 4th Japanese Anniversary Set (Asia Region Legal Version)", "Chinese Exclusives", "ja"), "ja");
  assert.equal(asianLang("Japanese 2nd Anniversary Set (Chinese Edition)", "One Piece Promos", "ja"), "zh-cn");
  assert.equal(asianLang("4th Anniversary Set (Asia Region Legal Version)", "Chinese Exclusives", "ja"), "zh-cn");
  const out = [{ id: 917429, n: "Portfolio Bundle", t: "box", l: "en", e: 1, cm: { low: 199 }, ct: {} }, { id: 2, n: "Altro Bundle", t: "box", l: "en", e: 1, tm: 9, cm: null, ct: {} }];
  const tp = [{ id: 666352, name: "Disney Lorcana: Portfolio Bundle", group: "Hyperia City", groupId: 23234, usd: 56.13 }];
  addSealedTcgplayer(out, tp, { 1: "Hyperia City" }, "en");
  assert.deepEqual(out.map((p) => p.tm), [56.13, undefined]);
  assert.equal(addTcgplayerPrices(out, tp, { 1: "Hyperia City" }, "en"), 0); // è un riferimento per eBay, non un prezzo dell'app
});
