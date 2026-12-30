import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProductName, cardName, countLines, ctProducts, findFixes, isGoldStar, loadManual, otherCard, pricesFor } from "../src/cardmarket.js";
import { compactCard } from "../src/tcgdex-scan.js";

// Dati reali (Cardmarket, TCGdex e CardTrader, ottobre 2026), ridotti.
const products = [
  { idProduct: 289820, name: "Mewtwo [Psy Bolt | Zen Blade]", idExpansion: 1612 },
  { idProduct: 289821, name: "Mewtwo [Psy Bolt | Zen Blade]", idExpansion: 1612 },
  { idProduct: 289557, name: "Mewtwo EX [Shatter Shot | Damage Change]", idExpansion: 1612 },
  { idProduct: 554275, name: "Mew [Clairvoyance | Psychic]", idExpansion: 4159 },
  { idProduct: 289815, name: "Pikachu [Let's Eat Together | Quick Attack]", idExpansion: 1612 },
  { idProduct: 289809, name: "Pikachu EX [Iron Tail | Overspark]", idExpansion: 1612 },
  { idProduct: 289704, name: "Kyogre EX [Tidal Storm | Hydro Pump]", idExpansion: 1612 },
  { idProduct: 289714, name: "Kyogre [Water Gun | Surf]", idExpansion: 1612 },
  { idProduct: 1, name: "Pawmot [Voltage Fist]", idExpansion: 7000 },
  { idProduct: 2, name: "Pawmi [Gnaw]", idExpansion: 7000 },
  { idProduct: 3, name: "Pawmo [Punch]", idExpansion: 7000 },
  { idProduct: 4, name: "Serperior [Regal Command | Solar Coiling]", idExpansion: 7000 },
  { idProduct: 5, name: "Serperior [Regal Command | Solar Coiling]", idExpansion: 7100 },
];
const xyp = (localId, name, cm, attacks) => ({ id: `xyp-${localId}`, set: "xyp", localId, name, attacks, abilities: [], cm, variants: [cm] });
const cards = [
  xyp("XY100", "Mewtwo", 289557, ["Psy Bolt", "Zen Blade"]),
  xyp("XY101", "Mewtwo", 554275, ["Psy Bolt", "Zen Blade"]),
  xyp("XY95", "Pikachu", 289809, ["Let's Eat Together", "Quick Attack"]),
  xyp("XY41", "Kyogre EX", 289704, ["Tidal Storm", "Hydro Pump"]),
  xyp("XY51", "Kyogre", 289704, ["Water Gun", "Surf"]),
  xyp("XY84", "Pikachu EX", 289809, ["Iron Tail", "Overspark"]),
  // Attacco scritto diversamente su TCGdex: niente prodotto migliore, resta com'è.
  { id: "me02-034", set: "me02", localId: "034", name: "Pawmot", attacks: ["Voltaic Fist"], abilities: [], cm: 1, variants: [1] },
  { id: "me02-001", set: "me02", localId: "001", name: "Pawmi", attacks: ["Gnaw"], abilities: [], cm: 2, variants: [2] },
  { id: "me02-002", set: "me02", localId: "002", name: "Pawmo", attacks: ["Punch"], abilities: [], cm: 3, variants: [3] },
  // Variante con timbro in un'altra espansione: va bene.
  { id: "me02-006", set: "me02", localId: "006", name: "Serperior", attacks: ["Regal Command", "Solar Coiling"], abilities: [], cm: 4, variants: [4, 5] },
];
// CardTrader: prodotto -> espansione e numero.
const ct = new Map([
  [289820, { exp: 1558, number: "XY100" }],
  [289821, { exp: 1558, number: "XY101" }],
  [289557, { exp: 1558, number: "XY107" }],
  [289815, { exp: 1558, number: "XY95" }],
  [289809, { exp: 1558, number: "XY84" }],
  [289704, { exp: 1558, number: "XY41" }],
  [289714, { exp: 1558, number: "XY51" }],
  [554275, { exp: 1898, number: "XY-P" }],
]);

test("nomi dei prodotti Cardmarket", () => {
  assert.deepEqual(parseProductName("Mewtwo [Psy Bolt | Zen Blade]"), { name: "mewtwo", moves: ["psybolt", "zenblade"] });
  assert.deepEqual(parseProductName("Unown [G] [Shuffle | Hidden Power]"), { name: "unowng", moves: ["shuffle", "hiddenpower"] });
  assert.deepEqual(parseProductName("Kyogre & Groudon LEGEND [Top]"), { name: "kyogreandgroudonlegend", moves: [] });
  assert.deepEqual(parseProductName("Nidoran [M] [Horn Hazard]").name, "nidoran");
  assert.equal(cardName("Gliscor LV.42"), cardName("Gliscor"));
  assert.equal(cardName("Ampharos Delta Species"), cardName("Ampharos δ"));
  assert.equal(cardName("Basic Grass Energy"), cardName("Grass Energy"));
  assert.equal(otherCard("Mewtwo", "Mew [Clairvoyance | Psychic]"), true);
  assert.equal(otherCard("Charmander", "Bulbasaur [Tackle | Vine Whip]"), true);
  assert.equal(otherCard("Prof. Oak's Research", "Professor Oak's Research"), false);
});

test("Mewtwo XY101: dalla promo giapponese di Mew al prodotto giusto", () => {
  const { fix } = findFixes(cards, products, ct);
  assert.deepEqual(fix["xyp-XY101"], { 554275: 289821 });
  assert.deepEqual(fix["xyp-XY100"], { 289557: 289820 });
  assert.deepEqual(fix["xyp-XY95"], { 289809: 289815 });
  assert.deepEqual(fix["xyp-XY51"], { 289704: 289714 });
  // Le carte giuste non si toccano.
  assert.equal(fix["xyp-XY41"], undefined);
  assert.equal(fix["xyp-XY84"], undefined);
});

test("nel dubbio non si corregge", () => {
  const { fix } = findFixes(cards, products, ct);
  assert.equal(fix["me02-034"], undefined); // "Voltaic Fist" / "Voltage Fist"
  assert.equal(fix["me02-006"], undefined); // timbro in un'altra espansione
});

test("prodotto di una carta diversa senza alternativa: niente prezzo", () => {
  const list = [
    { id: "mfb-9", set: "mfb", localId: "9", name: "Charmander", attacks: ["Ember"], abilities: [], cm: 10, variants: [10] },
    { id: "mfb-1", set: "mfb", localId: "1", name: "Bulbasaur", attacks: ["Tackle", "Vine Whip"], abilities: [], cm: 10, variants: [10] },
    { id: "mfb-2", set: "mfb", localId: "2", name: "Squirtle", attacks: ["Bubble"], abilities: [], cm: 11, variants: [11] },
  ];
  const prods = [
    { idProduct: 10, name: "Bulbasaur [Tackle | Vine Whip]", idExpansion: 9 },
    { idProduct: 11, name: "Squirtle [Bubble]", idExpansion: 9 },
  ];
  const { fix } = findFixes(list, prods);
  assert.deepEqual(fix["mfb-9"], { 10: 0 });
  assert.equal(fix["mfb-1"], undefined);
});

test("prezzi del listino per i prodotti giusti", () => {
  const guide = { priceGuides: [
    { idProduct: 289821, idCategory: 51, avg: 21.16, low: 2.93, trend: 19.59, "avg-holo": null, "trend-holo": 10.39 },
    { idProduct: 554275, idCategory: 51, avg: 5799, trend: 5550 },
  ] };
  assert.deepEqual(pricesFor(guide, [289821]), { 289821: { avg: 21.16, low: 2.93, trend: 19.59, "trend-holo": 10.39 } });
});

test("carta compatta da TCGdex", () => {
  const c = compactCard({
    id: "xyp-XY101", localId: "XY101", name: "Mewtwo", set: { id: "xyp" },
    attacks: [{ name: "Psy Bolt" }, { name: "Zen Blade" }],
    pricing: { cardmarket: { idProduct: 554275, trend: 5550 } },
    thirdParty: { cardmarket: 554275 },
    variants_detailed: [{ type: "normal" }, { type: "holo", thirdParty: { cardmarket: 7 } }],
  });
  assert.equal(c.cm, 554275);
  assert.deepEqual(c.attacks, ["Psy Bolt", "Zen Blade"]);
  assert.deepEqual(c.variants, [null, 7]);
});

test("carte senza prodotto su TCGdex: trovate col numero CardTrader o con nome e attacchi", () => {
  // Dati reali: Pikachu 27 delle promo Wizards (TCGdex non la collega a niente) e Victini EX di Plasma Storm.
  const prods = [
    ...products,
    { idProduct: 275420, name: "Pikachu [Growl | Thundershock]", idExpansion: 1607 },
    { idProduct: 275421, name: "Pikachu [Gnaw | Thunder Jolt]", idExpansion: 1607 },
    { idProduct: 280758, name: "Victini EX [Turbo Energize | Intensifying Burn]", idExpansion: 7000 },
    { idProduct: 6, name: "Serperior [Regal Command | Solar Coiling]", idExpansion: 7000 },
  ];
  const list = [
    ...cards,
    { id: "basep-27", set: "basep", localId: "27", name: "Pikachu", attacks: ["Growl", "Thundershock"], abilities: [], cm: null, variants: [] },
    { id: "basep-1", set: "basep", localId: "1", name: "Pikachu", attacks: ["Gnaw", "Thunder Jolt"], abilities: [], cm: null, variants: [] },
    // Set con prodotti "di casa" (me02): per nome e attacchi, senza CardTrader.
    { id: "me02-050", set: "me02", localId: "050", name: "Victini-EX", attacks: ["Turbo Energize", "Intensifying Burn"], abilities: [], cm: null, variants: [] },
    // Due prodotti possibili nella stessa espansione: niente.
    { id: "me02-051", set: "me02", localId: "051", name: "Serperior", attacks: ["Regal Command", "Solar Coiling"], abilities: [], cm: null, variants: [] },
  ];
  const ctMap = new Map([...ct, [275420, { exp: 1474, number: "27" }], [275421, { exp: 1474, number: "1" }]]);
  const { fix, stats } = findFixes(list, prods, ctMap, {
    setNames: { basep: "Wizards Black Star Promos", me02: "Mega Evolution" },
    ctExpNames: new Map([[1474, "Wizards Black Star Promos"], [1558, "XY Promos"]]),
  });
  assert.deepEqual(fix["basep-27"], { 0: 275420 });
  assert.deepEqual(fix["basep-1"], { 0: 275421 });
  assert.deepEqual(fix["me02-050"], { 0: 280758 });
  assert.equal(fix["me02-051"], undefined);
  assert.equal(stats.missing, 4);
  assert.equal(stats.added, 3);
});

test("numeri con lo zero dopo le lettere: H08 di TCGdex = H8 di CardTrader", async () => {
  const { cardNumber } = await import("../src/cardmarket.js");
  assert.equal(cardNumber("H08"), "h8");
  assert.equal(cardNumber("H8"), "h8");
  assert.equal(cardNumber("H14"), "h14");
  assert.equal(cardNumber("TG02"), "tg2");
  assert.equal(cardNumber("007"), "7");
  assert.equal(cardNumber("10/147"), "10");
  assert.equal(cardNumber("SV49"), "sv49");
});

test("holo «H» di Aquapolis: scambiata con la gemella non holo, il numero di CardTrader le rimette a posto", () => {
  // Dati reali del 17 novembre 2026 (Cardmarket e TCGdex): per TCGdex Entei H8 ha il prodotto 275082 (tendenza 49,15 €,
  // quello dell'Entei non holo 10/147) e l'Entei 10/147 il 275065 (474,01 €, quello della holo). La 10/147 si correggeva
  // già; la H8 no, perché TCGdex scrive "H08" e CardTrader "H8": restava a 25 € con TCGplayer a 580 €.
  const prods = [
    { idProduct: 275065, name: "Entei [Pure Body | Burning Fang]", idExpansion: 1537 },
    { idProduct: 275082, name: "Entei [Pure Body | Burning Fang]", idExpansion: 1537 },
  ];
  const entei = (id, localId, cm) => ({ id, set: "ecard2", localId, name: "Entei", attacks: ["Burning Fang"], abilities: ["Pure Body"], cm, variants: [cm] });
  const list = [entei("ecard2-H08", "H08", 275082), entei("ecard2-10", "10", 275065)];
  const ctMap = new Map([[275065, { exp: 1480, number: "H8" }], [275082, { exp: 1480, number: "10" }]]);
  const { fix } = findFixes(list, prods, ctMap);
  assert.deepEqual(fix["ecard2-10"], { 275065: 275082 });
  assert.deepEqual(fix["ecard2-H08"], { 275082: 275065 });
});

test("variante col prodotto principale di un'altra carta del set: vale il prodotto della carta", () => {
  // Dati reali del 17 novembre 2026: per TCGdex la 1ª edizione dello Snorlax non holo di Jungle (27/64, prodotto 273824,
  // tendenza 14,57 €) ha il prodotto dello Snorlax holo (11/64, 273808, 43,76 €): stesso nome e stessi attacchi.
  const prods = [
    { idProduct: 273808, name: "Snorlax [Thick Skinned | Body Slam]", idExpansion: 1525 },
    { idProduct: 273824, name: "Snorlax [Thick Skinned | Body Slam]", idExpansion: 1525 },
    { idProduct: 278689, name: "Milotic Lv.52 [Aqua Mirage | Dwindling Wave]", idExpansion: 1564 },
    { idProduct: 882910, name: "Milotic Lv.49 [Cleansing Ring | Scale Blow]", idExpansion: 1564 },
  ];
  const snorlax = (id, localId, cm, variants) => ({ id, set: "base2", localId, name: "Snorlax", attacks: ["Body Slam"], abilities: ["Thick Skinned"], cm, variants });
  const milotic = (id, localId, cm, variants, attacks) => ({ id, set: "pl3", localId, name: "Milotic", attacks, abilities: [], cm, variants });
  const list = [
    snorlax("base2-11", "11", 273808, [273808, 273808]),
    snorlax("base2-27", "27", 273824, [273824, 273808]),
    // Supreme Victors: la reverse del Milotic 70/147 col prodotto del Milotic 31/147.
    milotic("pl3-31", "31", 278689, [278689], ["Aqua Mirage", "Dwindling Wave"]),
    milotic("pl3-70", "70", 882910, [882910, 278689], ["Cleansing Ring", "Scale Blow"]),
  ];
  const { fix, log } = findFixes(list, prods, new Map());
  assert.deepEqual(fix["base2-27"], { 273808: 273824 });
  assert.equal(fix["base2-11"], undefined);
  assert.deepEqual(fix["pl3-70"], { 278689: 882910 });
  assert.equal(fix["pl3-31"], undefined);
  assert.ok(log.some((l) => l.includes("prodotto principale di base2-11")));
});

test("prodotto usato da 3 o più carte del set: è della carta col suo nome, le altre prendono il loro", () => {
  // Dati reali del 19 novembre 2026 (TCGdex e catalogo Cardmarket): per TCGdex la 1ª edizione di «Erika's Bellsprout»,
  // «Erika's Exeggcute»... di Gym Heroes ha il prodotto della carta allenatore «Erika» (274152: 65,50 € con TCGplayer a
  // 2-4 €), e Gym Challenge quello di «Giovanni» (274286: «Giovanni's Meowth» 135,82 €, TCGplayer 7,86 €). TCGdex non dà a
  // queste carte un prodotto principale. «Erika» sta dentro «Erika's Bellsprout»: il controllo dei nomi non lo vedeva.
  const prods = [
    { idProduct: 274152, name: "Erika", idExpansion: 1529, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 274236, name: "Erika", idExpansion: 1529, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 274212, name: "Erika's Bellsprout [Careless Tackle]", idExpansion: 1529, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 274213, name: "Erika's Exeggcute [Eggsplosion | Psychic]", idExpansion: 1529, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 274214, name: "Erika's Oddish [Blot | Sporadic Sponging]", idExpansion: 1529, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 274286, name: "Giovanni", idExpansion: 1530, dateAdded: "0000-00-00 00:00:00" },
  ];
  const card = (id, set, localId, name, attacks, product, type = "normal") => ({
    id, set, localId, name, attacks, abilities: [], cm: null, variants: [null, product],
    vd: [`${type}:`, `${type}:${product}|stamp:1st-edition`],
  });
  const list = [
    card("gym1-16", "gym1", "16", "Erika", [], 274152, "holo"),
    card("gym1-100", "gym1", "100", "Erika", [], 274152),
    card("gym1-76", "gym1", "76", "Erika's Bellsprout", ["Careless Tackle"], 274152),
    card("gym1-77", "gym1", "77", "Erika's Exeggcute", ["Eggsplosion", "Psychic"], 274152),
    card("gym1-78", "gym1", "78", "Erika's Oddish", ["Blot", "Sporadic Sponging"], 274152),
    card("gym2-18", "gym2", "18", "Giovanni", [], 274286, "holo"),
    card("gym2-104", "gym2", "104", "Giovanni", [], 274286),
    card("gym2-74", "gym2", "74", "Giovanni's Meowth", ["Cat Fleas", "Cat Kick"], 274286),
  ];
  const { fix, log } = findFixes(list, prods, new Map());
  // Il prodotto giusto della carta, cercato per nome e attacchi nell'espansione del set.
  assert.deepEqual(fix["gym1-76"], { 274152: 274212 });
  assert.deepEqual(fix["gym1-77"], { 274152: 274213 });
  assert.deepEqual(fix["gym1-78"], { 274152: 274214 });
  // Nel catalogo ridotto «Giovanni's Meowth» non c'è: niente prodotto (vale TCGplayer) invece di quello di «Giovanni».
  assert.deepEqual(fix["gym2-74"], { 274286: 0 });
  // Le carte col nome del prodotto lo tengono.
  for (const id of ["gym1-16", "gym1-100", "gym2-18", "gym2-104"]) assert.equal(fix[id], undefined);
  assert.ok(log.some((l) => l.includes("gym1-76") && l.includes("usato da 5 carte del set")));
  // Con meno di 3 carte non si tocca (Gym Challenge senza Giovanni 104).
  const two = findFixes(list.filter((c) => c.id !== "gym2-104"), prods, new Map());
  assert.equal(two.fix["gym2-74"], undefined);
});

test("prodotto di una versione speciale aggiunto anni dopo: la carta torna al suo, la versione speciale tiene quello", () => {
  // Dati reali del 19 novembre 2026. Cardmarket ha aggiunto il 10 aprile 2026 prodotti con lo stesso nome di carte del 2009
  // e del 2010 per le loro versioni prerelease, e nel 2020 per le League; TCGdex li ha dati alla carta: Milotic 70/147 di
  // Supreme Victors 97,25 € (TCGplayer 4,38 €; il prodotto di sempre 1,21 €), Leafeon 17/90 di Undaunted 145,85 €
  // (TCGplayer 16,49 €, reverse 849 € col solo «low»), Garchomp C 60/147 98,84 € (TCGplayer 9,74 €).
  const prods = [
    { idProduct: 278761, name: "Milotic Lv.49 [Cleansing Ring | Scale Blow]", idExpansion: 1564, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 882910, name: "Milotic Lv.49 [Cleansing Ring | Scale Blow]", idExpansion: 1564, dateAdded: "2026-04-10 14:43:43" },
    { idProduct: 278689, name: "Milotic Lv.52 [Aqua Mirage | Dwindling Wave]", idExpansion: 1564, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 279270, name: "Leafeon [Miasma Wind | Soothing Scent]", idExpansion: 1568, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 882914, name: "Leafeon [Miasma Wind | Soothing Scent]", idExpansion: 1568, dateAdded: "2026-04-10 15:12:17" },
    { idProduct: 278751, name: "Garchomp [C] Lv.62 [Claw Swipe | Earthquake]", idExpansion: 1564, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 449563, name: "Garchomp [C] Lv.62 [Claw Swipe | Earthquake]", idExpansion: 1564, dateAdded: "2020-03-31 11:19:23" },
    { idProduct: 275896, name: "Salamence [Intimidating Fang | Dragon Flame]", idExpansion: 1541, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 280584, name: "Salamence [Intimidating Fang | Dragon Flame]", idExpansion: 1541, dateAdded: "0000-00-00 00:00:00" },
  ];
  const list = [
    { id: "pl3-31", set: "pl3", localId: "31", name: "Milotic", attacks: ["Aqua Mirage", "Dwindling Wave"], abilities: [], cm: 278689, variants: [278689], vd: ["normal:278689"] },
    {
      id: "pl3-70", set: "pl3", localId: "70", name: "Milotic", attacks: ["Cleansing Ring", "Scale Blow"], abilities: [], cm: 882910,
      variants: [882910, 278689, 882910, null], vd: ["normal:882910", "reverse:278689", "normal:882910|stamp:pre-release", "normal:|stamp:pre-release|stamp:staff"],
    },
    {
      id: "pl3-60", set: "pl3", localId: "60", name: "Garchomp C", attacks: ["Claw Swipe", "Earthquake"], abilities: [], cm: 449563,
      variants: [449563, 449563, 449563, null], vd: ["normal:449563", "reverse:449563", "normal:449563|foil:league", "normal:|stamp:staff|foil:league"],
    },
    {
      id: "hgss3-17", set: "hgss3", localId: "17", name: "Leafeon", attacks: ["Miasma Wind", "Soothing Scent"], abilities: [], cm: 882914,
      variants: [882914, 882914, 882914, null], vd: ["normal:882914", "reverse:882914", "normal:882914|stamp:pre-release", "normal:|stamp:pre-release|stamp:staff"],
    },
    {
      // Due prodotti di sempre con lo stesso nome: senza CardTrader non si sa quale sia, e non si tocca.
      id: "ex3-19", set: "ex3", localId: "19", name: "Salamence", attacks: ["Dragon Flame"], abilities: ["Intimidating Fang"], cm: 280584,
      variants: [280584, 280584, 280584, 280584], vd: ["normal:280584", "reverse:280584", "holo:280584|foil:cosmos", "holo:280584|stamp:winner|foil:cosmos"],
    },
  ];
  const { fix, own, log } = findFixes(list, prods, new Map());
  // Solo per la carta: il prodotto nuovo resta alla prerelease e alla League (cm-prezzi.js applica "own" alle righe).
  assert.deepEqual(own["pl3-70"], { 882910: 278761 });
  assert.deepEqual(own["pl3-60"], { 449563: 278751 });
  assert.deepEqual(own["hgss3-17"], { 882914: 279270 });
  assert.equal(own["ex3-19"], undefined);
  // La reverse di Milotic col prodotto del Milotic 31: prima andava sul prodotto della prerelease, ora su quello della carta.
  assert.deepEqual(fix["pl3-70"], { 278689: 278761 });
  for (const id of ["pl3-60", "hgss3-17", "ex3-19", "pl3-31"]) assert.equal(fix[id], undefined);
  assert.ok(log.some((l) => l.includes("pl3-70") && l.includes("2026-04-10")));
  // Se CardTrader collega il prodotto nuovo al numero della carta, è giusto così.
  const ct = new Map([[882910, { exp: 77, number: "070/147" }], [278689, { exp: 77, number: "031/147" }]]);
  assert.equal(findFixes(list, prods, ct).own["pl3-70"], undefined);
});

test("variante col prodotto di un'altra carta: mai sul prodotto che CardTrader dà a un'espansione fuori dal set", () => {
  const prods = [
    { idProduct: 10, name: "Pikachu [Thunder Shock]", idExpansion: 1, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 11, name: "Pikachu [Thunder Shock]", idExpansion: 1, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 12, name: "Raichu [Thunder]", idExpansion: 1, dateAdded: "0000-00-00 00:00:00" },
  ];
  const pika = (id, localId, cm, variants) => ({ id, set: "s", localId, name: "Pikachu", attacks: ["Thunder Shock"], abilities: [], cm, variants });
  // Altre 10 carte del set, che CardTrader mette nella sua espansione 5.
  const others = Array.from({ length: 10 }, (_, i) => {
    prods.push({ idProduct: 100 + i, name: `Card${i} [Move${i}]`, idExpansion: 1, dateAdded: "0000-00-00 00:00:00" });
    return { id: `s-${10 + i}`, set: "s", localId: String(10 + i), name: `Card${i}`, attacks: [`Move${i}`], abilities: [], cm: 100 + i, variants: [100 + i] };
  });
  const list = [pika("s-1", "1", 10, [10]), pika("s-2", "2", 11, [11, 10]), { id: "s-3", set: "s", localId: "3", name: "Raichu", attacks: ["Thunder"], abilities: [], cm: 12, variants: [12] }, ...others];
  // CardTrader: 10 e 12 nel set (espansione 5), 11 in un'espansione di promo (9): il prodotto 11 non è della carta s-2.
  const ct = new Map([[10, { exp: 5, number: "1" }], [12, { exp: 5, number: "3" }], [11, { exp: 9, number: "2" }], ...others.map((c) => [c.cm, { exp: 5, number: c.localId }])]);
  assert.deepEqual(findFixes(list, prods, ct).fix["s-2"], { 10: 0 });
  // Senza CardTrader resta come prima: la variante prende il prodotto della carta.
  assert.deepEqual(findFixes(list, prods, new Map()).fix["s-2"], { 10: 11 });
});

test("Gold Star: lo stesso nome su TCGdex e su Cardmarket, mai quello della carta normale", () => {
  // Nomi veri: a sinistra TCGdex, a destra il catalogo Cardmarket del 27 dicembre 2026.
  for (const [card, product] of [
    ["Rayquaza ☆", "Rayquaza Gold Star [Spiral Rush | Holy Star]"],
    ["Pikachu Star", "Pikachu Gold Star [Thundershock | Spring Back]"],
    ["Espeon ★", "Espeon Gold Star [Purple Ray | Psychic Boom]"],
    ["Gyarados ☆ δ", "Gyarados Gold Star δ Delta Species [Spiral Growth | All-out Blast]"],
    ["Charizard δ ☆", "Charizard Gold Star δ Delta Species [Rotating Claws | Dark Swirl]"],
  ]) {
    assert.equal(cardName(card), parseProductName(product).name);
    assert.notEqual(cardName(card), cardName(card.replace(/ (☆|★|Star)/, "")));
    assert.equal(isGoldStar(card), true);
  }
  // «Star» che non c'entra: Prism Star, VSTAR, nomi che lo contengono.
  assert.equal(cardName("Solgaleo ◇"), "solgaleo");
  assert.equal(cardName("Arceus VSTAR"), "arceusvstar");
  assert.equal(cardName("Omastar"), "omastar");
  assert.equal(cardName("Star Piece"), "starpiece");
  for (const n of ["Solgaleo ◇", "Arceus VSTAR", "Omastar", "Star Piece", "Team Star Grunt"]) assert.equal(isGoldStar(n), false);
});

// Numeri di prodotto e di carta veri (27 dicembre 2026). Su Cardmarket è «Rayquaza Gold Star»; gli altri due modi per prudenza,
// l'ultimo è un nome mai visto.
for (const starName of ["Rayquaza Gold Star", "Rayquaza Star", "Rayquaza ☆", "Rayquaza Shiny"]) {
  test(`Rayquaza ☆ di EX Deoxys col prodotto di Rayquaza 22/107 (su Cardmarket «${starName}»)`, () => {
    const p = [
      { idProduct: 276425, name: "Rayquaza [Dragon Aura | Spiral Growth]", idExpansion: 1550 },
      { idProduct: 276426, name: "Rayquaza Friend [Gnaw]", idExpansion: 1550 },
      { idProduct: 276510, name: `${starName} [Spiral Rush | Holy Star]`, idExpansion: 1550 },
    ];
    const card = (n, name, cm, attacks) => ({ id: `ex8-${n}`, set: "ex8", localId: String(n), name, attacks, abilities: [], cm, variants: [cm] });
    const list = [
      card(22, "Rayquaza", 276425, ["Spiral Growth"]),
      card(23, "Rayquaza Friend", 276426, ["Gnaw"]),
      card(107, "Rayquaza ☆", 276425, ["Spiral Rush", "Holy Star"]),
    ];
    const bp = new Map([[276425, 22], [276426, 23], [276510, 107]].map(([id, n]) => [id, { exp: 1503, number: String(n) }]));
    const { fix } = findFixes(list, p, bp);
    // Nome riconosciuto: il suo prodotto. Nome scritto in un modo mai visto: nessun prezzo, mai quello dell'altra carta.
    assert.deepEqual(fix, { "ex8-107": { 276425: starName === "Rayquaza Shiny" ? 0 : 276510 } });
  });
}

test("due carte omonime dello stesso set: il numero di CardTrader dice di chi è il prodotto (Crobat 6 e 147 di Skyridge)", () => {
  const p = [
    { idProduct: 1, name: "Crobat [Carry Off | Double Cross]", idExpansion: 1480 },
    { idProduct: 2, name: "Crobat [Crystal Type | Poison Flames]", idExpansion: 1480 },
    { idProduct: 3, name: "Gengar [Hide in Shadows]", idExpansion: 1480 },
    { idProduct: 4, name: "Regirock EX [Land Maker]", idExpansion: 1480 },
  ];
  const card = (n, name, cm, attacks) => ({ id: `ecard3-${n}`, set: "ecard3", localId: String(n), name, attacks, abilities: [], cm, variants: [cm] });
  for (const attacks of [["Double Cross"], ["Poison Flame"]]) {
    const list = [
      card(6, "Crobat", 1, ["Double Cross"]), card(9, "Gengar", 3, ["Hide in Shadows"]),
      card(147, "Crobat", 1, attacks),
      card("43", "Regirock EX", 4, ["Land Maker"]), card("43a", "Regirock EX", 4, ["Land Maker"]),
    ];
    const bp = (m) => new Map(m.map(([id, n]) => [id, { exp: 1492, number: n }]));
    // La stampa "43a" ha lo stesso prodotto della 43: resta.
    assert.deepEqual(findFixes(list, p, bp([[1, "6"], [2, "147"], [3, "9"], [4, "43"]])).fix, { "ecard3-147": { 1: 2 } });
    // Prodotto giusto sconosciuto: nessun prezzo Cardmarket, mai quello dell'altra carta.
    assert.deepEqual(findFixes(list, p, bp([[1, "6"], [3, "9"], [4, "43"]])).fix, { "ecard3-147": { 1: 0 } });
  }
});

test("Pikachu Star di EX Holon Phantoms col prodotto di Pikachu 78/110; il registro dice le Gold Star una per una", () => {
  const p = [
    { idProduct: 277048, name: "Pikachu [Thunder Wave | Quick Attack]", idExpansion: 1551 },
    { idProduct: 277047, name: "Oddish [Stun Spore]", idExpansion: 1551 },
    { idProduct: 277072, name: "Gyarados Gold Star δ Delta Species [Spiral Growth | All-out Blast]", idExpansion: 1551 },
    { idProduct: 277074, name: "Pikachu Gold Star [Thundershock | Spring Back]", idExpansion: 1551 },
  ];
  const card = (n, name, cm, attacks) => ({ id: `ex13-${n}`, set: "ex13", localId: String(n), name, attacks, abilities: [], cm, variants: [cm] });
  const list = [
    card(77, "Oddish", 277047, ["Stun Spore"]),
    card(78, "Pikachu", 277048, ["Thunder Wave", "Quick Attack"]),
    card(102, "Gyarados ☆ δ", null, ["Spiral Growth", "All-out Blast"]),
    card(103, "Mewtwo Star", null, ["Energy Absorption", "Psychic Star"]),
    card(104, "Pikachu Star", 277048, ["Thundershock", "Spring Back"]),
  ];
  const numbers = (m) => new Map(m.map(([id, n]) => [id, { exp: 1511, number: n }]));
  // Anche se CardTrader non dà il numero alle Gold Star, bastano nome e attacchi.
  for (const bp of [numbers([[277047, "77"], [277048, "78"], [277072, "102"], [277074, "104"]]), numbers([[277047, "77"], [277048, "78"]]), new Map()]) {
    const { fix, stats, log } = findFixes(list, p, bp);
    assert.deepEqual(fix, { "ex13-102": { 0: 277072 }, "ex13-104": { 277048: 277074 } });
    assert.ok(log.includes('Gold Star ex13-104 Pikachu Star (104): 277048 "Pikachu [Thunder Wave | Quick Attack]" -> 277074 "Pikachu Gold Star [Thundershock | Spring Back]"'));
    assert.ok(log.includes("! Gold Star ex13-103 Mewtwo Star (103): nessuno -> nessuno"));
    assert.equal(countLines(stats)[0], "Gold Star: 2 su 3 col loro prodotto");
  }
  const { stats, log } = findFixes(list, p, numbers([[277047, "77"], [277048, "78"]]));
  assert.ok(log.some((l) => l.startsWith("ex13-104 Pikachu Star (104): 277048") && l.includes("prodotto di ex13-78 per CardTrader (numero 78) -> 277074")));
  assert.equal(countLines(stats)[1], "prodotti di un'altra carta tolti (per CardTrader): 1, sostituiti: 1");
});

test("omonime con gli stessi attacchi: il prodotto dell'altra si toglie anche se quello giusto si trova solo col nome", () => {
  // Nomi e prodotti veri: Pikachu & Zekrom GX SM168 e SM248, tutte e due col prodotto 369468 su TCGdex.
  const gx = "Pikachu & Zekrom GX [Full Blitz | Tag Bolt GX]";
  const p = [
    { idProduct: 369468, name: gx, idExpansion: 1757, dateAdded: "2019-01-24 15:09:52" },
    { idProduct: 467179, name: "Aipom [Yank Out | Tail Smash]", idExpansion: 1757 },
  ];
  const right = { idProduct: 576720, name: gx, idExpansion: 1757, dateAdded: "2021-10-01 09:42:15" };
  const other = { idProduct: 576721, name: gx, idExpansion: 1757, dateAdded: "2021-10-01 09:45:36" };
  const card = (n, name, cm, attacks) => ({ id: `smp-${n}`, set: "smp", localId: n, name, attacks, abilities: [], cm, variants: [cm] });
  const list = [
    card("SM168", "Pikachu & Zekrom GX", 369468, ["Full Blitz", "Tag Bolt GX"]),
    card("SM244", "Aipom", 467179, ["Yank Out", "Tail Smash"]),
    card("SM248", "Pikachu & Zekrom GX", 369468, ["Full Blitz", "Tag Bolt GX"]),
  ];
  const bp = new Map([[369468, { exp: 1587, number: "SM168" }], [467179, { exp: 1587, number: "SM244" }]]);
  // (a) Il prodotto giusto non c'è: nessun prezzo.
  assert.deepEqual(findFixes(list, p, bp).fix, { "smp-SM248": { 369468: 0 } });
  // (b) C'è, ma CardTrader non lo collega: si prende col nome (prima la carta teneva quello di SM168).
  assert.deepEqual(findFixes(list, [...p, right], bp).fix, { "smp-SM248": { 369468: 576720 } });
  // Due omonimi: quello che CardTrader ha nel set, anche senza numero; se non lo dice, nessuno dei due.
  assert.deepEqual(findFixes(list, [...p, right, other], bp).fix, { "smp-SM248": { 369468: 0 } });
  assert.deepEqual(findFixes(list, [...p, right, other], bp, { ctNoNumber: new Map([[576720, 1587]]) }).fix, { "smp-SM248": { 369468: 576720 } });
  // CardTrader numera quello giusto e non quello sbagliato.
  assert.deepEqual(findFixes(list, [...p, right, other], new Map([[467179, { exp: 1587, number: "SM244" }], [576720, { exp: 1587, number: "SM248" }]])).fix, { "smp-SM248": { 369468: 576720 } });
});

test("full art e allenatori: due prodotti sullo stesso numero di CardTrader non tolgono quello giusto", () => {
  const p = [
    { idProduct: 10, name: "Boss's Orders", idExpansion: 1 }, { idProduct: 11, name: "Boss's Orders", idExpansion: 1 },
    { idProduct: 12, name: "Eevee V [Bite]", idExpansion: 1 }, { idProduct: 13, name: "Eevee V [Bite]", idExpansion: 1 },
  ];
  const card = (n, name, cm, attacks) => ({ id: `s-${n}`, set: "s", localId: String(n), name, attacks, abilities: [], cm, variants: [cm] });
  const list = [card(147, "Boss's Orders", 10, []), card(189, "Boss's Orders", 11, []), card(43, "Eevee V", 12, ["Bite"]), card(170, "Eevee V", 13, ["Bite"])];
  // Il blueprint 147 ha tutti e due i Boss, il 43 tutte e due le Eevee.
  const bp = new Map([[10, "147"], [11, "147"], [12, "43"], [13, "43"]].map(([id, number]) => [id, { exp: 7, number }]));
  assert.deepEqual(findFixes(list, p, bp).fix, {});
});

test("tra più omonimi: l'espansione del set e il prodotto di sempre (Pikachu XY202, Crobat 147)", () => {
  const card = (set) => (n, name, cm, attacks) => ({ id: `${set}-${n}`, set, localId: n, name, attacks, abilities: [], cm, variants: [cm] });
  // TCGdex collega molte promo XY alle giapponesi (espansione 4159): anche quella è «di casa».
  const p = [
    { idProduct: 289809, name: "Pikachu EX [Iron Tail | Overspark]", idExpansion: 1612 },
    { idProduct: 295187, name: "Pikachu [Charge | Thunderbolt]", idExpansion: 1612 },
    { idProduct: 554008, name: "Pikachu [Charge | Thunderbolt]", idExpansion: 4159 },
    { idProduct: 1, name: "Chespin [Seed Bomb]", idExpansion: 1612 }, { idProduct: 2, name: "Dragalge [Poison Breath]", idExpansion: 1612 },
    { idProduct: 3, name: "Machamp [Fighting Fury]", idExpansion: 4159 }, { idProduct: 4, name: "Trevenant [Eerie Wave]", idExpansion: 4159 },
  ];
  const xy = card("xyp");
  const list = [
    xy("XY84", "Pikachu EX", 289809, ["Iron Tail"]), xy("XY202", "Pikachu", 289809, ["Charge", "Thunderbolt"]),
    xy("XY01", "Chespin", 1, ["Seed Bomb"]), xy("XY10", "Dragalge", 2, ["Poison Breath"]),
    xy("XY13", "Machamp", 3, ["Fighting Fury"]), xy("XY14", "Trevenant", 4, ["Eerie Wave"]),
  ];
  for (const bp of [new Map(), new Map([[289809, { exp: 1558, number: "XY84" }]])]) {
    assert.deepEqual(findFixes(list, p, bp).fix, { "xyp-XY202": { 289809: 295187 } });
  }
  // Skyridge: 362906 è un'aggiunta del 2018, 275405 c'è da sempre; CardTrader non dà il numero a nessuno dei due.
  const crystal = "Crobat [Crystal Type | Poison Flame | Squared Attack]";
  const q = [
    { idProduct: 275264, name: "Crobat [Carry Off | Double Cross]", idExpansion: 1538, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 275405, name: crystal, idExpansion: 1538, dateAdded: "0000-00-00 00:00:00" },
    { idProduct: 362906, name: crystal, idExpansion: 1538, dateAdded: "2018-08-22 16:02:44" },
    { idProduct: 275268, name: "Gengar [Manipulate]", idExpansion: 1538 },
  ];
  const sky = card("ecard3");
  const skyridge = [sky("6", "Crobat", 275264, ["Double Cross"]), sky("10", "Gengar", 275268, ["Manipulate"]), sky("147", "Crobat", 275264, ["Poison Flame", "Squared Attack"])];
  const bp = new Map([[275264, { exp: 1492, number: "006/144" }], [275268, { exp: 1492, number: "010/144" }]]);
  assert.deepEqual(findFixes(skyridge, q, bp).fix, { "ecard3-147": { 275264: 275405 } });
});

test("energia base col prodotto della segreta: quello dell'espansione delle energie vicine (Sole e Luna 162 e 168)", () => {
  const p = [
    { idProduct: 295475, name: "Psychic Energy", idExpansion: 1745 }, { idProduct: 295474, name: "Ultra Ball", idExpansion: 1745 },
    { idProduct: 407019, name: "Psychic Energy", idExpansion: 1745 },
    { idProduct: 295673, name: "Lightning Energy", idExpansion: 6697 }, { idProduct: 295670, name: "Fighting Energy", idExpansion: 6697 },
    { idProduct: 295675, name: "Psychic Energy", idExpansion: 6697 }, { idProduct: 370183, name: "Psychic Energy", idExpansion: 6697 },
  ];
  const card = (n, name, cm) => ({ id: `sm1-${n}`, set: "sm1", localId: String(n), name, attacks: [], abilities: [], cm, variants: [] });
  const list = [card(161, "Ultra Ball", 295474), card(162, "Psychic Energy", 295475), card(167, "Lightning Energy", 295673), card(168, "Psychic Energy", 295475), card(169, "Fighting Energy", 295670)];
  const bp = new Map([[295474, { exp: 1588, number: "161" }], [295475, { exp: 1588, number: "162" }]]);
  // 370183 è la stessa energia di un altro set (espansione CardTrader 1611).
  assert.deepEqual(findFixes(list, p, bp, { ctNoNumber: new Map([[295675, 1588], [370183, 1611]]) }).fix, { "sm1-168": { 295475: 295675 } });
  // Senza sapere quale sia del set: nessun prezzo, mai quello della segreta.
  assert.deepEqual(findFixes(list, p, bp).fix, { "sm1-168": { 295475: 0 } });
});

// --- Regole del 28 dicembre 2026 (controllo di tutte le carte dopo le Gold Star). Nomi e prodotti veri.

/** Una carta di prova; [altro] per varianti e dettagli. */
const carta = (set, n, name, cm, attacks = [], altro = {}) => ({ id: `${set}-${n}`, set, localId: String(n), name, attacks, abilities: [], cm, variants: cm ? [cm] : [], ...altro });
const conta = (stats, titolo) => countLines(stats).find((l) => l.startsWith(`${titolo}: `));

test("sigle dei Pokémon SP e lettere degli Unown: lo stesso nome su TCGdex e su Cardmarket", () => {
  for (const [card, product] of [
    ["Rayquaza C", "Rayquaza [C] Lv.73 [Trash Burst | Twister]"],
    ["Rayquaza C", "Rayquaza [C] LV.X [Dragon Spirit | Final Blowup]"],
    ["Bastiodon GL", "Bastiodon [GL] Lv.41 [Bounce Back | Smack Attack]"],
    ["Darkrai G", "Darkrai [G] Lv.58 [Eerie Aura | Darkness Sleep]"],
    ["Regigigas FB", "Regigigas [FB] Lv.50 [Drain Punch | Rainbow Lariat]"],
    ["Gallade 4", "Gallade [4] Lv.62 [Aim | Psychic Cut]"],
    ["Unown H", "Unown [H] Lv.12 [HEAL | Hidden Power]"],
    // I set Neo su TCGdex hanno la lettera tra quadre.
    ["Unown [A]", "Unown [A] [Anger | Hidden Power]"],
    ["Unown !", "Unown [!] Lv.17 [XCLAIM | Hidden Power]"],
  ]) {
    assert.equal(cardName(card), parseProductName(product).name, card);
  }
  assert.notEqual(cardName("Rayquaza C"), cardName("Rayquaza"));
  assert.notEqual(cardName("Unown !"), cardName("Unown ?"));
  // Senza gli attacchi dopo, o con altre parentesi, il nome resta com'era.
  assert.equal(cardName("Rayquaza [C]"), "rayquaza");
  assert.equal(cardName("Unown [CURE | Hidden Power]"), "unown");
  assert.equal(cardName("Unown V [Shady Stamp]"), "unownv");
  assert.equal(cardName("Unown (H)"), "unown");
});

test("Pokémon SP e Unown senza prodotto: lo trovano; la Collezione Unown di EX Forze Segrete resta come prima", () => {
  const p = [
    { idProduct: 278699, name: "Rayquaza [C] Lv.73 [Trash Burst | Twister]", idExpansion: 1564 },
    { idProduct: 278689, name: "Milotic Lv.52 [Aqua Mirage | Dwindling Wave]", idExpansion: 1564 },
    { idProduct: 278761, name: "Milotic Lv.49 [Cleansing Ring | Scale Blow]", idExpansion: 1564 },
    { idProduct: 276631, name: "Unown [I] [Shuffle | Hidden Power]", idExpansion: 1548 },
    { idProduct: 276632, name: "Unown [H] [Shuffle | Hidden Power]", idExpansion: 1548 },
  ];
  const unown = (l, cm) => carta("exu", l, "Unown", cm, ["Hidden Power"], { abilities: ["Shuffle"] });
  const list = [
    carta("pl3", 8, "Rayquaza C", null, ["Trash Burst", "Twister"]),
    carta("pl3", 31, "Milotic", 278689, ["Aqua Mirage"]), carta("pl3", 70, "Milotic", 278761, ["Scale Blow"]),
    unown("H", 276631), unown("I", 276632),
  ];
  const bp = new Map([[276631, { exp: 1505, number: "I" }], [276632, { exp: 1505, number: "H" }]]);
  const { fix, stats, log } = findFixes(list, p, bp);
  assert.deepEqual(fix, { "pl3-8": { 0: 278699 }, "exu-H": { 276631: 276632 }, "exu-I": { 276632: 276631 } });
  assert.equal(conta(stats, "sigle SP e Unown"), "sigle SP e Unown: 1");
  assert.ok(log.some((l) => l.startsWith("pl3-8 Rayquaza C (8): senza prodotto (sigla nel nome) -> 278699")));
});

test("allenatori comuni di Gym: la 1ª edizione col prodotto della holo omonima prende il suo, coi numeri di CardTrader", () => {
  const p = [
    { idProduct: 274151, name: "Brock", idExpansion: 1529 }, { idProduct: 274234, name: "Brock", idExpansion: 1529 },
    { idProduct: 274142, name: "Lt. Surge's Electabuzz [Charge | Discharge]", idExpansion: 1529 },
    { idProduct: 274163, name: "Lt. Surge's Electabuzz [Charge | Electric Current]", idExpansion: 1529 },
  ];
  const gym = (n, name, product, attacks) => carta("gym1", n, name, null, attacks, { variants: [product], vd: ["normal:", `normal:${product}|stamp:1st-edition`] });
  const list = [
    gym(15, "Brock", 274151), gym(98, "Brock", 274151),
    gym(6, "Lt. Surge's Electabuzz", 274142, ["Charge", "Discharge"]), gym(27, "Lt. Surge's Electabuzz", 274142, ["Charge", "Electric Current"]),
  ];
  const names = { setNames: { gym1: "Gym Heroes" }, ctExpNames: new Map([[1480, "Gym Heroes"]]) };
  const bp = (m) => new Map(m.map(([id, n]) => [id, { exp: 1480, number: n }]));
  const { fix, stats, log } = findFixes(list, p, bp([[274151, "15"], [274234, "98"], [274142, "6"], [274163, "27"]]), names);
  assert.deepEqual(fix, { "gym1-98": { 274151: 274234 }, "gym1-27": { 274142: 274163 } });
  assert.equal(conta(stats, "varianti Gym"), "varianti Gym: 2");
  assert.ok(log.some((l) => l.includes("variante col prodotto di gym1-15 per CardTrader (numero 15) -> 274234")));
  // Con una prova sola non si tocca niente.
  assert.deepEqual(findFixes(list.slice(0, 2), p, bp([[274151, "15"]]), names).fix, {});
  assert.deepEqual(findFixes(list.slice(0, 2), p, bp([[274234, "98"]]), names).fix, {});
});

test("prodotto di un'altra stampa della stessa carta: vale quello che CardTrader ha nel set, solo per la carta", () => {
  // Le altre carte del set: con poche, l'espansione di una carta sola sembrerebbe quella del set.
  const letters = " abcdefghijkl";
  const others = [...letters.trim()].map((_, i) => i + 1);
  const p = [
    { idProduct: 280584, name: "Salamence [Intimidating Fang | Dragon Flame]", idExpansion: 1541 },
    { idProduct: 275896, name: "Salamence [Intimidating Fang | Dragon Flame]", idExpansion: 1541 },
    { idProduct: 450038, name: "Shelgon [Headbutt]", idExpansion: 1541 }, { idProduct: 275900, name: "Shelgon [Headbutt]", idExpansion: 1541 },
    { idProduct: 279094, name: "Metal Energy", idExpansion: 1541 }, { idProduct: 651753, name: "Metal Energy", idExpansion: 1541 },
    ...others.map((i) => ({ idProduct: i, name: `Bagon${letters[i]} [Bite]`, idExpansion: 1541 })),
  ];
  const list = [
    carta("ex3", 19, "Salamence", 280584, ["Dragon Flame"], { abilities: ["Intimidating Fang"], vd: ["normal:280584", "holo:280584|stamp:winner|foil:cosmos"] }),
    carta("ex3", 42, "Shelgon", 450038, ["Headbutt"]),
    carta("ex3", 95, "Metal Energy", 279094),
    ...others.map((i) => carta("ex3", i, `Bagon${letters[i]}`, i, ["Bite"])),
  ];
  const inSet = [...others.map((i) => [i, i]), [275896, 19], [275900, 42], [651753, 95]].map(([id, n]) => [id, { exp: 1496, number: String(n) }]);
  // 280584 e 279094 CardTrader non li conosce, 450038 lo mette in un'altra espansione (1471) con lo stesso numero.
  const bp = new Map([...inSet, [450038, { exp: 1471, number: "42" }]]);
  const { fix, own, stats, log } = findFixes(list, p, bp, { ctExpNames: new Map([[1471, "Pokémon Products"]]) });
  // L'energia non ha attacchi: senza la prova di CardTrader non si tocca.
  assert.deepEqual(own, { "ex3-19": { 280584: 275896 }, "ex3-42": { 450038: 275900 } });
  assert.deepEqual(fix, {});
  assert.equal(conta(stats, "stampa giusta"), "stampa giusta: 2");
  assert.ok(log.some((l) => l.startsWith("ex3-19 ") && l.includes("sconosciuto a CardTrader -> 275896")));
  assert.ok(log.some((l) => l.startsWith("ex3-42 ") && l.includes("in un'altra espansione (Pokémon Products) -> 275900")));
  // CardTrader ha il prodotto di oggi nel set, anche senza numero, oppure non ne ha un altro col numero della carta: resta.
  assert.deepEqual(findFixes(list, p, new Map(inSet), { ctNoNumber: new Map([[280584, 1496], [450038, 1496]]) }).own, {});
  assert.deepEqual(findFixes(list, p, new Map(inSet.slice(0, others.length))).own, {});
});

test("stampa giusta: mai il prodotto più nuovo di un'altra versione della carta (Pikachu svp-225, Gossifleur SWSH010)", () => {
  const letters = "abcdefghijkl";
  // Dodici carte a posto del set, poi la carta: CardTrader conosce solo il prodotto più nuovo, col suo numero.
  const go = (card, mine, special) => {
    const others = [...letters].map((l, i) => carta(card.set, 500 + i, `Bagon${l}`, i + 1, ["Bite"]));
    const p = [...others.map((c) => ({ idProduct: c.cm, name: `${c.name} [Bite]`, idExpansion: mine.idExpansion })), mine, special];
    const bp = new Map([...others.map((c) => [c.cm, { exp: 3221, number: c.localId }]), [special.idProduct, { exp: 3221, number: card.localId }]]);
    const { fix, own } = findFixes([...others, card], p, bp);
    return { fix, own };
  };
  const pika = { name: "Pikachu [Scrappy Spark]", idExpansion: 5241 };
  const svp = carta("svp", 225, "Pikachu", 832224, ["Scrappy Spark"], { variants: [832224, 838393], vd: ["normal:832224|stamp:worlds-2025", "reverse:838393|stamp:winner|foil:league"] });
  const p832224 = { ...pika, idProduct: 832224, dateAdded: "2025-07-01 13:42:38" };
  const p838393 = { ...pika, idProduct: 838393, dateAdded: "2025-07-25 15:59:45" };
  assert.deepEqual(go(svp, p832224, p838393), { fix: {}, own: {} });
  const goss = { name: "Gossifleur [Sing]", idExpansion: 2916 };
  const swsh = carta("swshp", "SWSH010", "Gossifleur", 439958, ["Sing"], { variants: [439958, 549416], vd: ["holo:439958|foil:cosmos", "holo:549416"] });
  const p439958 = { ...goss, idProduct: 439958, dateAdded: "2020-02-10 13:53:51" };
  assert.deepEqual(go(swsh, p439958, { ...goss, idProduct: 549416, dateAdded: "2021-03-11 16:00:58" }), { fix: {}, own: {} });
  // Se è quello di oggi il più nuovo (Fuecoco 029 di Scintille Folgoranti), oppure TCGdex non dà l'altro alla carta, si corregge.
  assert.deepEqual(go(svp, { ...p832224, dateAdded: "2025-08-01 00:00:00" }, p838393).own, { "svp-225": { 832224: 838393 } });
  assert.deepEqual(go({ ...svp, variants: [832224], vd: [] }, p832224, p838393).own, { "svp-225": { 832224: 838393 } });
});

test("set che TCGdex non collega a nessun prodotto: l'espansione a mano (Volta Cromatica di Destino Sfuggente)", () => {
  const p = [
    { idProduct: 381243, name: "Charizard GX [Wing Attack | Crimson Storm | Raging Out GX]", idExpansion: 2514 },
    { idProduct: 1, name: "Charizard GX [Wing Attack | Crimson Storm | Raging Out GX]", idExpansion: 9999 },
    { idProduct: 381249, name: "Cynthia", idExpansion: 2514 },
  ];
  const list = (set) => [carta(set, "SV49", "Charizard-GX", null, ["Wing Attack", "Raging Out-GX"]), carta(set, "SV82", "Cynthia", null)];
  const { fix, stats, log } = findFixes(list("sma"), p);
  // L'allenatore non ha attacchi: non si sa se è il suo.
  assert.deepEqual(fix, { "sma-SV49": { 0: 381243 } });
  assert.equal(conta(stats, "espansione a mano"), "espansione a mano: 1");
  assert.ok(log.some((l) => l.includes("senza prodotto (espansione a mano) -> 381243")));
  assert.deepEqual(findFixes(list("altro"), p).fix, {});
  // Se le carte del set danno già un'espansione, la tabella non serve.
  const linked = [...list("sma"), carta("sma", "SV1", "Scyther", 2, ["Agility"]), carta("sma", "SV2", "Rowlet", 3, ["Tackle"])];
  const q = [...p, { idProduct: 2, name: "Scyther [Agility]", idExpansion: 9999 }, { idProduct: 3, name: "Rowlet [Tackle]", idExpansion: 9999 }];
  assert.deepEqual(findFixes(linked, q).fix, { "sma-SV49": { 0: 1 } });
});

test("numero di CardTrader sbagliato o doppio: la carta giusta tiene il suo prodotto", () => {
  // Sei carte a posto, per dare al set la sua espansione.
  const fillC = [1, 2, 3, 4, 5, 6].map((i) => carta("s", i, `Mon${"abcdef"[i - 1]}zzz`, 100 + i, [`At${i}`]));
  const fillP = fillC.map((c) => ({ idProduct: c.cm, name: `${c.name} [${c.attacks[0]}]`, idExpansion: 1 }));
  const fillT = fillC.map((c) => [c.cm, { exp: 9, number: c.localId }]);
  const go = (c, p, ct, altro) => findFixes([...fillC, ...c], [...fillP, ...p], new Map([...fillT, ...ct]), altro).fix;
  const pika = (n, cm) => carta("s", n, "Pikachu", cm, ["X", "Y"]);
  const on50 = [[200, { exp: 9, number: "50" }]];
  // (a) CardTrader collega l'energia 200 sia alla 162 sia alla 168, e resta l'ultima letta; TCGdex la dà per errore anche alla 168.
  const energy = [carta("s", 162, "Psychic Energy", 200), carta("s", 168, "Psychic Energy", 200)];
  const both = { ctManyNumbers: new Map([[200, ["162", "168"]]]) };
  assert.deepEqual(go(energy, [{ idProduct: 200, name: "Psychic Energy", idExpansion: 1 }], [[200, { exp: 9, number: "168" }]], both), {});
  // (b) Pikachu 10 è giusta, CardTrader scrive 50, e la 50 omonima è senza prodotto.
  const p200 = { idProduct: 200, name: "Pikachu [X | Y]", idExpansion: 1 };
  assert.equal(go([pika(10, 200), pika(50, null)], [p200], on50)["s-10"], undefined);
  // (c) Come (b), ma la 50 ha un prodotto che CardTrader non numera.
  assert.equal(go([pika(10, 200), pika(50, 201)], [p200, { ...p200, idProduct: 201 }], on50)["s-10"], undefined);
  // Se invece CardTrader numera altrove quello della 50, il 200 è davvero suo e la 10 non lo tiene.
  assert.deepEqual(go([pika(10, 200), pika(50, 201)], [p200, { ...p200, idProduct: 201 }], [...on50, [201, { exp: 9, number: "10" }]])["s-10"], { 200: 201 });
});

test("blueprint CardTrader: i prodotti collegati a più numeri della stessa espansione", async () => {
  const bp = (number, ...ids) => ({ fixed_properties: number ? { collector_number: number } : {}, card_market_ids: ids });
  const ct = {
    pokemonGameId: async () => 5,
    expansions: async () => [{ id: 9, name: "Set" }, { id: 10, name: "Promo" }],
    blueprints: async (e) => (e === 9 ? [bp("162", 200), bp("168", 200, 201), bp("043/100", 202), bp("43a", 202), bp(null, 203)] : [bp("7", 201)]),
  };
  const names = new Map();
  const none = new Map();
  const many = new Map();
  const out = await ctProducts(ct, names, none, many);
  // 201 ha un numero per espansione, 202 è la 43 in due stampe: solo il 200 è di due carte.
  assert.deepEqual([...many], [[200, ["162", "168"]]]);
  assert.deepEqual([...none], [[203, 9]]);
  assert.equal(out.get(200).number, "168");
});

test("tabella a mano: prodotti giusti e prodotti confermati; se manca o è scritta male si va avanti", async () => {
  const p = [
    { idProduct: 281901, name: "Gengar Spirit Link (2-pack)", idExpansion: 1521 }, { idProduct: 281902, name: "Gengar Spirit Link", idExpansion: 1521 },
    { idProduct: 281814, name: "Pyroar (Theme Deck)", idExpansion: 1521 }, { idProduct: 281815, name: "Pyroar [Flare Command | Inferno Onrush]", idExpansion: 1521 },
    { idProduct: 918932, name: "Delicious Onigiri", idExpansion: 6704 },
    // Carta e versione gigante con lo stesso nome nei promo: senza CardTrader non si sa quale sia la carta.
    { idProduct: 397969, name: "Reshiram & Charizard GX [Outrage | Flare Strike | Double Blaze GX]", idExpansion: 1757 },
    { idProduct: 576719, name: "Reshiram & Charizard GX [Outrage | Flare Strike | Double Blaze GX]", idExpansion: 1757 },
    { idProduct: 576722, name: "Reshiram & Charizard GX [Outrage | Flare Strike | Double Blaze GX]", idExpansion: 1757 },
    { idProduct: 369468, name: "Pikachu & Zekrom GX [Full Blitz | Tag Bolt GX]", idExpansion: 1757 },
    { idProduct: 576720, name: "Pikachu & Zekrom GX [Full Blitz | Tag Bolt GX]", idExpansion: 1757 },
    { idProduct: 281319, name: "Venusaur EX [Poison Powder | Jungle Hammer]", idExpansion: 1612 },
    { idProduct: 291579, name: "Venusaur EX [Poison Powder | Jungle Hammer]", idExpansion: 1612 },
  ];
  const promo = [carta("smp", "SM247", "Reshiram & Charizard GX", 397969), carta("smp", "SM248", "Pikachu & Zekrom GX", 369468), carta("xyp", "XY123", "Venusaur EX", 281319)];
  const list = [carta("xy4", 95, "Gengar Spirit Link", 281901), carta("xy4", 12, "Pyroar", 281814, ["Inferno Onrush"]), carta("me06", 101, "Tasty Rice Ball", 918932), ...promo];
  // Senza tabella: il 2-pack e il mazzo restano, e la carta tradotta in un altro modo perde il suo prodotto.
  assert.deepEqual(findFixes(list, p).fix, { "me06-101": { 918932: 0 } });
  // La tabella vera del repository.
  const { manual, warning } = await loadManual();
  assert.equal(warning, null);
  const { fix, stats, log } = findFixes(list, p, new Map(), { manual });
  assert.deepEqual(fix, {
    "xy4-95": { 281901: 281902 }, "xy4-12": { 281814: 281815 },
    // Promo col prodotto di un'altra carta (28 dicembre 2026): la carta, non la versione gigante con lo stesso nome.
    "smp-SM247": { 397969: 576719 }, "smp-SM248": { 369468: 576720 }, "xyp-XY123": { 281319: 291579 },
  });
  assert.equal(conta(stats, "a mano"), "a mano: 5");
  assert.ok(log.includes('xy4-95 Gengar Spirit Link (95): 281901 "Gengar Spirit Link (2-pack)" -> 281902 "Gengar Spirit Link" (a mano)'));
  assert.equal(log.some((l) => l.startsWith("!")), false);
  // TCGdex ha corretto la carta: non si tocca, e il registro dice che la riga si può togliere.
  const later = findFixes([carta("xy4", 95, "Gengar Spirit Link", 281902), ...list.slice(1)], p, new Map(), { manual });
  assert.equal(later.fix["xy4-95"], undefined);
  assert.ok(later.log.some((l) => l.startsWith("! cardmarket-a-mano.json: xy4-95 281901 -> 281902 non applicata")));
  // File mancante, rovinato o con righe scritte male: nessuna eccezione, una riga «!».
  const missing = async () => { throw new Error("ENOENT"); };
  for (const read of [missing, async () => "{", async () => "[]", async () => '{"carte":{"xy4-95":5}}', async () => '{"carte":{"xy4-95":[{"da":281901}]}}', async () => '{"conferma":{"a":[null]}}']) {
    const bad = await loadManual("x", read);
    assert.equal(bad.manual, null);
    assert.match(bad.warning, /^! cardmarket-a-mano\.json non letta \(/);
    assert.deepEqual(findFixes(list, p, new Map(), { manual: bad.manual }).fix, { "me06-101": { 918932: 0 } });
  }
});
