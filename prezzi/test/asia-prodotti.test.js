import test from "node:test";
import assert from "node:assert/strict";
import { cmCardName, correctAsia, correctJaProducts, loadManualAsia, swappedRows } from "../src/asia-prodotti.js";
import { cardmarketPrices } from "../src/asia-vuoti.js";
import { buildCmPrices } from "../src/cm-prezzi.js";

const row = (num, name, cm) => [num, name, null, 1, null, cm, 5, 6, null, null];
const card = (id, name, cm) => ({ id, set: id.slice(0, id.lastIndexOf("-")), localId: id.slice(id.lastIndexOf("-") + 1), name, cm, vd: ["normal:"], fl: "nR" });

/** Un set di 30 carte: prodotti TCGdex da [a] in su, CardTrader da [b] in su. */
function makeSet(set, expA, a, expB = expA, b = a) {
  const cards = [];
  const rows = [];
  const singles = [];
  for (let i = 1; i <= 30; i++) {
    const n = String(i).padStart(3, "0");
    cards.push(card(`${set}-${n}`, `ポケモン${i}`, a + i));
    rows.push(row(n, `Pokemon ${i}`, b + i));
    singles.push([a + i, { name: `Pokemon ${i} [Attacco]`, idExpansion: expA }], [b + i, { name: `Pokemon ${i} [Attacco]`, idExpansion: expB }]);
  }
  return { cards, rows, singles };
}
const asiaOf = (sets) => ({ sets: Object.fromEntries(Object.keys(sets).map((k) => [k, k.toLowerCase()])), cards: Object.fromEntries(Object.entries(sets).map(([k, r]) => [k.toLowerCase(), r])) });

test("set giapponese coi prodotti di un'altra edizione: quelli dell'espansione giapponese di CardTrader (M6a)", () => {
  const m6a = makeSet("M6a", 6603, 908178, 6602, 907764);
  const { cards, changes } = correctJaProducts(m6a.cards, { asia: asiaOf({ M6a: m6a.rows }), singles: new Map(m6a.singles) });
  assert.equal(changes.length, 30);
  assert.equal(cards[0].cm, 907765);
  assert.equal(changes[0].rule, "set di un'altra edizione");
  // Solo qualche carta diversa, con gli stessi nomi: non è un'altra edizione del set, resta TCGdex.
  const few = m6a.cards.map((c, i) => (i < 5 ? c : { ...c, cm: 907765 + i }));
  assert.equal(correctJaProducts(few, { asia: asiaOf({ M6a: m6a.rows }), singles: new Map(m6a.singles) }).changes.filter((x) => x.rule === "set di un'altra edizione").length, 0);
});

test("carte giapponesi scambiate e prodotti di una promo omonima; mai seguire CardTrader quando sbaglia lui", () => {
  const s = makeSet("SV9a", 6037, 1000);
  const singles = new Map([...s.singles, [778391, { name: "Yanma [Silent Wing]", idExpansion: 5212 }], [1002, { name: "Yanma [Whirlwind | Razor Wing]", idExpansion: 6037 }]]);
  s.rows[1] = row("002", "Yanma", 1002);
  s.cards[1] = card("SV9a-002", "ヤンヤンマ", 778391);
  // Scambiate su TCGdex: 003 e 004. Il nome giapponese è noto da un altro set.
  s.cards[2].cm = 1004;
  s.cards[3].cm = 1003;
  // Scambiate su CardTrader (SV9-008 e 009): TCGdex ha il prodotto col nome giusto.
  s.rows[4] = row("005", "Pokemon 5", 1006);
  s.rows[5] = row("006", "Pokemon 6", 1005);
  // Due stampe omonime col prodotto diverso (SV1a-027 e 028): nessuna prova.
  singles.set(1007, { name: "Quaxly [Reckless Charge]", idExpansion: 6037 }).set(1008, { name: "Quaxly [Apply Gel]", idExpansion: 6037 });
  s.rows[6] = row("007", "Quaxly", 1008);
  s.rows[7] = row("008", "Quaxly", 1007);
  s.cards[6].name = s.cards[7].name = "クワッス";
  const other = [card("S1-001", "ポケモン3", 2001), card("S1-002", "ポケモン4", 2002), card("S1-003", "ポケモン5", 2003)];
  singles.set(2001, { name: "Pokemon 3 [Altro]", idExpansion: 9 }).set(2002, { name: "Pokemon 4", idExpansion: 9 }).set(2003, { name: "Pokemon 5", idExpansion: 9 });
  const asia = asiaOf({ SV9a: s.rows, S1: [row("001", "Pokemon 3", 2001), row("002", "Pokemon 4", 2002), row("003", "Pokemon 5", 2003)] });
  const { changes, log } = correctJaProducts([...s.cards, ...other], { asia, singles });
  assert.deepEqual(changes, [
    { id: "SV9a-002", from: 778391, to: 1002, rule: "prodotto fuori dal set" },
    { id: "SV9a-003", from: 1004, to: 1003, rule: "carta scambiata" },
    { id: "SV9a-004", from: 1003, to: 1004, rule: "carta scambiata" },
  ]);
  assert.match(log[0], /senza una prova.*SV9a-005.*SV9a-007/);
  // Senza un'altra carta che dica il nome giapponese, le scambiate restano come sono.
  assert.deepEqual(correctJaProducts(s.cards, { asia, singles }).changes.map((x) => x.id), ["SV9a-002"]);
  // Senza il catalogo asiatico o quello Cardmarket non si corregge nulla.
  assert.equal(correctJaProducts(s.cards, { asia, singles: null }).changes.length, 0);
  assert.equal(correctJaProducts(s.cards, { singles }).changes.length, 0);
});

test("Neo Destiny giapponese: la carta Allenatore non prende lo Shining con lo stesso id, ha il suo prodotto a mano", async () => {
  const { manual, warning } = await loadManualAsia();
  assert.equal(warning, null);
  const shining = { id: "neo4-107", set: "neo4", localId: "107", name: "Shining Charizard", cm: 274759, vd: ["holo:274759", "holo:274759|stamp:1st-edition"], fl: "h1R" };
  const evil = { ...card("neo4-107", "チームロケットの邪悪な行為", null), vd: ["normal:"] };
  const guide = { priceGuides: [{ idProduct: 274759, trend: 1389.7 }, { idProduct: 606899, trend: 2.6 }] };
  const { out, stats, jaLog } = buildCmPrices([shining], guide, [evil], { asiaManual: manual });
  assert.equal(out.j["neo4-107"], "606899;:nR");
  assert.equal(out.c["neo4-107"], "274759;holo:274759;holo:274759|stamp:1st-edition;:h1R");
  assert.deepEqual(out.p[606899], [0, 0, 2.6]);
  assert.equal(stats.jaFixed, 1);
  // Le altre righe della tabella, che qui non trovano la loro carta, sono segnalate.
  assert.match(jaLog[0], /^! asia-a-mano.json: 17 prodotti/);
  // Anche senza la tabella, niente dall'inglese.
  assert.equal(buildCmPrices([shining], guide, [evil]).out.j["neo4-107"], ";:nR");
  // Quando TCGdex darà un prodotto suo, la riga non vale più.
  assert.equal(buildCmPrices([shining], guide, [{ ...evil, cm: 700000 }], { asiaManual: manual }).out.j["neo4-107"], "700000;:nR");
});

test("prodotti scambiati su CardTrader nel catalogo asiatico: solo i giri chiusi (CSV2C)", () => {
  const singles = new Map([
    [823943, { name: "Skeledirge ex [Vitality Song | Burning Voice]" }], [823944, { name: "Paldean Tauros [Raging Horns | Aqua Dive]" }],
    [823979, { name: "Spoink [Splash | Ram]" }], [823980, { name: "Grumpig [Powerful Steps]" }], [823981, { name: "Latias [Mist Float]" }], [823982, { name: "Drifloon [Gust]" }],
    [825444, { name: "Basic Lightning Energy" }], [783548, { name: "Barboach [Amnesia | Tackle]" }],
  ]);
  const rows = [
    row("021", "Skeledirge ex", 823944), row("022", "Paldean Tauros", 823943),
    row("057", "Spoink", 823982), row("058", "Grumpig", 823981), row("059", "Latias", 823980), row("060", "Drifloon", 823979),
    // Traduzione diversa del nome: non è uno scambio.
    row("128", "Lightning Energy", 825444),
  ];
  assert.deepEqual(swappedRows(rows, singles).map((x) => [x.num, x.to]), [["021", 823943], ["022", 823944], ["057", 823979], ["058", 823980], ["059", 823981], ["060", 823982]]);
  // Due carte con lo stesso nome tra le sbagliate: non si sa a quale va il prodotto.
  assert.deepEqual(swappedRows([rows[0], rows[1], row("100", "Skeledirge ex", 823980)], singles).map((x) => x.num), []);

  const data = { sets: { CSV2C: "csv2", PCG2: "cbs" }, totals: { "CSV2C@zh-cn": 128, "PCG2@ja": 82 }, cards: { csv2: rows, cbs: [row("030", "Barbaracle", 783548)] }, en: { PCG2: { 30: "Barbaracle", 31: "Whiscash" } } };
  const manual = { prodotti: {}, nomi: { cbs: { "030": { da: "Barbaracle", a: "Barboach" } } } };
  const log = correctAsia(data, singles, manual);
  assert.equal(log.length, 7);
  assert.equal(data.cards.csv2[0][5], 823943);
  // Tendenza e media del prodotto di prima tolte: le scrive il listino del giorno.
  assert.deepEqual(data.cards.csv2[0].slice(5, 8), [823943, null, null]);
  cardmarketPrices(data, new Map([[823943, { trend: 0.36, avg30: 0.4 }]]));
  assert.deepEqual(data.cards.csv2[0].slice(5, 8), [823943, 0.36, 0.4]);
  assert.equal(data.cards.cbs[0][1], "Barboach");
  assert.deepEqual(data.en.PCG2, { 30: "Barboach", 31: "Whiscash" });
  // La notte dopo il file è già corretto: niente da fare e niente da dire.
  assert.deepEqual(correctAsia(data, singles, manual), []);
});

test("tabella a mano asiatica scritta male o mancante: si va avanti con una riga «!»", async () => {
  assert.equal(cmCardName("Shaymin ◇ [Flower Storm | Prism]"), "shaymin");
  for (const read of [async () => "{", async () => '{"prodotti":{"x":[{"da":1}]},"nomi":{}}', async () => { throw new Error("ENOENT"); }]) {
    const { manual, warning } = await loadManualAsia("x", read);
    assert.equal(manual, null);
    assert.match(warning, /^! asia-a-mano.json non letta/);
  }
});

test("catalogo asiatico o prodotti Cardmarket non letti: le carte giapponesi tengono i prodotti pubblicati ieri", async () => {
  const { previousJaProducts } = await import("../src/asia-prodotti.js");
  const { manual } = await loadManualAsia();
  // Ieri: M6a-137 corretta, SV9a-002 corretta, neo4-107 con lo Shining inglese (file di prima delle correzioni).
  const previous = previousJaProducts({ j: { "M6a-137": "900137;:nR", "SV9a-002": "816655", "x-1": ";:nR", "x-2": "11,12" }, jt: { "neo4-107": "274759|t:3;:nR" } });
  assert.deepEqual([...previous], [["M6a-137", [900137]], ["SV9a-002", [816655]], ["x-2", [11, 12]], ["neo4-107", [274759]]]);
  const cards = [card("M6a-137", "リザードン", 910137), card("SV9a-002", "ヤンヤンマ", 778391), card("neo4-107", "チームロケットの邪悪な行為", null), card("x-1", "ニャース", 5), card("x-2", "ピカチュウ", 13), card("x-3", "ミュウ", 7)];
  const singles = new Map([[910137, { name: "Charizard", idExpansion: 6603 }]]);
  const asia = { sets: {}, cards: {} };
  for (const opt of [{ asia, singles: null }, { asia: null, singles }, {}]) {
    const { cards: out, changes, log } = correctJaProducts(cards, { ...opt, manual, previous });
    // La tabella a mano vale anche qui (neo4-107); una carta che ieri non aveva prodotto (o non c'era) prende quello di oggi.
    assert.deepEqual(out.map((c) => c.cm), [900137, 816655, 606899, 5, 12, 7]);
    assert.equal(out[4].cm2, 11);
    assert.equal(changes.filter((x) => x.rule === "prodotto pubblicato ieri").length, 3);
    assert.match(log.at(-1), /prodotto pubblicato ieri 3/);
  }
  // Con tutte e due le fonti il file di ieri non conta.
  assert.equal(correctJaProducts(cards, { asia, singles, manual, previous }).cards[0].cm, 910137);
  // E dal programma: buildCmPrices lo passa.
  assert.equal(buildCmPrices([], { priceGuides: [] }, [cards[0]], { previousJa: previous }).out.j["M6a-137"], "900137;:nR");
});
