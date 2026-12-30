import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isWorn } from "../src/topps-regole.js";
import { groups, split, queryOf, buildCatalog, plan, finishOf, gradeOf, setOk, checklistOk, filmCardOk, priceOf, pruneState, aloneOk, dropSharedListings, dropLonePrices, marketsOf, REFRESH_DAYS } from "../src/topps.js";

// Elenco vero delle carte (scripts/topps-elenco.py): 13 set, ogni versione una stampa a sé.
const data = JSON.parse(fs.readFileSync(new URL("../dati/topps-pokemon.json", import.meta.url), "utf8"));
const list = groups(data);
const group = (key) => list.find((g) => g.key === key);
const item = (title, price, currency = "USD") => ({ title, price, currency, image: `https://i.ebayimg.com/images/g/x/s-l225.jpg?${title.length}` });
const finishOfId = (id) => data.cards.find((c) => String(c.id) === String(id)).v ?? "Normale";

test("elenco: 13 set, le carte base con le loro versioni, gli id tutti diversi", () => {
  assert.equal(data.sets.length, 13);
  const ids = data.cards.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  // Charizard #6 della serie 1: normale, foil argento, foil arcobaleno; nei Chrome Standard, Spectra, Sparkle, Tekno.
  assert.deepEqual(group("1|Base|6").prints.map((p) => p.v ?? null), [null, "Silver Foil", "Rainbow Foil"]);
  assert.deepEqual(group("6|Base|6").prints.map((p) => p.v ?? null), [null, "Spectra", "Sparkle", "Tekno"]);
  // Le carte speciali (die-cut, adesivi, trasparenti) hanno una versione sola.
  assert.equal(group("2|Clear|PC3").prints.length, 1);
  assert.equal(group("2|Clear|PC3").n, "Charizard");
});

// Titoli veri di eBay USA del 22 novembre 2026 (ricerca "topps pokemon charizard 6").
const charizard = [
  item("1999 Topps Pokemon Charizard #6 TV Animation Series 1 Non Foil Vintage", 13.99),
  item("Charizard #6 Topps Trading Cards Series 1 Pokemon Near Mint", 25),
  item("1999 Topps Pokemon TV Animation Series 1 Charizard #6 Rainbow Holo Foil Rare", 525),
  item("1999 Topps Pokemon TV Series 1 Charizard #6 FOIL - NM", 199),
  item("2000 TOPPS CHROME POKEMON T.V. SPECTRA #6 CHARIZARD PSA 6", 1200),
  item("Charizard #6 (E6) 1999 Topps Pokemon the Movie Edt E6 - Topps Pokemon the Movie", 53),
  item("1999 Topps Pokemon Charizard E6/12 Stage 3 Black Logo Non Holo NM", 29.99),
  item("2000 Topps Pokemon #06 Charizard PC3 PSA 8 Clear Acetate", 200),
  item("1999 Topps Pokemon TV Animation Edition #6 Charizard PSA 9 Mint", 250),
  item("Topps Charizard Charmeleon & Charmander Pokemon Cards 1999 Non Holo Set", 20),
  item("POKEMON TOPPS CHROME SERIES 1 TEKNO CHARIZARD #6 CARD 2000 8\"x10\" Photograph", 14.95),
  item("2000 Charizard #6 NM/LP Topps Chrome Pokemon Card", 400),
];

test("una ricerca divisa per set, versione e voto: niente film, trasparenti, Chrome, set o fotografie nella carta base", () => {
  const r = split(charizard, group("1|Base|6"), { market: "US", usdPerEur: 1.1 });
  const by = Object.fromEntries(Object.entries(r).map(([id, b]) => [finishOfId(id), b]));
  assert.deepEqual(by.Normale.en, [12.72, 22.73]); // dollari / 1,1
  assert.deepEqual(by.Normale["en|g:PSA 9"], [227.27]);
  assert.deepEqual(by["Silver Foil"].en, [180.91]);
  assert.deepEqual(by["Rainbow Foil"].en, [477.27]);
  // Il Chrome Spectra va alla stampa Spectra del Chrome, la copia "NM/LP" (rovinata) fuori, la fotografia fuori.
  const chrome = split(charizard, group("6|Base|6"), { market: "US", usdPerEur: 1.1 });
  const cb = Object.fromEntries(Object.entries(chrome).map(([id, b]) => [finishOfId(id), b]));
  assert.deepEqual(Object.keys(cb), ["Spectra"]);
  assert.deepEqual(cb.Spectra["en|g:PSA 6"], [1090.91]);
  // La E6 del primo film e la trasparente PC3 alle loro carte.
  const e6 = split(charizard, group("4|Evolution|E6"), { market: "US", usdPerEur: 1.1 });
  assert.equal(Object.values(e6).flatMap((b) => b.en ?? []).length, 2);
  const pc3 = split(charizard, group("2|Clear|PC3"), { market: "US", usdPerEur: 1.1 });
  assert.deepEqual(Object.values(pc3)[0]["en|g:PSA 8"], [181.82]);
});

test("su eBay.it valgono solo le lingue europee scritte nel titolo", () => {
  const items = [
    item("Pokemon Topps TV Animation Charizard #6 ITA serie 1", 30, "EUR"),
    item("Pokemon Topps TV Animation Charizard #6 inglese", 40, "EUR"),
    item("Pokemon Topps TV Animation Charizard #6", 50, "EUR"),
    item("Topps Pokemon Glurak #6 TV Animation deutsch", 20, "EUR"),
  ];
  const r = split(items, group("1|Base|6"), { market: "IT", usdPerEur: 1.1 });
  const normal = Object.values(r)[0];
  assert.deepEqual(normal.it, [30]);
  assert.equal(normal.en, undefined);
  // Il nome tedesco (Glurak) non è quello inglese: quell'inserzione resta fuori (meglio senza prezzo che sbagliato).
  assert.equal(normal.de, undefined);
});

test("versioni e voti letti dal titolo", () => {
  assert.equal(finishOf("1999 Topps Pokemon TV2 Pikachu #25 Foil", "foil3"), "Silver Foil");
  assert.equal(finishOf("Topps Pokémon Pikachu TV2 #25 TV Animation RAINBOW FOIL PSA 6", "foil3"), "Rainbow Foil");
  assert.equal(finishOf("1999 Topps Pokemon Charizard E6/12 Stage 3 Black Logo Non Holo NM", "foil3"), null);
  assert.equal(finishOf("2000 TOPPS CHROME POKEMON T.V. SPARKLE #6 CHARIZARD PSA 5", "chrome"), "Sparkle");
  assert.equal(finishOf("2000 Topps Chrome Pokemon Series 1 Charizard #6", "chrome"), null);
  assert.equal(gradeOf("Pokemon BGS 9.5 Charizard 6 Topps Chrome"), "BGS 9.5");
  assert.equal(gradeOf("Topps Pokemon TV Charizard graded"), "?");
  assert.equal(gradeOf("1999 Topps Pokemon TV #6 Charizard"), null);
  assert.ok(setOk("1999 TOPPS POKEMON THE MOVIE EDT FOIL #E6 CHARIZARD #6 PSA 9", "MOV1"));
  assert.ok(!setOk("1999 TOPPS POKEMON THE MOVIE EDT FOIL #E6 CHARIZARD #6 PSA 9", "MOV2"));
  assert.ok(!setOk("Pokemon Charizard Base Set 4/102", "TV1"), "senza Topps non è una Topps");
});

test("lingue dei set dalle fonti di catalogo: Series 1 anche in portoghese, Series 2 e 3 americane e Johto 1 solo inglesi", () => {
  const langs = Object.fromEntries(data.sets.map((s) => [s.code, s.l]));
  assert.deepEqual(langs.TV1, ["en", "it", "de", "fr", "es", "pt"]);
  assert.deepEqual(langs.TV2, ["en"]);
  assert.deepEqual(langs.TV3, ["en"]);
  assert.deepEqual(langs.JOH1, ["en"]);
  assert.deepEqual(langs.JOH3, ["en", "it", "de", "fr"]);
  assert.deepEqual(langs.EU2, ["fr", "it", "es", "pt"]);
  for (const code of ["MOV1", "MOV2", "CHR1", "CHR2", "JOH2", "ADV", "ADVC"]) assert.deepEqual(langs[code], ["en"], code);
});

test("Series 2 europea: 100 carte (checklist, 77-151, HV1-HV5, OR1-OR19), normale e foil argento, foto della carta americana", () => {
  const eu = data.cards.filter((c) => c.s === 13);
  const cards = [...new Set(eu.map((c) => `${c.r}|${c.num}`))];
  assert.equal(cards.length, 100);
  assert.equal(eu.length, 200);
  assert.equal(data.sets.find((s) => s.id === 13).n, 100);
  const nums = (r) => eu.filter((c) => c.r === r && !c.v).map((c) => c.num);
  assert.deepEqual(nums("Base"), Array.from({ length: 75 }, (_, i) => String(77 + i)));
  assert.deepEqual(nums("Heroes & Villains"), ["HV1", "HV2", "HV3", "HV4", "HV5"]);
  assert.deepEqual(nums("Orange Islands"), Array.from({ length: 19 }, (_, i) => `OR${i + 1}`));
  assert.deepEqual(nums("Checklist"), ["CL"]);
  assert.deepEqual(group("13|Base|94").prints.map((p) => p.v ?? null), [null, "Silver Foil"]);
  // Stessi nomi delle carte americane; la foto viene dalla carta americana con lo stesso numero e la stessa versione.
  const byId = new Map(data.cards.map((c) => [c.id, c]));
  const gengar = group("13|Base|94").prints[1];
  assert.equal(gengar.n, "Gengar");
  assert.deepEqual([byId.get(gengar.ph).s, byId.get(gengar.ph).num, byId.get(gengar.ph).v], [2, "94", "Silver Foil"]);
  assert.equal(byId.get(group("13|Base|120").prints[0].ph).s, 3);
  assert.equal(byId.get(group("13|Orange Islands|OR1").prints[0].ph).s, 3);
  assert.equal(byId.get(group("13|Heroes & Villains|HV1").prints[0].ph).s, 2);
  // HV3-HV5 europee sono altre carte (ZunderTCG: James, Misty, Brock; americane Todd, James, Cassidy): niente foto americana.
  assert.deepEqual(nums("Heroes & Villains").map((n) => group(`13|Heroes & Villains|${n}`).n), ["Ash", "Jesse", "James", "Misty", "Brock"]);
  assert.ok(eu.filter((c) => ["HV3", "HV4", "HV5", "CL"].includes(c.num)).every((c) => !c.ph));
  assert.ok(eu.filter((c) => !["HV3", "HV4", "HV5", "CL"].includes(c.num)).every((c) => byId.get(c.ph)?.n === c.n));
  // Gli id delle carte americane non cambiano (crc32 di set|numero|versione).
  // Gli id sono crc32 di set|numero|versione (topps-elenco.py): quelli americani non cambiano, gli europei sono nuovi.
  assert.equal(group("2|Base|94").prints[0].id, 1963528992);
  assert.equal(group("13|Base|94").prints[0].id, 1890564134);
});

test("Series 2 europea su eBay.it: lingua scritta nel titolo, niente inglese né tedesco, checklist dalla parola", () => {
  const items = [
    item("Topps Pokemon Gengar 94 serie 2 italiano", 12, "EUR"),
    item("Topps Pokemon Gengar #94 foil holo italiano", 30, "EUR"),
    item("Topps Pokemon Ectoplasma 94 francais", 15, "EUR"),
    item("Topps Pokemon Gengar 94 portugues brasil", 9, "EUR"),
    item("Topps Pokemon Gengar 94 english", 7, "EUR"),
    item("Topps Pokemon Gengar 94 deutsch", 8, "EUR"),
    item("Topps Pokemon Gengar 94", 5, "EUR"),
  ];
  const g = group("13|Base|94");
  const r = split(items, g, { market: "IT", usdPerEur: 1.1 });
  const [plain, silver] = g.prints;
  assert.deepEqual(r[plain.id].it, [12]);
  assert.deepEqual(r[plain.id].pt, [9]);
  assert.equal(r[plain.id].en, undefined);
  assert.equal(r[plain.id].de, undefined);
  assert.equal(r[plain.id].fr, undefined, "nome francese (Ectoplasma): fuori, come per le altre serie");
  assert.deepEqual(r[silver.id].it, [30]);
  const cl = split([item("Topps Pokemon checklist serie 2 italiano", 4, "EUR"), item("Topps Pokemon Ponyta 77 italiano", 3, "EUR")],
    group("13|Checklist|CL"), { market: "IT", usdPerEur: 1.1 });
  assert.deepEqual(Object.values(cl).flatMap((b) => b.it ?? []), [4]);
  assert.equal(queryOf(group("13|Base|94")), "topps pokemon Gengar 94");
  assert.equal(queryOf(group("13|Orange Islands|OR1")), queryOf(group("3|Orange Islands|OR1")).replace(" tv animation", ""));
  assert.ok(setOk("Topps Pokemon Gengar 94 italiano", "EU2"));
  assert.ok(!setOk("Topps Chrome Pokemon Gengar 94", "EU2"));
  assert.ok(setOk("Topps Pokemon Johto serie 3 Chikorita", "JOH3"), "\"serie 3\" come \"series 3\"");
  assert.ok(!setOk("Topps Pokemon Johto serie 3 Chikorita", "JOH1"));
  // Su eBay.it una Johto in una lingua europea è la Series 3 anche senza "serie 3"; League Champions no.
  assert.ok(setOk("Topps Pokemon Johto Chikorita 152 italiano", "JOH3", "IT"));
  assert.ok(!setOk("Topps Pokemon Johto Chikorita 152", "JOH3", "US"));
  assert.ok(!setOk("Topps Pokemon Johto League Champions Chikorita italiano", "JOH3", "IT"));
});

test("le ricerche: prima le carte mai cercate, poi le più vecchie; ogni set europeo anche su eBay.it", () => {
  const today = 20_414;
  const state = { g: { "US|1|Base|6": { d: today - 1, r: {} } } };
  const p = plan(list, state, today, 10_000);
  assert.ok(!p.some((x) => x.g.key === "1|Base|6" && x.market === "US"), "cercata ieri: non stanotte");
  assert.ok(p.some((x) => x.g.key === "1|Base|6" && x.market === "IT"));
  assert.ok(!p.some((x) => x.g.key === "6|Base|6" && x.market === "IT"), "i Chrome sono solo inglesi");
  assert.ok(!p.some((x) => x.g.key === "2|Base|94" && x.market === "IT"), "la Series 2 americana è solo inglese");
  assert.ok(!p.some((x) => x.g.key === "8|Base|152" && x.market === "IT"), "Johto Series 1 solo inglese");
  assert.ok(p.some((x) => x.g.key === "13|Base|94" && x.market === "IT"));
  assert.ok(!p.some((x) => x.g.key === "13|Base|94" && x.market === "US"), "la Series 2 europea non è uscita in inglese");
  assert.deepEqual(marketsOf({ l: ["en", "it"] }), ["US", "IT"]);
  assert.deepEqual(marketsOf({ l: ["fr", "pt"] }), ["IT"]);
  assert.deepEqual(marketsOf({ l: ["en"] }), ["US"]);
  const later = plan(list, state, today + REFRESH_DAYS, 10_000);
  assert.ok(later.some((x) => x.g.key === "1|Base|6" && x.market === "US"));
  assert.equal(queryOf(group("1|TV Animation|TV2")), "topps pokemon tv animation Pikachu TV2");
  assert.equal(queryOf(group("6|Base|6")), "topps pokemon chrome Charizard 6");
});

test("catalogo nel formato dei giochi CardTrader: prezzo per lingua, gradate, foto, lingue del set", () => {
  const r = split(charizard, group("1|Base|6"), { market: "US", usdPerEur: 1.1 });
  const cat = buildCatalog(data, { g: { "US|1|Base|6": { d: 1, r } } }, { updated: "2026-11-22" });
  const normal = cat.cards.find((c) => c.s === 1 && c.num === "6" && c.r === "Base" && !c.v);
  assert.deepEqual(normal.en, [12.72, 2]); // con due inserzioni la più bassa
  assert.deepEqual(normal.g.en["PSA 9"], [227.27, 1]);
  assert.match(normal.img, /^https:\/\/i\.ebayimg\.com\//);
  assert.deepEqual(cat.sets.find((s) => s.id === 1).l, ["en", "it", "de", "fr", "es", "pt"]);
  assert.equal(cat.cards.length, data.cards.length);
});

test("prezzi fuori misura nella stessa ricerca: fuori, e una normale non vale più della sua foil", () => {
  // Scena #65 del film del 2000 (titoli veri): 9-26 $ e due foil non dichiarate a 625-675 $.
  assert.deepEqual(priceOf([8.17, 10.15, 23.77, 568.7, 614.2]), [10.15, 3]);
  const g = group("5|Base|65");
  const [plain, silver] = g.prints;
  const state = { g: { [`US|${g.key}`]: { d: 1, r: { [plain.id]: { en: [600, 650] }, [silver.id]: { en: [55] } } } } };
  const cat = buildCatalog(data, state);
  assert.deepEqual(cat.cards.find((c) => c.id === plain.id).en, [55, 2]);
});

test("prezzi solo nelle lingue del set: le ricerche di prima su eBay.it della Series 2 americana restano fuori e si tolgono", () => {
  const us = group("2|Base|94");
  const eu = group("13|Base|94");
  const state = { g: {
    [`US|${us.key}`]: { d: 1, r: { [us.prints[0].id]: { en: [8], it: [6] } } },
    [`IT|${us.key}`]: { d: 1, r: { [us.prints[0].id]: { it: [6], de: [7] } } },
    [`IT|${eu.key}`]: { d: 1, r: { [eu.prints[0].id]: { it: [5], pt: [4], en: [9] } } },
  } };
  const cat = buildCatalog(data, state);
  const row = (id) => cat.cards.find((c) => c.id === id);
  assert.deepEqual(row(us.prints[0].id).en, [8, 1]);
  assert.equal(row(us.prints[0].id).it, undefined);
  assert.equal(row(us.prints[0].id).de, undefined);
  assert.deepEqual(row(eu.prints[0].id).it, [5, 1]);
  assert.deepEqual(row(eu.prints[0].id).pt, [4, 1]);
  assert.equal(row(eu.prints[0].id).en, undefined);
  assert.equal(pruneState(list, state), 1);
  assert.deepEqual(Object.keys(state.g).sort(), [`IT|${eu.key}`, `US|${us.key}`]);
});

test("foto della Series 2 europea: la scansione della carta americana con lo stesso numero e la stessa versione", () => {
  const real = JSON.parse(fs.readFileSync(new URL("../dati/foto-topps.json", import.meta.url), "utf8")).p;
  const cat = buildCatalog(data, { g: {} }, { photos: real });
  const eu = cat.cards.filter((c) => c.s === 13);
  assert.equal(eu.filter((c) => c.img).length, 192, "tutte tranne la checklist e HV3-HV5, che le serie americane non hanno");
  const gengar = group("13|Base|94").prints[1];
  assert.equal(cat.cards.find((c) => c.id === gengar.id).img, real[String(gengar.ph)]);
});

test("foto: prima la scansione di Bulbapedia (su R2), poi la foto eBay, poi quella di un'altra versione della carta", () => {
  const g = group("1|Base|6");
  const [plain, silver, rainbow] = g.prints;
  const scan = "https://dati.collectorone.app/immagini/topps/Topps_Series_1_06_Silver.webp";
  const state = { g: { [`US|${g.key}`]: { d: 1, r: { [plain.id]: { en: [12], img: "https://i.ebayimg.com/images/g/a/s-l225.jpg" } } } } };
  const cat = buildCatalog(data, state, { photos: { [silver.id]: scan } });
  const row = (id) => cat.cards.find((c) => c.id === id);
  assert.equal(row(silver.id).img, scan);
  assert.match(row(plain.id).img, /ebayimg/);
  assert.match(row(rainbow.id).img, /ebayimg/, "senza foto sua: quella della normale");
  // Il file vero dell'abbinamento: solo indirizzi di Cloudflare R2, mai di Bulbapedia o Supabase.
  const real = JSON.parse(fs.readFileSync(new URL("../dati/foto-topps.json", import.meta.url), "utf8")).p;
  assert.ok(Object.keys(real).length > 2700);
  assert.ok(Object.values(real).every((u) => u.startsWith("https://dati.collectorone.app/immagini/topps/")));
});

test("checklist della Series 2 europea: solo i titoli che dicono la serie 2 (le Series 1 e 3 europee hanno la loro)", () => {
  const g = group("13|Checklist|CL");
  const r = split([
    item("Topps Pokemon Serie 1 checklist italiano", 3, "EUR"),
    item("Topps Pokemon TV Animation Series 1 Checklist card francais", 4, "EUR"),
    item("Topps Pokemon Series 3 checklist italiano", 6, "EUR"),
    item("Topps Pokemon checklist italiano", 5, "EUR"),
    item("Topps Pokemon checklist série 2 francais", 8, "EUR"),
  ], g, { market: "IT", usdPerEur: 1.1 });
  assert.deepEqual(Object.keys(r), [String(g.prints[0].id)]);
  assert.deepEqual(r[g.prints[0].id].fr, [8]);
  assert.equal(r[g.prints[0].id].it, undefined);
  assert.equal(queryOf(g), "topps pokemon checklist");
});

test("stampe solo americane della Series 1 (foil arcobaleno, Tin Topper, Oversized): solo inglesi, niente eBay.it", () => {
  const [plain, silver, rainbow] = group("1|Base|6").prints;
  assert.equal(plain.l, undefined);
  assert.equal(silver.l, undefined);
  assert.deepEqual(rainbow.l, ["en"]);
  assert.deepEqual(group("1|Base|6").langs, ["en", "it", "de", "fr", "es", "pt"]);
  assert.deepEqual(group("1|Tin Topper|T1").langs, ["en"]);
  assert.deepEqual(group("1|Oversized|P1").langs, ["en"]);
  assert.equal(data.cards.filter((c) => c.l).length, 101, "checklist + 76 + 13 arcobaleno, 5 Tin Topper, 6 Oversized");
  assert.ok(data.cards.filter((c) => c.l).every((c) => c.s === 1));
  const p = plan(list, { g: {} }, 20_414, 10_000);
  assert.ok(p.some((x) => x.g.key === "1|Base|6" && x.market === "IT"));
  assert.ok(!p.some((x) => x.g.key === "1|Tin Topper|T1" && x.market === "IT"));
  const state = { g: {
    "IT|1|Base|6": { d: 1, r: { [plain.id]: { it: [10] }, [rainbow.id]: { it: [90], fr: [80] } } },
    "US|1|Base|6": { d: 1, r: { [rainbow.id]: { en: [500] } } },
    "IT|1|Tin Topper|T1": { d: 1, r: { [group("1|Tin Topper|T1").prints[0].id]: { it: [20] } } },
  } };
  const cat = buildCatalog(data, state);
  const row = (id) => cat.cards.find((c) => c.id === id);
  assert.deepEqual(row(plain.id).it, [10, 1]);
  assert.equal(row(plain.id).l, undefined);
  assert.deepEqual(row(rainbow.id).l, ["en"]);
  assert.deepEqual(row(rainbow.id).en, [500, 1]);
  assert.equal(row(rainbow.id).it, undefined);
  assert.equal(row(rainbow.id).fr, undefined);
  assert.equal(pruneState(list, state), 1, "la ricerca su eBay.it dei Tin Topper non si fa più");
});

test("checklist: in ogni set dove la guida la conta, con le versioni del set; i Chrome no, Advanced Challenge è la 90", () => {
  const versions = (sid) => group(`${sid}|Checklist|CL`)?.prints.map((p) => p.v ?? null);
  for (const sid of [1, 2, 3, 4, 5]) assert.deepEqual(versions(sid), [null, "Silver Foil", "Rainbow Foil"], `set ${sid}`);
  for (const sid of [8, 9, 10, 11, 13]) assert.deepEqual(versions(sid), [null, "Silver Foil"], `set ${sid}`);
  for (const sid of [6, 7, 12]) assert.equal(group(`${sid}|Checklist|CL`), undefined, `set ${sid}`);
  assert.deepEqual(group("12|Base|90").prints.map((p) => [p.n, p.v ?? null]), [["Checklist", null], ["Checklist", "Silver Foil"]]);
  // Lingue come le altre carte del set; la foil arcobaleno della Series 1 solo americana.
  assert.deepEqual(group("1|Checklist|CL").langs, ["en", "it", "de", "fr", "es", "pt"]);
  assert.deepEqual(group("1|Checklist|CL").prints[2].l, ["en"]);
  assert.deepEqual(group("10|Checklist|CL").langs, ["en", "it", "de", "fr"]);
  // I totali della guida ("-186 Total Cards", "-105", "-70", "-118") tornano con la checklist.
  const n = (code) => data.sets.find((s) => s.code === code).n;
  assert.deepEqual(["JOH1", "JOH2", "JOH3", "ADV"].map(n), [186, 105, 70, 118]);
  // Gli id delle carte che c'erano non cambiano (crc32 di set|numero|versione).
  assert.equal(group("1|Base|6").prints[0].id, data.cards.find((c) => c.s === 1 && c.num === "6" && !c.v).id);
  assert.equal(group("13|Checklist|CL").prints[0].id, 1311745630);
  assert.equal(group("12|Base|90").prints[0].id, 698569874);
});

test("checklist: un titolo vale per un set solo (serie, film, Johto, Advanced)", () => {
  // Set cercati su ogni mercato: eBay USA i set inglesi, eBay.it quelli usciti in Europa (marketsOf).
  const sets = { US: ["TV1", "TV2", "TV3", "MOV1", "MOV2", "JOH1", "JOH2", "JOH3", "ADV", "ADVC"], IT: ["TV1", "EU2", "JOH3"] };
  const who = (title, market = "US") => sets[market].filter((c) => setOk(title, c, market) && checklistOk(title, c));
  assert.deepEqual(who("1999 Topps Pokemon TV Animation Series 1 Checklist Card Non Foil"), ["TV1"]);
  assert.deepEqual(who("Topps Pokemon Series 2 Checklist Silver Foil"), ["TV2"]);
  assert.deepEqual(who("2000 Topps Pokemon TV Animation Series Three Checklist Rainbow"), ["TV3"]);
  assert.deepEqual(who("Topps Pokemon checklist"), [], "senza serie né set: di nessuno");
  assert.deepEqual(who("Topps Pokemon Series 1 & Series 2 checklist"), [], "due serie: di nessuno");
  assert.deepEqual(who("1999 Topps Pokemon The First Movie Checklist Card"), ["MOV1"]);
  assert.deepEqual(who("Topps Pokemon Mewtwo Strikes Back Movie Checklist"), ["MOV1"]);
  // La checklist ha lo stesso nome nei due film: senza le parole del primo film non è di nessuno.
  assert.deepEqual(who("Topps Pokemon Movie Checklist Power of One"), [], "Power of One = Movie 2000");
  assert.deepEqual(who("Topps Pokemon The Movie Checklist Card"), [], "film senza dire quale");
  assert.deepEqual(who("Topps Pokemon The Movie 2000 Checklist Foil"), ["MOV2"]);
  assert.deepEqual(who("Topps Chrome Pokemon Checklist"), [], "i Chrome non hanno la checklist");
  assert.deepEqual(who("2001 Topps Pokemon Johto Series 1 Checklist"), ["JOH1"]);
  assert.deepEqual(who("2001 Topps Pokemon Johto Checklist"), [], "senza serie: Series 1 o League Champions");
  assert.deepEqual(who("Topps Pokemon Johto Series One Checklist Silver Foil"), ["JOH1"]);
  assert.deepEqual(who("Topps Pokemon Johto League Champions Checklist Foil"), ["JOH2"]);
  assert.deepEqual(who("Topps Pokemon Johto Series 2 Checklist"), ["JOH2"]);
  assert.deepEqual(who("Topps Pokemon Johto Series 3 Checklist"), ["JOH3"]);
  assert.deepEqual(who("Topps Pokemon Johto serie 3 checklist italiano", "IT"), ["JOH3"]);
  assert.deepEqual(who("Topps Pokemon Johto checklist francais", "IT"), ["JOH3"]);
  assert.deepEqual(who("2003 Topps Pokemon Advanced Checklist"), ["ADV"]);
  assert.deepEqual(who("2004 Topps Pokemon Advanced Challenge Checklist #90"), ["ADVC"]);
  // Su eBay.it la Series 1 europea è la TV1 (TV2 e TV3 sono solo inglesi); la serie 2 è la Series 2 europea.
  assert.deepEqual(who("Topps Pokemon serie 1 checklist italiano", "IT"), ["TV1"]);
  assert.deepEqual(who("Topps Pokemon checklist série 2 francais", "IT"), ["EU2"]);
  assert.deepEqual(who("Topps Pokemon checklist italiano", "IT"), []);
  // Le carte base non prendono la checklist e la checklist non prende le carte base.
  const cl = group("1|Checklist|CL");
  const r = split([
    item("1999 Topps Pokemon TV Animation Series 1 Checklist Card", 3),
    item("1999 Topps Pokemon TV Animation Series 1 Checklist Silver Foil", 9),
    item("1999 Topps Pokemon TV Animation Series 2 Checklist Card", 4),
    item("1999 Topps Pokemon TV Animation Series 1 Pikachu #25", 6),
  ], cl, { market: "US", usdPerEur: 1 });
  assert.deepEqual(r[cl.prints[0].id].en, [3]);
  assert.deepEqual(r[cl.prints[1].id].en, [9]);
  assert.equal(Object.keys(r).length, 2);
  // Nessuna carta che non sia una checklist prende un titolo di checklist, in nessun set e su nessun mercato.
  const clTitles = [
    "1999 Topps Pokemon TV Animation Series 1 Checklist Card #25", "Topps Pokemon Series 2 Checklist Silver Foil",
    "1999 Topps Pokemon The First Movie Checklist Card", "Topps Pokemon The Movie 2000 Checklist Foil",
    "2001 Topps Pokemon Johto Series 1 Checklist", "Topps Pokemon Johto League Champions Checklist",
    "Topps Pokemon Johto Series 3 Checklist", "2003 Topps Pokemon Advanced Checklist 1", "Topps Chrome Pokemon Checklist 6",
  ].map((t, i) => item(t, i + 1));
  for (const g of list.filter((g) => g.num !== "CL" && !/^checklist$/i.test(g.n))) {
    for (const market of ["US", "IT"]) {
      const got = split(clTitles, g, { market, usdPerEur: 1 });
      const taken = Object.values(got).flatMap((b) => Object.values(b).flat());
      assert.deepEqual(taken, [], `${g.key} ${market}`);
    }
  }
  assert.equal(queryOf(cl), "topps pokemon tv animation checklist");
  assert.equal(queryOf(group("12|Base|90")), "topps pokemon advanced challenge Checklist");
  const adv = split([item("2004 Topps Pokemon Advanced Challenge Checklist", 2), item("2003 Topps Pokemon Advanced Checklist", 5)],
    group("12|Base|90"), { market: "US", usdPerEur: 1 });
  assert.deepEqual(Object.values(adv).flatMap((b) => b.en ?? []), [2]);
});

test("Authentic Film Card di Movie 2000: una carta sola, solo normale, solo inglese; il primo film non ce l'ha", () => {
  const fc = group("5|Film Card|FC");
  assert.equal(fc.n, "Authentic Film Card");
  // La guida: "Non foil: Checklist, Scene #1-#71, ... Authentic Film Card -99 Cards Total"; le foil "-72 Cards Total".
  assert.deepEqual(fc.prints.map((p) => p.v ?? null), [null]);
  assert.deepEqual(fc.langs, ["en"]);
  assert.equal(fc.prints[0].id, 2029653868, "id fisso: crc32 di 5|FC|");
  assert.equal(data.sets.find((s) => s.code === "MOV2").n, 99);
  assert.equal(data.sets.find((s) => s.code === "MOV1").n, 103);
  assert.deepEqual(data.cards.filter((c) => c.r === "Film Card").map((c) => c.s), [5]);
  assert.equal(queryOf(fc), "topps pokemon film card");
});

test("Authentic Film Card su eBay: le sue parole e il secondo film; le carte normali dei due film non prendono i suoi titoli", () => {
  const fc = group("5|Film Card|FC");
  const film = [
    "2000 Topps Pokemon The Movie 2000 Authentic Film Card Lugia",
    "Topps Pokemon Power of One Film Cel Card Pikachu",
    "Pokemon Topps Lugia Film Frame Card 35mm",
    "Topps Pokemon The Movie 2000 Film Card Ash Ketchum PSA 8",
  ];
  assert.deepEqual(film.map(filmCardOk), [true, true, true, true]);
  assert.equal(filmCardOk("1999 Topps Pokemon The First Movie Film Card Mewtwo"), false, "il primo film non la ha");
  assert.equal(filmCardOk("Topps Pokemon The Movie 2000 Lugia #45 Foil"), false, "senza le sue parole è una carta normale");
  assert.equal(filmCardOk("Topps Chrome Pokemon 2000 Film Card Lugia"), false);
  assert.equal(filmCardOk("Pokemon The Movie 2000 Authentic Film Card"), false, "senza Topps no");
  const r = split([...film.map((t, i) => item(t, 10 + i)),
    item("Topps Pokemon The Movie 2000 Lugia #45 Silver Foil", 20), item("Topps Pokemon The Movie 2000 Checklist", 2),
    item("1999 Topps Pokemon The First Movie Film Card Mewtwo", 30)], fc, { market: "US", usdPerEur: 1 });
  assert.deepEqual(Object.keys(r), [String(fc.prints[0].id)]);
  assert.deepEqual(r[fc.prints[0].id].en, [10, 11, 12]);
  assert.deepEqual(r[fc.prints[0].id]["en|g:PSA 8"], [13]);
  // Nessun'altra carta, in nessun set e su nessun mercato, prende un titolo della Film Card.
  const titles = [...film, "1999 Topps Pokemon The First Movie Film Card Mewtwo #1", "Topps Pokemon Movie 2000 Film Card Lugia #45 Foil"]
    .map((t, i) => item(t, i + 1));
  for (const g of list.filter((g) => g.r !== "Film Card")) {
    for (const market of ["US", "IT"]) {
      const taken = Object.values(split(titles, g, { market, usdPerEur: 1 })).flatMap((b) => Object.values(b).flat());
      assert.deepEqual(taken, [], `${g.key} ${market}`);
    }
  }
});

test("Authentic Film Card: \"box topper\" e \"1 per box\" la descrivono, una scatola no; gli altri set Topps non la hanno", () => {
  const fc = group("5|Film Card|FC");
  const r = split([
    item("Topps Pokemon Movie 2000 Authentic Film Card Box Topper Lugia", 15),
    item("Topps Pokemon Movie 2000 Authentic Film Card 1 per box Lugia", 16),
    item("Topps Pokemon Movie 2000 Film Card Box Insert Pikachu", 17),
    item("Topps Pokemon Movie 2000 Booster Box with Authentic Film Card", 90),
    item("Topps Pokemon Movie 2000 Hobby Box Film Card", 91),
    item("Topps Pokemon Movie 2000 Authentic Film Card Sealed Box", 92),
  ], fc, { market: "US", usdPerEur: 1 });
  assert.deepEqual(r[fc.prints[0].id].en, [15, 16, 17]);
  // Un altro set Topps nel titolo: nessuno ha una Film Card, quindi non è lei.
  for (const t of [
    "Topps Pokemon Johto Lugia Film Card",
    "Topps Pokemon TV Animation 2000 Lugia film card",
    "Topps Pokemon T.V. Animation Edition Series 2 Film Card 2000",
    "Topps Pokemon Johto League Champions Lugia Film Card",
    "Topps Pokemon Advanced Challenge Film Card Lugia",
  ]) assert.equal(filmCardOk(t), false, t);
  assert.equal(filmCardOk("Topps Pokemon The Movie 2000 Authentic Film Card Lugia"), true);
});

test("la stessa inserzione vista da eBay USA ed eBay.it si conta una volta (rilievo 20, revisione 0.9.267)", () => {
  // Una sola inserzione italiana con la spedizione all'estero: su eBay USA a 7,97 (prezzo convertito), su eBay.it a 8 €.
  const g = group("1|Base|25");
  const plain = g.prints.find((p) => !p.v);
  const us = split([{ ...item("1999 Topps Pokemon TV Animation Pikachu #25 italiano", 8.77), url: "https://www.ebay.com/itm/287654321098" }],
    g, { market: "US", usdPerEur: 1.1 });
  const it = split([{ ...item("Topps Pokemon TV Animation Pikachu 25 italiano", 8, "EUR"), url: "https://www.ebay.it/itm/287654321098?_skw=x" }],
    g, { market: "IT", usdPerEur: 1.1 });
  assert.deepEqual(us[plain.id].u, { it: ["287654321098"] });
  const state = { g: { [`US|${g.key}`]: { d: 1, r: us }, [`IT|${g.key}`]: { d: 1, r: it } } };
  const cat = buildCatalog(data, state);
  // Una offerta, non due; vale il prezzo in euro di eBay.it.
  assert.deepEqual(cat.cards.find((c) => c.id === plain.id).it, [8, 1]);
  // Due inserzioni diverse restano due; le voci dello stato di prima (senza "u") si contano come prima.
  const it2 = split([{ ...item("Topps Pokemon TV Animation Pikachu 25 italiano", 10, "EUR"), url: "https://www.ebay.it/itm/111111111111" }],
    g, { market: "IT", usdPerEur: 1.1 });
  assert.deepEqual(buildCatalog(data, { g: { [`US|${g.key}`]: { d: 1, r: us }, [`IT|${g.key}`]: { d: 1, r: it2 } } })
    .cards.find((c) => c.id === plain.id).it, [7.97, 2]);
  const old = { g: { [`US|${g.key}`]: { d: 1, r: { [plain.id]: { it: [7.97] } } }, [`IT|${g.key}`]: { d: 1, r: { [plain.id]: { it: [8] } } } } };
  assert.deepEqual(buildCatalog(data, old).cards.find((c) => c.id === plain.id).it, [7.97, 2]);
});

test("su eBay.it la «e» italiana seguita da un numero non è il codice di una carta del film (rilievo 23, revisione 0.9.267)", () => {
  const g = group("13|Base|87");
  const plain = g.prints.find((p) => !p.v);
  const r = split([
    item("Topps Pokemon serie 2 e 3 Dewgong #87 italiano", 5, "EUR"),
    item("Carta Topps Pokemon Dewgong n. 87 ita - spedizione 1 e 2 giorni", 6, "EUR"),
    item("Topps Pokemon Dewgong 87 italiano e 25 altre carte", 7, "EUR"),
  ], g, { market: "IT", usdPerEur: 1.1 });
  assert.deepEqual(r[plain.id]?.it, [5, 6, 7]);
  // I codici delle carte E del primo film tengono ancora fuori la carta base: "E6", "E-6", "E 6 of 12".
  for (const t of ["1999 Topps Pokemon Charizard E6 #6 Stage 3", "1999 Topps Pokemon Charizard #6 E-6", "1999 Topps Pokemon Charizard #6 E 6 of 12"]) {
    assert.deepEqual(split([item(t, 20)], group("1|Base|6"), { market: "US", usdPerEur: 1 }), {}, t);
  }
  // Senza la correzione la carta base prendeva anche questi: con "6 e 7" il codice E7 non c'è.
  assert.equal(Object.keys(split([item("1999 Topps Pokemon TV Animation Charizard #6 condizioni 6 e 7 su 10", 20)], group("1|Base|6"), { market: "US", usdPerEur: 1 })).length, 1);
});

test("«or» dopo un numero è l'inglese «oppure», non il codice Orange Islands (secondo giro del rilievo 23)", () => {
  const ok = split([item("Topps Pokemon TV Animation Charizard #6 condition 9 or 10", 20)], group("1|Base|6"), { market: "US", usdPerEur: 1 });
  assert.equal(Object.keys(ok).length, 1);
  // I codici OR restano: la carta base non prende "OR5", "OR-5", "OR 5".
  for (const t of ["1999 Topps Pokemon TV Charizard #6 OR5", "1999 Topps Pokemon TV Charizard #6 OR-5", "Topps Pokemon Charizard OR 5 Orange Islands #6"]) {
    assert.deepEqual(split([item(t, 20)], group("1|Base|6"), { market: "US", usdPerEur: 1 }), {}, t);
  }
});

test("Topps: l'usura negata non scarta la carta (secondo giro del rilievo 22)", () => {
  for (const t of ["topps pikachu #25 no crease", "topps pikachu #25 no card scratches", "topps pikachu senza graffi e pieghe", "topps pikachu never played"]) {
    assert.equal(isWorn(t), false, t);
  }
  for (const t of ["topps pikachu #25 crease", "topps pikachu no creases, light scratches", "topps pikachu played"]) assert.equal(isWorn(t), true, t);
  const ok = split([item("Topps Pokemon TV Animation Charizard #6 no crease", 20)], group("1|Base|6"), { market: "US", usdPerEur: 1 });
  assert.equal(Object.keys(ok).length, 1);
});

test("una sola inserzione a una cifra per non vendere: senza prezzo, le carte care davvero restano", () => {
  const card = (id, num, v, en, extra) => ({ id, n: "x", num, r: "Base", s: 12, ...(v ? { v } : {}), ...(en ? { en } : {}), ...extra });
  const silver = [33, 30, 36, 28, 40].map((p, i) => card(10 + i, String(i + 1), "Silver Foil", [p, 3]));
  const cards = [
    ...silver,
    card(1, "39", null, [8.41, 2]), card(2, "39", "Silver Foil", [9350.15, 1], { g: { en: { "CGC 4": [84.97, 1] } } }),
    card(3, "40", null, [8, 2]), card(4, "40", "Silver Foil", [9350.15, 2]), // due inserzioni: resta
    card(5, "41", null, [90, 5]), card(6, "41", "Silver Foil", [1100, 1]), // 12 volte la normale: può valerli
    // Versione cara in tutto il set (Sparkle dei Chrome).
    ...[700, 900, 560, 800, 650].map((p, i) => card(20 + i, String(50 + i), "Sparkle", [p, 1])), card(7, "60", "Sparkle", [2054, 1]), card(8, "60", null, [7, 20]),
    // Poche carte per un prezzo di mezzo: decide la versione normale (la Checklist di Johto 3 italiana).
    { id: 9, n: "Checklist", num: "CL", r: "Checklist", s: 10, v: "Silver Foil", it: [9999, 1] }, { id: 99, n: "Checklist", num: "CL", r: "Checklist", s: 10, en: [25.7, 2] },
  ];
  const at = (id) => cards.find((c) => c.id === id);
  assert.equal(dropLonePrices(cards), 2);
  assert.equal(at(2).en, undefined);
  assert.deepEqual(at(2).g, { en: { "CGC 4": [84.97, 1] } }, "i voti restano");
  assert.equal(at(9).it, undefined);
  for (const id of [4, 6, 7]) assert.ok(at(id).en, String(id));
});

test("sezioni speciali: un'inserzione vale per la carta che nomina, mai per due", () => {
  const g = (key) => group(key);
  const char = g("4|Sticker|S2"), line = g("4|Sticker|S8");
  assert.deepEqual([char.n, line.n], ["Charmander", "Charmander, Charmeleon, Charizard"]);
  assert.ok(aloneOk("1999 Topps Pokemon The First Movie Sticker Charmander", char));
  assert.ok(!aloneOk("1999 Topps Pokemon The First Movie Sticker Charmander", line));
  const all = "Topps Pokemon First Movie Sticker Charmander Charmeleon Charizard";
  assert.ok(aloneOk(all, line) && !aloneOk(all, char));
  const cut = "2004 Topps Pokemon Advanced Challenge Die-Cut Slakoth Vigoroth Slaking set";
  for (const n of ["DC10", "DC11", "DC12"]) assert.ok(!aloneOk(cut, g(`12|Die-Cut|${n}`)), n);
  assert.ok(aloneOk("2004 Topps Pokemon Advanced Challenge Die-Cut Slaking", g("12|Die-Cut|DC12")));
  const t1 = g("1|Tin Topper|T1"), t2 = g("2|Tin Topper|T1");
  assert.deepEqual([t1, t2].map((x) => aloneOk("Topps Pokemon Tin Topper Pikachu T1", x)), [true, false]);
  assert.deepEqual([t1, t2].map((x) => aloneOk("Topps Pokemon Series 2 Tin Topper Pikachu T1", x)), [false, true]);
  assert.ok(aloneOk("Topps Pokemon Charizard #6 and Blastoise", g("1|Base|6")), "le carte normali non cambiano");
});

test("ricerche con le stesse inserzioni per due carte: tolte dallo stato, si rifanno", () => {
  const r = (g, prices, img = "a.jpg") => ({ d: 1, r: { [g.prints[0].id]: { en: prices, img } } });
  const [a, b, c] = ["DC10", "DC11", "DC12"].map((n) => group(`12|Die-Cut|${n}`));
  const base = group("12|Base|1");
  const state = { g: { [`US|${a.key}`]: r(a, [247.28]), [`US|${b.key}`]: r(b, [247.28]), [`US|${c.key}`]: r(c, [9.4], "b.jpg"), [`US|${base.key}`]: r(base, [247.28]) } };
  assert.equal(dropSharedListings(list, state), 2);
  assert.deepEqual(Object.keys(state.g), [`US|${c.key}`, `US|${base.key}`]);
});

test("sezioni speciali: ogni carta accetta il proprio nome, anche con «and»", () => {
  const special = list.filter((g) => ["Sticker", "Die-Cut", "Clear", "Pop-Up", "Tin Topper"].includes(g.r));
  assert.ok(special.length > 250);
  for (const g of special) assert.ok(aloneOk(`Topps Pokemon ${g.r} ${g.n} ${g.num}`, g), `${g.key} ${g.n}`);
  const lugia = group("5|Sticker|S4"), marill = group("5|Sticker|S6");
  assert.deepEqual([lugia.n, marill.n], ["Lugia and Pikachu", "Pikachu, Hoothoot and Marill"]);
  assert.ok(!aloneOk("Topps Pokemon 2000 Movie Sticker Bulbasaur Pikachu", lugia));
  assert.ok(aloneOk("Topps Pokemon 2000 Movie Sticker Marill Hoothoot Pikachu", marill), "i nomi in qualsiasi ordine");
  assert.ok(!aloneOk("Topps Pokemon 2000 Movie Sticker Pikachu", marill));
});

test("adesivi del secondo film col fondo bianco: i titoli che lo dicono valgono solo per loro", () => {
  const plain = group("5|Sticker|S5"), white = group("5|Sticker|S5W");
  assert.deepEqual([plain.white, white.white], [false, true]);
  const said = item("Topps Pokemon The Movie 2000 Sticker 5 of 10 Moltres White Background", 40), not = item("Topps Pokemon The Movie 2000 Sticker 5 of 10 Moltres", 20);
  const prices = (g, items) => Object.values(split(items, g, { market: "US", usdPerEur: 1 })).map((r) => r.en);
  assert.deepEqual(prices(plain, [said, not]), [[20]]);
  assert.deepEqual(prices(white, [said, not]), [[40]]);
  assert.deepEqual(prices(white, [not]), [[20]], "senza un titolo che lo dica resta com'era");
});
