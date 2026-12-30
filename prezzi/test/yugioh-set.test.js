import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  parseSetPage, parseTitles, languagesOf, mergeRegions, buildIndex, matchSet, matchAll, infoForSet, entryFor, applyYugiohSets,
  refreshCache, nameVariants, isOcgSet, reprintYear, editionEstimate, setsWithoutEditions, hasOcgTwin,
} from "../src/yugioh-set.js";

// Testi veri delle pagine di Yugipedia (riquadri Infobox e Set navigation), letti il 30 novembre 2026.
const PAGES = JSON.parse(fs.readFileSync(new URL("./fixtures-yugioh-set.json", import.meta.url), "utf8"));
const TITLES = parseTitles([
  "Set Card Galleries:Legend of Blue Eyes White Dragon (25th Anniversary Edition) (TCG-EN-UE)",
  "Set Card Lists:Legend of Blue Eyes White Dragon (25th Anniversary Edition) (TCG-EN)",
  "Set Card Lists:Legend of Blue Eyes White Dragon (25th Anniversary Edition) (TCG-IT)",
  "Set Card Lists:Legend of Blue Eyes White Dragon (25th Anniversary Edition) (TCG-DE)",
  "Set Card Galleries:Judgment of the Light (TCG-IT-1E)",
  "Set Card Galleries:Judgment of the Light (TCG-IT-UE)",
  "Set Card Lists:Judgment of the Light (OCG-JP)",
  "Set Card Galleries:Qualcosa che non è un set",
]);
const INDEX = buildIndex({ pages: PAGES, titles: TITLES });
const set = (id, name) => ({ id, code: `x${id}`, name, n: 10 });
const result = (s) => {
  const m = matchSet(s, INDEX);
  return m ? { m, r: infoForSet(s, m.page, INDEX) } : { m: null, r: null };
};

test("Yugipedia: riquadro Set navigation con regioni ed edizioni", () => {
  const info = parseSetPage(PAGES["Legend of Blue Eyes White Dragon"]);
  assert.deepEqual([...info.regions.keys()].sort(), ["AE", "AU", "DE", "EN", "EU", "FC", "FR", "IT", "KR", "NA", "PT", "SP"]);
  assert.deepEqual([...info.regions.get("PT")], ["1E"]);
  assert.deepEqual([...info.regions.get("EN")], ["UE"]);
  assert.ok(info.prefixes.includes("lob"));
});

test("LOB: 1ª edizione e unlimited nelle lingue occidentali, il portoghese solo 1ª edizione", () => {
  const { m, r } = result(set(1030, "Legend of Blue Eyes White Dragon"));
  assert.equal(m.page, "Legend of Blue Eyes White Dragon");
  assert.deepEqual(r.l, ["en", "it", "fr", "de", "es", "pt"]);
  assert.deepEqual(r.ed, { en: "1u", it: "1u", fr: "1u", de: "1u", es: "1u", pt: "1" });
  assert.deepEqual(r.unused, ["KR"]); // il coreano si registra ma non si emette
});

test("MRD: spagnolo e portoghese solo 1ª edizione", () => {
  const { r } = result(set(1049, "Metal Raiders"));
  assert.deepEqual(r.ed, { en: "1u", it: "1u", fr: "1u", de: "1u", es: "1", pt: "1" });
});

test("Champion Pack: Game Five (CP05): solo unlimited, quattro lingue", () => {
  const { r } = result(set(5, "Champion Pack: Game Five"));
  assert.deepEqual(r.l, ["en", "it", "fr", "de"]);
  assert.deepEqual(r.ed, { en: "u", it: "u", fr: "u", de: "u" });
});

test("Battles of Legend: Armageddon (BLAR): solo 1ª edizione", () => {
  const { r } = result(set(6, "Battles of Legend: Armageddon"));
  assert.deepEqual(r.ed, { en: "1", it: "1", fr: "1", de: "1", es: "1", pt: "1" });
});

test("set OCG (-jp): solo il giapponese, mai le lingue occidentali della stessa pagina", () => {
  const s = set(7, "Battle of Chaos OCG");
  s.code = "bach-jp";
  assert.ok(isOcgSet(s));
  const { m, r } = result(s);
  assert.equal(m.page, "Battle of Chaos");
  assert.deepEqual(r.l, ["jp"]);
  assert.deepEqual(r.ed, { jp: "u" });
  // lo stesso set TCG non prende il giapponese
  const tcg = result(set(8, "Battle of Chaos"));
  assert.deepEqual(tcg.r.l, ["en", "it", "fr", "de", "es", "pt"]);
  assert.ok(!tcg.r.l.includes("jp"));
});

test("ristampa per il 25° anniversario: pagina propria, solo le sue lingue", () => {
  const mrd = result(set(9, "Metal Raiders (25th Anniversary Edition)"));
  assert.equal(mrd.m.page, "Metal Raiders (25th Anniversary Edition)");
  assert.deepEqual(mrd.r.ed, { en: "u", it: "u", fr: "u", de: "u", es: "u", pt: "u" });
  // pagina senza testo scaricato: solo i titoli delle liste (lingue sì, edizioni solo dove c'è la galleria)
  const lob = result(set(10, "Legend of Blue Eyes White Dragon (25th Anniversary Edition)"));
  assert.deepEqual(lob.r.l, ["en", "it", "de"]);
  assert.deepEqual(lob.r.ed, { en: "u" });
});

test("ristampa «(2024 Reprint)»: solo le regioni uscite in quell'anno, altrimenti niente", () => {
  assert.equal(reprintYear("Retro Pack (2024 Reprint)"), 2024);
  const rp = result(set(11, "Retro Pack (2024 Reprint)"));
  assert.deepEqual(rp.r.l, ["en"]); // Retro Pack: Nord America 2024, le altre regioni 2008
  const orig = result(set(12, "Retro Pack"));
  assert.ok(orig.r.l.includes("it"));
  // una pagina senza l'anno della ristampa non dice nulla di sicuro
  const lodt = set(13, "Light of Destruction (2024 Reprint)");
  assert.equal(infoForSet(lodt, "Metal Raiders", INDEX), null);
});

test("set senza pagina: nessun abbinamento e nessuna voce con le lingue", () => {
  const s = set(14, "Token Promos 2");
  assert.equal(matchSet(s, INDEX), null);
  const e = entryFor(s, INDEX, "2026-11-30", null);
  assert.deepEqual(e, { p: null, d: "2026-11-30" });
  const data = { sets: [{ id: 14, code: "tkn2", name: "Token Promos 2", n: 3 }, { id: 1030, code: "lob", name: "x", n: 1 }] };
  const n = applyYugiohSets(data, { s: { 14: e, 1030: { p: "LOB", l: ["en", "it"], ed: { en: "1u", it: "1" }, d: "2026-11-30" } } });
  assert.equal(n, 1);
  assert.equal(data.sets[0].l, undefined);
  assert.equal(data.sets[0].ed, undefined);
  assert.deepEqual(data.sets[1].l, ["en", "it"]);
  assert.deepEqual(data.sets[1].ed, { en: "1u", it: "1" });
});

test("regioni: AE conta come inglese, coreano e cinese non si emettono, giapponese solo per l'OCG", () => {
  const r = languagesOf({
    regions: new Map([["TCG-DE", { type: "TCG", eds: new Set(["UE"]) }], ["OCG-AE", { type: "OCG", eds: new Set(["1E"]) }], ["OCG-KR", { type: "OCG", eds: new Set(["UE"]) }], ["OCG-SC", { type: "OCG", eds: new Set() }]]),
  });
  assert.deepEqual(r.l, ["en", "de"]);
  assert.deepEqual(r.ed, { en: "1", de: "u" });
  assert.deepEqual(r.unused, ["KR", "SC"]);
  assert.ok(r.onlyAsiaEnglish);
  // un set TCG non prende mai il giapponese; uno OCG solo quello
  const asia = new Map([["JP", new Set(["UE"])], ["KR", new Set(["UE"])]]);
  assert.deepEqual(languagesOf({ regions: asia }).l, []);
  assert.deepEqual(languagesOf({ regions: asia, ocg: true }).l, ["jp"]);
});

test("nomi: varianti dei nomi CardTrader e abbinamento di tutti i set con le pagine rimaste libere", () => {
  assert.ok(nameVariants("Structure Deck: The Realm of Light").includes("realm of light structure deck"));
  assert.ok(nameVariants("Master Collection Vol. 1").includes("master collection volume 1"));
  const sets = [set(1, "Metal Raiders"), set(2, "Metal Raiders (25th Anniversary Edition)"), set(3, "Qualcosa di nuovo")];
  const all = matchAll(sets, INDEX);
  assert.equal(all.get(1).page, "Metal Raiders");
  assert.equal(all.get(2).page, "Metal Raiders (25th Anniversary Edition)");
  assert.equal(all.has(3), false);
});

test("aggiornamento della cache: un errore di rete lascia la cache com'era", async () => {
  const cache = { v: 1, s: { 1: { p: "Metal Raiders", l: ["en"], d: "2026-01-01" } } };
  const r = await refreshCache({
    cache,
    sets: [set(1, "Metal Raiders"), set(2, "Retro Pack")],
    fetchFn: async () => { throw new Error("rete assente"); },
    pause: 0,
  });
  assert.equal(r.cache, cache);
  assert.match(r.log[0], /cache invariata/);
});

test("aggiornamento della cache: set nuovi più i più vecchi, con Yugipedia finta", async () => {
  const cache = { v: 1, s: { 1: { p: "Metal Raiders", l: ["en"], d: "2020-01-01" }, 2: { p: "Retro Pack", l: ["en"], d: "2026-11-01" } } };
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    const q = new URL(url).searchParams;
    let body;
    if (q.get("list") === "allpages") {
      body = { query: { allpages: q.get("apnamespace") === "3024" ? [{ title: "Set Card Galleries:Metal Raiders (TCG-IT-1E)" }, { title: "Set Card Galleries:Metal Raiders (TCG-IT-UE)" }] : [] } };
    } else {
      body = { query: { pages: { 1: { title: "Metal Raiders", revisions: [{ slots: { main: { "*": PAGES["Metal Raiders"] } } }] } } } };
    }
    return { ok: true, json: async () => body };
  };
  const r = await refreshCache({ cache, sets: [set(1, "Metal Raiders"), set(2, "Retro Pack"), set(3, "Mai visto")], max: 1, day: "2026-12-01", fetchFn, pause: 0 });
  assert.equal(r.cache.s[1].d, "2026-12-01"); // il più vecchio
  assert.equal(r.cache.s[2].d, "2026-11-01"); // non toccato
  assert.deepEqual(r.cache.s[3], { p: null, d: "2026-12-01" }); // nuovo senza pagina
  assert.deepEqual(r.cache.s[1].ed, { en: "1u", it: "1u", fr: "1u", de: "1u", es: "1", pt: "1" });
  assert.equal(calls.length, 3); // due elenchi di titoli (uno per spazio) e una richiesta di pagine
});

test("tabella a mano: voci ben formate e unite solo dove la cache non ha le lingue", async () => {
  const fsp = await import("node:fs/promises");
  const os = await import("node:os");
  const pathMod = await import("node:path");
  const { readCache, MANUAL_PATH, editionMode } = await import("../src/yugioh-set.js");
  const manual = JSON.parse(await fsp.readFile(MANUAL_PATH, "utf8"));
  const LANGS = ["en", "it", "fr", "de", "es", "pt", "jp"];
  for (const [id, e] of Object.entries(manual.s)) {
    assert.ok(e.prove?.length, `${id} senza pagine di prova`);
    assert.ok(e.l.length && e.l.every((l) => LANGS.includes(l)), `${id} lingue`);
    for (const [l, ed] of Object.entries(e.ed ?? {})) {
      assert.ok(e.l.includes(l), `${id}: edizioni per una lingua non stampata`);
      assert.match(ed, /^1?u?l?$/);
      assert.ok(ed.length > 0);
    }
  }
  // unione: la cache vince, la tabella riempie solo chi non ha lingue
  const dir = await fsp.mkdtemp(pathMod.join(os.tmpdir(), "ygset-"));
  const c = pathMod.join(dir, "c.json");
  const m = pathMod.join(dir, "m.json");
  await fsp.writeFile(c, JSON.stringify({ v: 1, s: { 1: { p: null, d: "x" }, 2: { p: "A", l: ["en"], ed: { en: "1" }, d: "x" } } }));
  await fsp.writeFile(m, JSON.stringify({ v: 1, s: { 1: { l: ["en", "fr"], ed: { en: "u" }, prove: ["x"] }, 2: { l: ["jp"], prove: ["x"] }, 3: { l: ["it"], prove: ["x"] } } }));
  const merged = await readCache(c, { manualPath: m });
  assert.deepEqual(merged.s[1].l, ["en", "fr"]);
  assert.deepEqual(merged.s[2].l, ["en"]);
  assert.deepEqual(merged.s[3].l, ["it"]);
  const plain = await readCache(c, { manual: false, manualPath: m });
  assert.equal(plain.s[1].l, undefined);
  // la lingua e le edizioni lette dal catalogo
  assert.equal(editionMode(merged.s[1], "fr"), "split");
  assert.equal(editionMode(merged.s[1], "en"), "unlimited");
  assert.equal(editionMode(merged.s[1], "de"), "none");
  assert.equal(editionMode(merged.s[2], "en"), "first");
  assert.equal(editionMode({ l: ["en"], ed: { en: "ul" } }, "en"), "unlimited");
  assert.equal(editionMode({ l: ["en"], ed: { en: "1l" } }, "en"), "first");
  assert.equal(editionMode({ l: ["en"], ed: { en: "1ul" } }, "en"), "split");
  assert.equal(editionMode({ id: 1 }, "en"), "unknown");
});

test("Duel Terminal: l'edizione DT vale come la Limited (un'edizione sola)", () => {
  const titles = parseTitles(["Set Card Galleries:Duel Terminal 1 (TCG-EN-DT)"]);
  const r = languagesOf({ regions: titles.get("Duel Terminal 1") });
  assert.deepEqual(r.l, ["en"]);
  assert.deepEqual(r.ed, { en: "l" });
});

test("pagina «<nome> (set)»: vince su quella omonima della carta, con le regioni dei titoli del nome", () => {
  const card = "{{CardTable2\n| en_sets = \nBP03-EN233; Battle Pack 3\n}}";
  const setPage = "{{Infobox set\n| en_name = Ghosts From the Past\n| prefix = GFTP\n}}\n{{Set navigation\n| lists        = EN,FR,DE,IT,PT,SP\n| 1e_galleries = EN,FR,DE,IT,PT,SP\n}}";
  const titles = parseTitles(["Set Card Galleries:Ghosts From the Past (TCG-EN-1E)", "Set Card Lists:Ghosts From the Past (TCG-IT)"]);
  const index = buildIndex({ pages: { "Ghosts From the Past": card, "Ghosts From the Past (set)": setPage }, titles });
  const s = { id: 2131, code: "gftp", name: "Ghosts From the Past" };
  const m = matchSet(s, index);
  assert.equal(m.page, "Ghosts From the Past (set)");
  const r = infoForSet(s, m.page, index);
  assert.deepEqual(r.ed, { en: "1", it: "1", fr: "1", de: "1", es: "1", pt: "1" });
});

test("stima di riferimento e coppie senza edizioni", () => {
  const set = { l: ["en", "it", "fr"], ed: { en: "1", it: "1u" } };
  const c = { en1: [3, 2], it: [1, 1], it1: [5, 1], fr: [2, 1] };
  assert.deepEqual(editionEstimate(c, "en", set), [3, 2]);
  assert.deepEqual(editionEstimate(c, "it", set), [1, 1]);
  assert.deepEqual(editionEstimate(c, "fr", set), [2, 1]);
  assert.deepEqual(editionEstimate({ en: [4, 1], en1: [9, 1] }, "en", {}), [4, 1]);
  assert.deepEqual(setsWithoutEditions([{ code: "gftp", ...set }, { code: "x" }]), ["gftp:fr"]);
});

// Testi veri di Yugipedia letti il 30 novembre 2026: PGD, LOD, HA01, YAP1, CDIP, KC01 (catalogo, mai le offerte).
const TITLES2 = parseTitles([
  // Titoli delle gallerie del set giapponese omonimo: non sono una prova del giapponese per il set TCG.
  "Set Card Galleries:Pharaonic Guardian (OCG-JP)",
  "Set Card Galleries:Pharaonic Guardian (TCG-NA-1E)",
  "Set Card Galleries:Pharaonic Guardian (TCG-NA-UE)",
  "Set Card Galleries:Hidden Arsenal (TCG-EN-LE)",
  "Set Card Galleries:Hidden Arsenal (TCG-EN-UE)",
  "Set Card Galleries:Hidden Arsenal (TCG-IT-LE)",
  "Set Card Lists:Hidden Arsenal (TCG-IT)",
  "Set Card Galleries:Anniversary Pack (OCG-JP)",
  "Set Card Galleries:Anniversary Pack (TCG-EN-LE)",
]);
const INDEX2 = buildIndex({ pages: PAGES, titles: TITLES2 });
const info2 = (name, jpOk = false) => {
  const s = set(9, name);
  const m = matchSet(s, INDEX2);
  return infoForSet(s, m.page, INDEX2, { jpOk });
};

test("PGD e LOD: solo inglese (nessun prefisso, data o galleria italiana): PGD-036 in italiano non esiste", () => {
  const pgd = info2("Pharaonic Guardian", true);
  assert.deepEqual(pgd.l, ["en"]); // OCG-JP dei titoli: il set giapponese omonimo, non questo
  assert.deepEqual(pgd.ed, { en: "1u" });
  const lod = info2("Legacy of Darkness", true);
  assert.deepEqual(lod.l, ["en"]);
  assert.deepEqual(lod.ed, { en: "1u" });
  const p = parseSetPage(PAGES["Pharaonic Guardian"]);
  assert.deepEqual([...p.prefixRegions].sort(), ["AE", "KR", "NA"]);
});

test("HA01: in italiano esiste solo la Limited Edition (le spunte «1ª edizione» dei venditori non contano)", () => {
  const r = info2("Hidden Arsenal");
  assert.deepEqual(r.l, ["en", "it", "fr", "de", "es"]);
  assert.equal(r.ed.it, "l");
  assert.equal(r.ed.en, "ul");
});

test("set TCG col giapponese nella sua pagina: YAP1 e KC01 prendono il giapponese se il catalogo non ha l'OCG a parte", () => {
  assert.deepEqual(info2("Anniversary Pack").l, ["en"]); // senza permesso: come prima
  const yap1 = info2("Anniversary Pack", true);
  assert.deepEqual(yap1.l, ["en", "jp"]); // YAP1-JP001 Blue-Eyes, YAP1-JP002 Red-Eyes
  assert.deepEqual(yap1.ed, { en: "l", jp: "u" });
  const kc01 = info2("25th Anniversary Ultimate Kaiba Set", true);
  assert.deepEqual(kc01.l, ["en", "jp"]);
  // il catalogo con l'espansione OCG a parte: il giapponese sta lì
  const tcg = { id: 1, code: "kc01", name: "25th Anniversary Ultimate Kaiba Set" };
  assert.equal(hasOcgTwin(tcg, [tcg]), false);
  assert.equal(hasOcgTwin(tcg, [tcg, { id: 2, code: "kc01-jp", name: "25th Anniversary Ultimate Kaiba Set OCG" }]), true);
  assert.equal(hasOcgTwin(tcg, [tcg, { id: 3, code: "zzz-jp", name: "25th Anniversary Ultimate Kaiba Set OCG" }]), true);
  assert.equal(hasOcgTwin({ id: 4, code: "boc-jp", name: "Battle of Chaos OCG" }, []), true); // un set OCG non lo «prende»
  // ristampa: mai il giapponese
  const rp = { id: 5, code: "rp01-2024", name: "Retro Pack (2024 Reprint)" };
  const m = matchSet(rp, INDEX);
  assert.ok(!infoForSet(rp, m.page, INDEX, { jpOk: true })?.l?.includes("jp"));
});

test("CDIP: lo spagnolo dalla data d'uscita del riquadro (nessuna galleria: edizioni non scritte)", () => {
  const r = info2("Cyberdark Impact", true);
  assert.deepEqual(r.l, ["en", "it", "fr", "de", "es", "jp"]);
  assert.equal(r.ed.es, undefined); // lingua sì, edizioni non dette: si offrono tutte e due
  assert.equal(r.ed.it, "1u");
});

test("riquadro: prefissi e date per regione (anche vuoti, note e più regioni insieme)", () => {
  const txt = "{{Infobox set\n| en_name = Pharaoh's Servant\n| it_prefix = SDF-I <!-- a, b -->\n| sp_prefix = \n| oc_release_date = | fr_release_date = January 8, 2004\n| de_release_date = <ref>{{cite|a|b}}</ref>\n| fr/de/it/sp_release_date = December 12, 2003\n| pt_release_date = \n}}";
  const p = parseSetPage(txt);
  assert.deepEqual([...p.prefixRegions], ["IT"]);
  assert.ok(p.prefixes.includes("sdf-i"));
  assert.deepEqual([...p.releaseRegions].sort(), ["DE", "FR", "IT", "SP"]);
  assert.equal(p.years.get("IT"), 2003);
  const r = languagesOf({ regions: mergeRegions(p, null) });
  assert.deepEqual(r.l, ["it", "fr", "de", "es"]);
  assert.deepEqual(r.ed, {});
});

test("tabella a mano, sezione x: lingue dalle pagine delle carte aggiunte a quelle del set, mai tolte", async () => {
  const fsp = await import("node:fs/promises");
  const os = await import("node:os");
  const pathMod = await import("node:path");
  const { readCache, MANUAL_PATH } = await import("../src/yugioh-set.js");
  const manual = JSON.parse(await fsp.readFile(MANUAL_PATH, "utf8"));
  for (const [id, e] of Object.entries(manual.x ?? {})) {
    assert.ok(e.prove?.length && e.l?.length, `${id}`);
    for (const l of Object.keys(e.ed ?? {})) assert.ok(e.l.includes(l));
  }
  const dir = await fsp.mkdtemp(pathMod.join(os.tmpdir(), "ygset-"));
  const c = pathMod.join(dir, "c.json");
  const m = pathMod.join(dir, "m.json");
  await fsp.writeFile(c, JSON.stringify({ v: 1, s: { 1: { p: "A", l: ["en"], ed: { en: "ul" }, d: "x" }, 2: { p: null, d: "x" } } }));
  await fsp.writeFile(m, JSON.stringify({ v: 1, s: {}, x: { 1: { l: ["de", "it", "en"], ed: { it: "l", en: "1" }, prove: ["x"] }, 2: { l: ["it"], prove: ["x"] } } }));
  const merged = await readCache(c, { manualPath: m });
  assert.deepEqual(merged.s[1].l, ["en", "it", "de"]);
  assert.deepEqual(merged.s[1].ed, { en: "ul", it: "l" }); // l'inglese resta quello della pagina
  assert.equal(merged.s[2].l, undefined); // set senza fonte: la sezione x non lo «chiude» a poche lingue
});

// ---------------------------------------------------------------------------------------------------------------------
// Edizioni per carta (1° dicembre 2026, deciso dall'utente: "Sì, segui i consigli"): gallerie vere di Yugipedia lette il
// 1° dicembre 2026 (Zexal Collection Tin in inglese e italiano, galleria Unlimited italiana di Yugi's Legendary Decks).
const GALLERIES = JSON.parse(fs.readFileSync(new URL("./fixtures-yugioh-gallerie.json", import.meta.url), "utf8"));
const ZTIN = { p: "Zexal Collection Tin", l: ["en", "it"], ed: { en: "1l", it: "1l" }, d: "2026-12-01" };
const ztinCard = (num, n) => ({ id: num, s: 1290, num, n });

test("edizioni per carta: righe delle gallerie e numeri", async () => {
  const { parseGallery, numberParts, mixedLangs, galleryTitles } = await import("../src/yugioh-set.js");
  const le = parseGallery(GALLERIES["Set Card Galleries:Zexal Collection Tin (TCG-IT-LE)"]);
  assert.deepEqual(le.map((r) => r.code), ["ZTIN-ITV01", "ZTIN-ITV02", "ZTIN-ITV03"]);
  assert.equal(le[2].name, "Gagagabolt");
  assert.equal(parseGallery(GALLERIES["Set Card Galleries:Zexal Collection Tin (TCG-IT-1E)"]).length, 21);
  // promo senza codice (solo il nome): non si leggono
  assert.equal(parseGallery(GALLERIES["Set Card Galleries:Yugi's Legendary Decks (TCG-IT-UE)"]).length, 0);
  assert.deepEqual(parseGallery("LDK2-ENS02; Obelisk the Tormentor\nYGLD-ENG01; Slifer the Sky Dragon (original)\nRP01-EN028; Black Skull Dragon; Rare // printed-name::B. Skull Dragon"),
    [{ code: "LDK2-ENS02", name: "Obelisk the Tormentor", rarity: "" }, { code: "YGLD-ENG01", name: "Slifer the Sky Dragon", rarity: "" }, { code: "RP01-EN028", name: "Black Skull Dragon", rarity: "Rare" }]);
  // stessa chiave per la stampa di ogni regione e per il numero CardTrader; le lettere prima del numero restano
  assert.equal(numberParts("ZTIN-ITV03").key, "ztin-v03");
  assert.equal(numberParts("ZTIN-ENV03").key, "ztin-v03");
  assert.equal(numberParts("ZTIN-003ul").key, "ztin-003");
  assert.equal(numberParts("LDK2-ITY07").key, numberParts("LDK2-Y07").key);
  assert.deepEqual(numberParts("001c-u", "lds1"), { set: "lds1", letters: "", n: 1, key: "lds1-001" });
  assert.deepEqual(mixedLangs({ l: ["en", "it", "fr"], ed: { en: "1l", it: "l", fr: "1u" } }), ["en"]);
  const t = galleryTitles(ZTIN).map((x) => x.title);
  assert.ok(t.includes("Set Card Galleries:Zexal Collection Tin (TCG-IT-LE)"));
  assert.ok(t.includes("Set Card Galleries:Zexal Collection Tin (TCG-NA-1E)"));
  assert.ok(!t.some((x) => /TCG-FR-/.test(x)));
});

test("edizioni per carta: Zexal Collection Tin, Gagagabolt solo Limited e Freezadon solo 1ª edizione", async () => {
  const { cardEditionsFromGalleries, matchGalleryCard, galleryTitles } = await import("../src/yugioh-set.js");
  const missing = new Set(galleryTitles(ZTIN).map((t) => t.title).filter((t) => !(t in GALLERIES)));
  const r = cardEditionsFromGalleries(ZTIN, GALLERIES, missing);
  assert.deepEqual(r.cl, ["en", "it"]);
  assert.equal(r.cx, undefined);
  assert.equal(Object.keys(r.c).length, 24);
  const e = { ...ZTIN, ...r };
  // CardTrader: "ZTIN-003ul" Gagagabolt (la V03 della latta) e "ZTIN-003" Number 19: Freezadon (Mega Pack)
  assert.deepEqual(matchGalleryCard(e, ztinCard("ZTIN-003ul", "Gagagabolt")), { en: "l", it: "l" });
  assert.deepEqual(matchGalleryCard(e, ztinCard("ZTIN-003", "Number 19: Freezadon")), { en: "1", it: "1" });
  assert.deepEqual(matchGalleryCard(e, ztinCard("ZTIN-001ul", "Gagaga Magician")), { en: "l", it: "l" });
  // stesso numero, altro nome: niente (meglio non detto che sbagliato)
  assert.equal(matchGalleryCard(e, ztinCard("ZTIN-003", "Gagaga Girl")), null);
  assert.equal(matchGalleryCard(e, ztinCard("ZTIN-099", "Gagagabolt")), null);
  // galleria non letta (limite di richieste): la lingua non c'è
  const notRead = new Set([...missing].filter((t) => !/TCG-IT-/.test(t)));
  const pages = Object.fromEntries(Object.entries(GALLERIES).filter(([t]) => !/TCG-IT-LE/.test(t)));
  assert.deepEqual(cardEditionsFromGalleries(ZTIN, pages, notRead).cl, ["en"]);
});

test("edizioni per carta: lingua senza la galleria Limited mai dedotta dall'inglese, le carte Limited dalla loro galleria", async () => {
  const { cardEditionsFromGalleries, galleryTitles, limitedOnlyCards, addFromCardGalleries, parseCardGallery } = await import("../src/yugioh-set.js");
  const pages = Object.fromEntries(Object.entries(GALLERIES).filter(([t]) => !/TCG-IT-LE/.test(t)));
  const missing = new Set(galleryTitles(ZTIN).map((t) => t.title).filter((t) => !(t in pages)));
  const r = cardEditionsFromGalleries(ZTIN, pages, missing);
  assert.deepEqual(r.cl, ["en"]);
  // nessuna galleria della lingua: niente
  const noIt = Object.fromEntries(Object.entries(pages).filter(([t]) => !/TCG-IT-/.test(t)));
  const missing2 = new Set(galleryTitles(ZTIN).map((t) => t.title).filter((t) => !(t in noIt)));
  assert.deepEqual(cardEditionsFromGalleries(ZTIN, noIt, missing2).cl, ["en"]);
  // galleria italiana 1ª edizione diversa da quella inglese: niente per l'italiano anche con la Limited
  const t1 = "Set Card Galleries:Zexal Collection Tin (TCG-IT-1E)";
  const cut = { ...GALLERIES, [t1]: GALLERIES[t1].replace(/ZTIN-IT021[^\n]*\n/, "") };
  const missing3 = new Set(galleryTitles(ZTIN).map((t) => t.title).filter((t) => !(t in cut)));
  assert.deepEqual(cardEditionsFromGalleries(ZTIN, cut, missing3).cl, ["en"]);
  // Gallerie vere delle carte (1° dicembre 2026): Number 11: Big Eye è Limited in ogni lingua; Power Tool Dragon di Hidden
  // Arsenal: Chapter 1 è Limited in inglese ma 1ª edizione in italiano, francese, tedesco, spagnolo e portoghese, anche se
  // la galleria italiana 1ª edizione del set è uguale a quella inglese (per questo l'edizione che manca non si deduce).
  assert.deepEqual(parseCardGallery("BLC1-IT001; Battles of Legend: Chapter 1; ScR; LE\nRP01-FR000; Retro Pack; ScR; LE //extension::jpg\nnon una riga"),
    [{ code: "BLC1-IT001", set: "Battles of Legend: Chapter 1", ed: "LE" }, { code: "RP01-FR000", set: "Retro Pack", ed: "LE" }]);
  const hac1 = { p: "Hidden Arsenal: Chapter 1", l: ["en", "it", "fr"], ed: { en: "1l", it: "1l", fr: "1l" }, cl: ["en"],
    c: { "hac1-177": ["Power Tool Dragon", { en: "l" }], "hac1-001": ["Dragunity Arma Leyvaten", { en: "1" }] } };
  assert.deepEqual(limitedOnlyCards(hac1), { langs: ["it", "fr"], cards: [{ key: "hac1-177", name: "Power Tool Dragon" }] });
  assert.equal(addFromCardGalleries(hac1, GALLERIES), 2);
  assert.deepEqual(hac1.c["hac1-177"][1], { en: "l", it: "1", fr: "1" });
  assert.deepEqual(hac1.cl, ["en", "it", "fr"]);
  assert.deepEqual(hac1.cg, ["it", "fr"]);
  const blc1 = { p: "Battles of Legend: Chapter 1", l: ["en", "it"], ed: { en: "1l", it: "1l" }, cl: ["en"], c: { "blc1-001": ["Number 11: Big Eye", { en: "l" }] } };
  addFromCardGalleries(blc1, GALLERIES);
  assert.deepEqual(blc1.c["blc1-001"][1], { en: "l", it: "l" });
  // un altro set con la stessa carta non conta
  const other = { p: "Altro set", l: ["en", "it"], ed: { en: "1l", it: "1l" }, cl: ["en"], c: { "blc1-001": ["Number 11: Big Eye", { en: "l" }] } };
  assert.equal(addFromCardGalleries(other, GALLERIES), 0);
});

test("edizioni per carta: galleria di una lingua diversa da quella inglese (incompleta) = lingua non detta", async () => {
  // Yugi's Legendary Decks: la galleria Unlimited italiana vera ha le sole tre promo senza codice, ma le carte dei mazzi in
  // italiano Unlimited esistono ("YGLD-ITA01; Yugi's Legendary Decks; C; UE" nella galleria della carta Black Luster
  // Soldier, letta il 1° dicembre 2026): le gallerie delle altre lingue valgono solo se uguali a quelle inglesi.
  const { cardEditionsFromGalleries, galleryTitles } = await import("../src/yugioh-set.js");
  const entry = { p: "Yugi's Legendary Decks", l: ["en", "it"], ed: { en: "1ul", it: "1ul" } };
  const g = (rows) => `{{Set gallery|\n${rows.join("\n")}\n}}`;
  const pages = {
    "Set Card Galleries:Yugi's Legendary Decks (TCG-EN-1E)": g(["YGLD-ENA01; Black Luster Soldier; Common"]),
    "Set Card Galleries:Yugi's Legendary Decks (TCG-EN-UE)": g(["YGLD-ENA01; Black Luster Soldier; Common"]),
    "Set Card Galleries:Yugi's Legendary Decks (TCG-EN-LE)": g(["YGLD-ENG01; Slifer the Sky Dragon (original)"]),
    "Set Card Galleries:Yugi's Legendary Decks (TCG-IT-1E)": g(["YGLD-ITA01; Black Luster Soldier; Common"]),
    "Set Card Galleries:Yugi's Legendary Decks (TCG-IT-UE)": GALLERIES["Set Card Galleries:Yugi's Legendary Decks (TCG-IT-UE)"],
    "Set Card Galleries:Yugi's Legendary Decks (TCG-IT-LE)": g(["YGLD-ITG01; Slifer the Sky Dragon (original)"]),
  };
  const missing = new Set(galleryTitles(entry).map((t) => t.title).filter((t) => !(t in pages)));
  const r = cardEditionsFromGalleries(entry, pages, missing);
  assert.deepEqual(r.cl, ["en"]);
  assert.deepEqual(r.c["ygld-a01"], ["Black Luster Soldier", { en: "1u" }]);
  assert.deepEqual(r.c["ygld-g01"], ["Slifer the Sky Dragon", { en: "l" }]);
  // con la galleria italiana uguale a quella inglese l'italiano c'è
  const full = { ...pages, "Set Card Galleries:Yugi's Legendary Decks (TCG-IT-UE)": g(["YGLD-ITA01; Black Luster Soldier; Common"]) };
  assert.deepEqual(cardEditionsFromGalleries(entry, full, missing).c["ygld-a01"][1], { en: "1u", it: "1u" });
  // senza le gallerie inglesi niente di sicuro
  const noEn = Object.fromEntries(Object.entries(full).filter(([t]) => !/TCG-EN-/.test(t)));
  assert.equal(cardEditionsFromGalleries(entry, noEn, new Set(galleryTitles(entry).map((t) => t.title).filter((t) => !(t in noEn)))), null);
});

test("edizioni per carta nel catalogo: solo dove differiscono dal set, le ristampe no, quelle vecchie tolte", async () => {
  const { cardEditionsFromGalleries, galleryTitles, editionMode } = await import("../src/yugioh-set.js");
  const missing = new Set(galleryTitles(ZTIN).map((t) => t.title).filter((t) => !(t in GALLERIES)));
  const entry = { ...ZTIN, ...cardEditionsFromGalleries(ZTIN, GALLERIES, missing) };
  const data = {
    sets: [{ id: 1290, code: "ztin", name: "2013 Zexal Collection Tin" }, { id: 9, code: "ztin", name: "Zexal Collection Tin (2024 Reprint)" }],
    cards: [ztinCard("ZTIN-003ul", "Gagagabolt"), ztinCard("ZTIN-003", "Number 19: Freezadon"), { ...ztinCard("ZTIN-500", "Sconosciuta"), ed: { en: "l" } }, { id: 5, s: 9, num: "ZTIN-003ul", n: "Gagagabolt" }],
  };
  const stats = {};
  applyYugiohSets(data, { s: { 1290: entry, 9: { ...entry } } }, stats);
  const [bolt, freeze, other, reprint] = data.cards;
  assert.deepEqual(bolt.ed, { en: "l", it: "l" });
  assert.deepEqual(freeze.ed, { en: "1", it: "1" });
  assert.equal(other.ed, undefined); // non abbinata: segue il set (e il campo di prima va via)
  assert.equal(reprint.ed, undefined);
  assert.deepEqual(stats, { cards: 3, matched: 2, unmatched: 1, unmatchedCodes: ["ZTIN-500"] });
  const set = data.sets[0];
  assert.equal(editionMode(set, "it"), "first");
  assert.equal(editionMode(set, "it", bolt), "unlimited");
  assert.equal(editionMode(set, "it", freeze), "first");
  assert.equal(editionMode(set, "fr", bolt), "none");
  assert.deepEqual(editionEstimate({ it: [5, 3], it1: [9, 1], ed: { it: "l" } }, "it", set), [5, 3]);
  assert.deepEqual(editionEstimate({ it: [5, 3], it1: [9, 1] }, "it", set), [9, 1]);
});

test("edizioni per carta: lettura da Yugipedia con un limite di richieste, la cache scritta una carta per riga", async () => {
  const { refreshCardEditions, readCache, writeCache, galleryTitles } = await import("../src/yugioh-set.js");
  const calls = [];
  const fetchFn = async (url) => {
    const q = new URL(url).searchParams;
    calls.push(q);
    const pages = {};
    let i = 0;
    for (const t of q.get("titles").split("|")) {
      pages[++i] = t in GALLERIES ? { title: t, revisions: [{ slots: { main: { "*": GALLERIES[t] } } }] } : { title: t, missing: "" };
    }
    return { ok: true, json: async () => ({ query: { pages } }) };
  };
  const n = galleryTitles(ZTIN).length;
  const entries = { 1290: { ...ZTIN } };
  const log = [];
  const used = await refreshCardEditions(entries, {}, { fetchFn, pause: 0, log, maxRequests: 5 });
  assert.equal(used, Math.ceil(n / 50));
  assert.deepEqual(entries[1290].cl, ["en", "it"]);
  assert.ok(log.some((l) => /edizioni per carta di 1 set su 1/.test(l)));
  // limite finito: le edizioni di prima restano
  const again = { 1290: { ...ZTIN } };
  await refreshCardEditions(again, { 1290: entries[1290] }, { fetchFn, pause: 0, maxRequests: 0, log });
  assert.equal(again[1290].c, entries[1290].c);
  // nessun set con la Limited mista: nessuna richiesta
  calls.length = 0;
  assert.equal(await refreshCardEditions({ 1: { p: "X", l: ["en"], ed: { en: "1" } } }, {}, { fetchFn, pause: 0 }), 0);
  assert.equal(calls.length, 0);
  // la cache si rilegge uguale
  const fsp = await import("node:fs/promises");
  const os = await import("node:os");
  const pathMod = await import("node:path");
  const file = pathMod.join(await fsp.mkdtemp(pathMod.join(os.tmpdir(), "ygset-")), "c.json");
  const cache = { v: 1, s: { 1290: entries[1290], 2: { p: null, d: "x" } } };
  await writeCache(cache, file);
  assert.deepEqual(await readCache(file, { manual: false }), JSON.parse(JSON.stringify(cache)));
  assert.match(await fsp.readFile(file, "utf8"), /\n {4}"ztin-v03": \["Gagagabolt",\{"en":"l","it":"l"\}\]/);
});

test("edizioni per carta nella cache del repository: le copie dell'utente", async () => {
  const { readCache, matchGalleryCard } = await import("../src/yugioh-set.js");
  const cache = await readCache();
  // ZTIN-003 Gagagabolt in italiano: solo Limited (ZTIN-ITV03)
  assert.deepEqual(matchGalleryCard(cache.s[1290], { num: "ZTIN-003ul", n: "Gagagabolt" })?.it, "l");
  // Battles of Legend: Chapter 1 in italiano (nessuna galleria italiana del set): le Secret Rare della latta solo Limited
  // dalla galleria della carta (BLC1-IT001), le altre seguono il set
  assert.deepEqual(matchGalleryCard(cache.s[3575], { num: "BLC1-001sec", n: "Number 11: Big Eye" })?.it, "l");
  assert.equal(matchGalleryCard(cache.s[3575], { num: "BLC1-011", n: "White Aura Whale" })?.it, undefined);
  // HA01 in italiano: tutto il set solo Limited, nessuna edizione per carta che serva
  assert.equal(cache.s[1195].ed.it, "l");
  assert.ok(!cache.s[1195].cl?.includes("it"));
});
