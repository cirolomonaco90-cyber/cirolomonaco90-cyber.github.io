import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSection, cleanName, nameKey, lorcanaSection, lorcanaSetCode, isPocketSet, fromLorcast, mergeSpellings, lorcanaArtist, MANUAL_PATH } from "../src/illustratori.js";

test("nomi di TCGdex scritti in più modi: uno solo", () => {
  assert.equal(cleanName('"Big Mama" Tagawa"'), '"Big Mama" Tagawa');
  assert.equal(cleanName('"Big Mama" Tagawa"Big Mama" Tagawa'), '"Big Mama" Tagawa');
  assert.equal(cleanName("  Ken   Sugimori "), "Ken Sugimori");
  assert.equal(nameKey("Saino Misaki"), nameKey("saino misaki"));
  assert.equal(nameKey('"Big Mama" Tagawa"'), nameKey('"Big Mama" Tagawa'));
  assert.notEqual(nameKey("Ken Sugimori"), nameKey("Sugimori"));
});

test("illustratori da chi ha più carte, carte dal set più recente, copertina la carta che vale di più", () => {
  const img = (p) => `https://assets.tcgdex.net/en/${p}`;
  const s = buildSection([
    { raw: "Mitsuhiro Arita", cards: [{ id: "base1-4", image: img("base/base1/4") }, { id: "sv1-10", image: img("sv/sv1/10") }, { id: "base1-58" }] },
    { raw: "saino misaki", cards: [{ id: "sv1-1", image: img("sv/sv1/1") }] },
    { raw: "Saino Misaki", cards: [{ id: "sv1-1", image: img("sv/sv1/1") }, { id: "sv1-2", image: img("sv/sv1/2") }, { id: "sv1-11", image: img("sv/sv1/11") }, { id: "base1-9" }] },
    { raw: "Solo Pocket", cards: [{ id: "A1-001", image: img("tcgp/A1/001") }, { id: "P-A-005" }] },
    { raw: "Vuoto", cards: [] },
  ], { order: new Map([["base1", 0], ["sv1", 10]]), price: new Map([["base1-4", 350], ["sv1-10", 2]]) });
  assert.deepEqual(s.n, ["Saino Misaki", "Mitsuhiro Arita"]);
  // Set più recente prima, e dentro il set i numeri in ordine (2 prima di 11).
  assert.deepEqual(s.c, ["sv1-1 sv1-2 sv1-11 base1-9", "sv1-10 base1-4 base1-58"]);
  // Arita: la carta col prezzo più alto; Misaki: nessun prezzo, la più recente con la foto.
  assert.deepEqual(s.f, ["en/sv/sv1/1", "en/base/base1/4"]);
  // TCGdex non distingue maiuscole e minuscole: "Saino Misaki" e "saino misaki" sono una richiesta sola, niente in q.
  assert.deepEqual(s.q, {});
});

test("due scritture davvero diverse restano tutte e due da chiedere", () => {
  const s = buildSection([
    { raw: '"Big Mama" Tagawa', cards: [{ id: "basep-40" }, { id: "basep-41" }] },
    { raw: '"Big Mama" Tagawa"', cards: [{ id: "ex4-72" }] },
  ]);
  assert.deepEqual(s.n, ['"Big Mama" Tagawa']);
  assert.equal(s.c[0].split(" ").length, 3);
  assert.deepEqual(s.q[0].sort(), ['"big mama" tagawa', '"big mama" tagawa"']);
  assert.deepEqual(s.f, [""]);
});

test("set di TCG Pocket riconosciuti come nell'app", () => {
  for (const id of ["A1", "A2b", "B2", "P-A"]) assert.ok(isPocketSet(id), id);
  for (const id of ["base1", "sv03.5", "S4a", "SV2a", "XY2", "PMCG1"]) assert.ok(!isPocketSet(id), id);
});

test("Lorcana: set e numero con lo stesso nome, promo dal loro gruppo, il resto solo se il disegno è uno", () => {
  assert.equal(lorcanaSetCode("ch1"), "1");
  assert.equal(lorcanaSetCode("lor12"), "12");
  assert.equal(lorcanaSetCode("quest2"), "Q2");
  assert.equal(lorcanaSetCode("promos"), null);
  const all = { cards: [
    { setCode: "1", number: 41, fullName: "Elsa - Snow Queen", artists: ["Nicholas Kole"] },
    { setCode: "1", number: 207, fullName: "Elsa - Spirit of Winter", artists: ["Matthew Robert Davies"] },
    { setCode: "1", number: 42, fullName: "Elsa - Spirit of Winter", artists: ["Brian Weisz"] },
    { setCode: "2", number: 6, fullName: "HeiHei - Peckish Pal", artistsText: "Veronica Di Lorenzo / Livio Cacciatore" },
    { setCode: "1", number: 23, fullName: "Stitch - Rock Star", artists: ["Simangaliso Sibaya"] },
    { setCode: "1", number: 23, promoGrouping: "P1", fullName: "Stitch - Rock Star", artists: ["Altro Disegno"] },
    { setCode: "3", number: 5, fullName: "Pluto - Friendly Pooch", artists: ["Grace Tran"] },
    { setCode: "1", number: 21, fullName: "Stitch - Carefree Surfer", artists: ["Marcel Berg"], rarity: "legendary" },
    { setCode: "9", number: 24, fullName: "Stitch - Carefree Surfer", artists: ["Marcel Berg"], rarity: "legendary" },
    { setCode: "1", number: 206, fullName: "Stitch - Carefree Surfer", artists: ["Milica Celikovic"], rarity: "enchanted" },
  ] };
  const catalog = {
    sets: [{ id: 1, code: "ch1" }, { id: 2, code: "lor2" }, { id: 3, code: "promos" }, { id: 4, code: "lcp" }, { id: 5, code: "lor3" },
      { id: 6, code: "err-lorcana" }],
    cards: [
      { id: 100, n: "Elsa - Snow Queen", num: "041", s: 1 },
      { id: 101, n: "Elsa - Spirit of Winter", num: "207", s: 1 },
      { id: 102, n: "HeiHei - Peckish Pal", num: "6", s: 2 },
      { id: 103, n: "Stitch - Rock Star", num: "23", s: 3 },
      // Promo che LorcanaJSON non ha in quel gruppo, con due disegni diversi nei suoi dati: nessun illustratore.
      { id: 104, n: "Stitch - Rock Star", num: "9", s: 4 },
      // Nessun abbinamento per numero, ma il nome ha un disegno solo: quello.
      { id: 105, n: "Pluto - Friendly Pooch", num: "77", s: 4 },
      // Errore di stampa: la stampa normale (l'Enchanted ha un altro disegno e non conta).
      { id: 109, n: "Stitch - Carefree Surfer", num: "016", s: 6 },
      // Fuori dalle Errata Cards l'Enchanted conta: due disegni, nessun illustratore.
      { id: 110, n: "Stitch - Carefree Surfer", num: "30", s: 3 },
      // Stesso numero di un'altra carta: il nome diverso scarta l'abbinamento.
      { id: 106, n: "Mickey Mouse - Detective", num: "41", s: 1 },
    ],
  };
  const s = lorcanaSection(catalog, all);
  const of = (name) => s.c[s.n.indexOf(name)];
  assert.equal(of("Nicholas Kole"), "100");
  assert.equal(of("Matthew Robert Davies"), "101");
  assert.equal(of("Veronica Di Lorenzo"), "102");
  assert.equal(of("Livio Cacciatore"), "102");
  assert.equal(of("Altro Disegno"), "103");
  assert.equal(of("Grace Tran"), "105");
  assert.equal(of("Marcel Berg"), "109");
  assert.equal(s.matched, 6);
  assert.equal(s.total, 9);
  for (const id of ["104", "106", "110"]) assert.ok(!s.c.join(" ").split(" ").includes(id), id);
});

test("Lorcana da Lorcast: set principali per numero, promo per gruppo, più illustratori in una voce", () => {
  const all = fromLorcast([
    { set: { code: "1" }, cards: [{ name: "Elsa", version: "Snow Queen", collector_number: "41", illustrators: ["Nicholas Kole"], rarity: "Super_rare" }] },
    { set: { code: "Q3" }, cards: [{ name: "Pooh", version: "Hunny Wizard", collector_number: "2", illustrators: ["Alice Pisoni / Whitney Pollett"] }] },
    { set: { code: "P1" }, cards: [{ name: "Let It Go", version: null, collector_number: "9", illustrators: ["Ana Maria"] }, { name: "X", collector_number: "senza", illustrators: ["Y"] }] },
  ]);
  assert.deepEqual(all.cards, [
    { fullName: "Elsa - Snow Queen", artists: ["Nicholas Kole"], setCode: "1", number: 41, rarity: "super_rare" },
    { fullName: "Pooh - Hunny Wizard", artists: ["Alice Pisoni", "Whitney Pollett"], setCode: "Q3", number: 2 },
    { fullName: "Let It Go", artists: ["Ana Maria"], promoGrouping: "P1", number: 9 },
  ]);
});

test("stesso illustratore scritto in più modi: una voce sola; persone diverse con nomi vicini restano due", () => {
  const m = new Map([
    ["Jochem van Gool", Array.from({ length: 30 }, (_, i) => i)],
    ["Jochem Van Gool", [100, 101]],
    ["Jochem van Goor", [102]],
    ["Livio Cacciatore", Array.from({ length: 40 }, (_, i) => 200 + i)],
    ["Livio Caciattore", [300]],
    ["Michela Cacciatore", [400, 401]],
  ]);
  const rows = Object.fromEntries(mergeSpellings(m).map(([n, ids]) => [n, ids.length]));
  assert.deepEqual(rows, { "Livio Cacciatore": 41, "Jochem van Gool": 33, "Michela Cacciatore": 2 });
});

test("Lorcana, tabella a mano: il nome letto sulla carta vince sugli abbinamenti automatici e riempie le carte senza fonte", () => {
  const all = { cards: [
    { setCode: "1", number: 41, fullName: "Elsa - Snow Queen", artists: ["Nicholas Kole"] },
    // Un solo disegno col nome in tutte le fonti: la regola 6 lo darebbe anche alla promo C3 col disegno nuovo.
    { setCode: "1", number: 7, fullName: "Ursula - Deceiver", artists: ["Lisanne Koeteeuw"] },
  ] };
  const catalog = {
    sets: [{ id: 1, code: "ch1" }, { id: 4, code: "lcp" }, { id: 7, code: "quest1" }],
    cards: [
      { id: 100, n: "Elsa - Snow Queen", num: "041", s: 1 },
      { id: 200, n: "Ursula - Deceiver", num: "014", s: 4, v: "14/C3 | Foil" },
      { id: 300, n: "Ursula's Stolen Trident", num: "031", s: 7 },
      { id: 400, n: "Typhoon", num: "027", s: 7 },
    ],
  };
  const manual = {
    carte: {
      200: { illustratori: ["Ian MacDonald"], carta: "Ursula - Deceiver", set: "Lorcana Challenge Promos", prova: "letto sulla foto" },
      300: { illustratori: ["Jonathan Livslyst"] },
      400: { illustratori: ["L. Giammichele", "Leonardo Giammichele"] },
    },
    unisci: { "L. Giammichele": "Leonardo Giammichele" },
  };
  // Senza tabella: la promo prende il disegno della stampa normale, l'avventura nulla.
  const before = lorcanaSection(catalog, all);
  assert.equal(before.c[before.n.indexOf("Lisanne Koeteeuw")], "200");
  assert.equal(before.matched, 2);
  const s = lorcanaSection(catalog, all, manual);
  const of = (name) => s.c[s.n.indexOf(name)];
  assert.equal(of("Nicholas Kole"), "100");
  assert.equal(of("Ian MacDonald"), "200");
  assert.equal(of("Jonathan Livslyst"), "300");
  // Lo stesso nome scritto in due modi nella stessa carta: una voce sola, la carta una volta.
  assert.equal(of("Leonardo Giammichele"), "400");
  assert.ok(!s.n.includes("Lisanne Koeteeuw"));
  assert.ok(!s.n.includes("L. Giammichele"));
  assert.equal(s.matched, 4);
});

test("Lorcana, nomi della stessa persona scritti in più modi: uno solo, per esteso", () => {
  const unisci = { "R. La Barbera": "Rosa la Barbera", "Lady Shalirin": "LadyShalirin", "Ladyschalin": "LadyShalirin" };
  // Maiuscole, spazi doppi e accenti composti in due modi ("Tözüm" in NFC e NFD) non contano.
  assert.equal(lorcanaArtist("R. la  Barbera", unisci), "Rosa la Barbera");
  assert.equal(lorcanaArtist("lady shalirin", unisci), "LadyShalirin");
  assert.equal(lorcanaArtist("Ladyschalin", unisci), "LadyShalirin");
  assert.equal(lorcanaArtist("Defne To\u0308zu\u0308m"), "Defne T\u00f6z\u00fcm");
  assert.equal(lorcanaArtist("Rosa la Barbera", unisci), "Rosa la Barbera");
  // Chi non è nella tabella resta com'è.
  assert.equal(lorcanaArtist("Michela Cacciatore", unisci), "Michela Cacciatore");
  const all = { cards: [
    { setCode: "1", number: 25, fullName: "Be Our Guest", artistsText: "R. La Barbera / L. Giammichele" },
    { setCode: "9", number: 31, fullName: "Be Our Guest", artists: ["Rosa la Barbera", "Leonardo Giammichele"] },
  ] };
  const catalog = { sets: [{ id: 1, code: "ch1" }, { id: 9, code: "lor9" }], cards: [
    { id: 1, n: "Be Our Guest", num: "25", s: 1 }, { id: 2, n: "Be Our Guest", num: "31", s: 9 },
  ] };
  const s = lorcanaSection(catalog, all, { unisci: { ...unisci, "L. Giammichele": "Leonardo Giammichele" } });
  assert.deepEqual(s.n, ["Leonardo Giammichele", "Rosa la Barbera"]);
  assert.deepEqual(s.c.map((c) => c.split(" ").sort().join(" ")), ["1 2", "1 2"]);
});

test("tabella a mano degli illustratori Lorcana: completa, con la prova, senza catene di unioni", () => {
  const t = JSON.parse(fs.readFileSync(MANUAL_PATH, "utf8"));
  assert.equal(t.v, 1);
  const carte = Object.entries(t.carte);
  assert.ok(carte.length >= 100);
  for (const [id, c] of carte) {
    assert.match(id, /^\d+$/, id);
    assert.ok(Array.isArray(c.illustratori) && c.illustratori.length, id);
    for (const n of c.illustratori) assert.equal(n, cleanName(n), `${id}: ${n}`);
    assert.ok(c.carta && c.set, id);
    assert.match(c.prova, /letto sulla foto il 17\/12\/2026/, id);
  }
  // Le promo C2, C3 e CC2 abbinate col solo nome a un disegno di un'altra stampa (lette sulle carte).
  const of = (id) => t.carte[id]?.illustratori.join(" / ");
  assert.equal(of(412621), "Ian MacDonald");
  assert.equal(of(414630), "Ian MacDonald");
  assert.equal(of(412640), "Sebastian Lozano");
  assert.equal(of(412648), "Brian Weisz / Juan Diego León");
  assert.equal(of(406637), "Daniel Rodriguez");
  assert.equal(of(425488), "Nicola Saviori / Raquel Villanueva / Juan Diego León");
  // Foto tagliata: la carta resta come la abbina Lorcast; le Mickey giuste non servono.
  for (const id of [425492, 295753, 412625, 412627]) assert.equal(t.carte[id], undefined, id);
  // Ogni unione porta a un nome finale, che non è a sua volta da unire.
  const keys = new Set(Object.keys(t.unisci).map((k) => nameKey(k.normalize("NFC"))));
  for (const [from, to] of Object.entries(t.unisci)) {
    assert.notEqual(nameKey(from), nameKey(to), from);
    assert.ok(!keys.has(nameKey(to.normalize("NFC"))), `${from} -> ${to}`);
  }
  // I nomi della tabella delle carte sono già quelli finali.
  for (const [id, c] of carte) for (const n of c.illustratori) assert.ok(!keys.has(nameKey(n.normalize("NFC"))), `${id}: ${n}`);
});
