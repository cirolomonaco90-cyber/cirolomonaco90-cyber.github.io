// Lingue dei set di One Piece, Lorcana e Dragon Ball da fonti di catalogo (lingue-set.js), mai dalle offerte.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  onePieceSiteCodes, onePieceSetCode, fusionWorldSiteCodes, fusionWorldSetCode, isFusionWorld, takaraSetNames,
  takaraSetNumber, langsFor, applySetLangs, readTable, cardLangsFor, catalogLangs,
} from "../src/lingue-set.js";

// Pezzi delle pagine vere (15 dicembre 2026), accorciati.
const OP_EN = `<select><option value="">ALL</option>
<option value="569118">BOOSTER PACK &lt;br class=&quot;spInline&quot;&gt;-THE DOMINANCE OF GOD- [OP-18]</option>
<option value="569114">BOOSTER PACK &lt;br class=&quot;spInline&quot;&gt;-THE AZURE SEA'S SEVEN- [OP14-EB04]</option>
<option value="569004">STARTER DECK -Animal Kingdom Pirates- [ST-04]</option>
<option value="569901">PROMOTION CARD</option></select>`;
const OP_JP = `<option value="550118">ブースターパック 神の支配【OP-18】</option>
<option value="550114">ブースターパック 蒼海の七傑【OP-14】</option>
<option value="550204">エクストラブースター EGGHEAD CRISIS【EB-04】</option>
<option value="550004">スタートデッキ 百獣海賊団【ST-04】</option>`;
const FW_EN = `<li><a href="javascript:void(0);" data-val="" class="">ALL</a></li><li><a data-val="583012" class="is-active">BOOSTER PACK -REACH THE GOD- [FB12]</a></li><li><a data-val="583112">STARTER DECK EX THE BEAT OF KI [FS12]</a></li><li><a data-val="583901">PROMOTION CARD</a></li>`;
const FW_JP = `<li><a data-val="584012">ブースターパック REACH THE GOD [FB12]</a></li><li><a data-val="584107">スタートデッキ　ベジータ(ミニ)[FS07]</a></li>`;

test("One Piece: codici delle serie dai due siti ufficiali, set principali di CardTrader col loro codice", () => {
  assert.deepEqual([...onePieceSiteCodes(OP_EN)].sort(), ["OP14", "OP18", "ST04"]);
  assert.deepEqual([...onePieceSiteCodes(OP_JP)].sort(), ["EB04", "OP14", "OP18", "ST04"]);
  // CardTrader chiama «ST-05: Starter Deck Animal Kingdom Pirates» il set st04: vale il codice, non il nome.
  assert.equal(onePieceSetCode({ code: "st04", name: "ST-05: Starter Deck Animal Kingdom Pirates" }), "ST04");
  assert.equal(onePieceSetCode({ code: "eb-01", name: "EB-01: Memorial Collection" }), "EB01");
  // I promo di un set (op02p, op05p1st) non sono il set.
  assert.equal(onePieceSetCode({ code: "op02p", name: "OP-02: Paramount War Promos" }), null);
  assert.equal(onePieceSetCode({ code: "op-wp", name: "Winner Pack" }), null);
});

test("One Piece: i set coi codici seguono i siti, i promo la tabella, un set sconosciuto nessuna lingua", () => {
  const official = { en: onePieceSiteCodes(OP_EN), jp: onePieceSiteCodes(OP_JP) };
  const table = { onepiece: { 3337: ["en"], 4004: ["en", "jp"] } };
  assert.deepEqual(langsFor("onepiece", { id: 4004, code: "op14", name: "OP-14" }, official, table), { l: ["en", "jp"], fonte: "sito" });
  // Uscito solo in giapponese finora: niente inglese anche se la tabella lo aveva.
  assert.deepEqual(langsFor("onepiece", { id: 9, code: "eb04", name: "EB-04" }, official, table).l, ["jp"]);
  assert.deepEqual(langsFor("onepiece", { id: 3337, code: "op02p", name: "OP-02: Paramount War Promos" }, official, table), { l: ["en"], fonte: "tabella" });
  // Siti non letti: la tabella.
  assert.deepEqual(langsFor("onepiece", { id: 4004, code: "op14", name: "OP-14" }, undefined, table), { l: ["en", "jp"], fonte: "tabella" });
  assert.equal(langsFor("onepiece", { id: 1, code: "op99p", name: "OP-99 Promos" }, official, table), null);
});

test("Dragon Ball: Fusion World dai siti, il Super Card Game mai in giapponese, gli starter EX senza «Fusion World» nel nome", () => {
  const official = { en: fusionWorldSiteCodes(FW_EN), jp: fusionWorldSiteCodes(FW_JP) };
  assert.deepEqual([...official.en].sort(), ["FB12", "FS12"]);
  assert.deepEqual([...official.jp].sort(), ["FB12", "FS07"]);
  assert.ok(isFusionWorld({ code: "fs12", name: "Starter Deck: EX The Beat Of Ki" }));
  assert.ok(!isFusionWorld({ code: "bt14", name: "Cross Spirits" }));
  assert.equal(fusionWorldSetCode({ code: "fb11pre", name: "Fusion World: Brightness of Hope Pre-Release" }), null);
  assert.deepEqual(langsFor("dragonball", { id: 1, code: "fb12", name: "Fusion World: Reach The God" }, official, {}).l, ["en", "jp"]);
  assert.deepEqual(langsFor("dragonball", { id: 2, code: "fs07", name: "Fusion World Starter Deck: Vegeta (Mini)" }, official, {}).l, ["jp"]);
  // Booster principale nuovo del Super Card Game: anche francese (tutti da BT1 a BT32 nella cardlist francese); l'italiano no
  // (si è fermato alla Serie 9). Gli altri prodotti nuovi solo inglese finché la tabella non dice altro.
  assert.deepEqual(langsFor("dragonball", { id: 3, code: "bt40", name: "Some New Booster" }, official, {}), { l: ["en", "fr"], fonte: "regola" });
  assert.deepEqual(langsFor("dragonball", { id: 6, code: "bt-33", name: "Another Booster" }, official, {}).l, ["en", "fr"]);
  assert.deepEqual(langsFor("dragonball", { id: 7, code: "bt33-pre", name: "Another Booster Pre-Release" }, official, {}).l, ["en"]);
  assert.deepEqual(langsFor("dragonball", { id: 8, code: "be26", name: "Premium Anniversary Box 2026" }, official, {}).l, ["en"]);
  assert.deepEqual(langsFor("dragonball", { id: 4, code: "fb13p", name: "Fusion World: X Pre-Release" }, official, {}), { l: ["en"], fonte: "regola" });
  // Un promo di Fusion World sconosciuto: nessuna fonte.
  assert.equal(langsFor("dragonball", { id: 5, code: "fwx", name: "Fusion World Promos 2027" }, official, {}), null);
});

test("Lorcana: tabella, il giapponese arrivato dopo da Takara Tomy, set nuovo senza spagnolo", () => {
  const js = `export const formDefault = {
  sets: {
    sets: [
      'ＴＨＥ　ＦＩＲＳＴ　ＣＨＡＰＴＥＲ　物語のはじまり',
      'ハイペリアシティ',
    ],
    /*
    special_sets: [
      'ＧＡＴＥＷＡＹ',
    ],
    */
    etc: [
      'FABLED 物語のおもいで 特別プロモーションパックvol.1',
    ],
  },
  ink_type: ['シングル'],`;
  assert.deepEqual(takaraSetNames(js), ["ＴＨＥ　ＦＩＲＳＴ　ＣＨＡＰＴＥＲ　物語のはじまり", "ハイペリアシティ", "FABLED 物語のおもいで 特別プロモーションパックvol.1"]);
  assert.equal(takaraSetNumber("001_DLCS10_RCAX_TheQueen_ConceitedRuler_JA"), 10);
  const official = { jp: new Map([[1, 50], [16, 50]]) };
  const table = { lorcana: { 3469: ["en", "fr", "de", "it", "jp"], 5000: ["en", "fr", "de", "it"] } };
  assert.deepEqual(langsFor("lorcana", { id: 3469, code: "ch1" }, official, table), { l: ["en", "fr", "de", "it", "jp"], fonte: "tabella" });
  assert.deepEqual(langsFor("lorcana", { id: 5000, code: "lor16" }, official, table), { l: ["en", "fr", "de", "it", "jp"], fonte: "sito" });
  assert.deepEqual(langsFor("lorcana", { id: 6000, code: "lor17" }, official, table), { l: ["en", "fr", "de", "it"], fonte: "regola" });
  assert.equal(langsFor("lorcana", { id: 7000, code: "p6", name: "Promos Year 6" }, official, table), null);
});

test("Dragon Ball: lingue per carta dove solo una parte del set esiste in francese o italiano", () => {
  const table = {
    dragonball: { 2680: ["en", "fr", "it"], 2638: ["en", "fr"] },
    carte: { dragonball: { 2680: { fr: { id: [1, 2] }, it: { id: [2] } }, 2638: { fr: { num: ["EX07-*"] } } } },
  };
  const mpromo = { id: 2680, code: "mpromo", name: "Masters Promo" };
  const ex07 = { id: 2638, code: "ex07", name: "Magnificent Collection Fusion Hero" };
  assert.deepEqual(cardLangsFor("dragonball", mpromo, { id: 1, s: 2680, num: "P-001" }, ["en", "fr", "it"], table), ["en", "fr"]);
  assert.deepEqual(cardLangsFor("dragonball", mpromo, { id: 2, s: 2680, num: "P-018" }, ["en", "fr", "it"], table), ["en", "fr", "it"]);
  assert.deepEqual(cardLangsFor("dragonball", mpromo, { id: 3, s: 2680, num: "P-500" }, ["en", "fr", "it"], table), ["en"]);
  assert.deepEqual(cardLangsFor("dragonball", ex07, { id: 4, s: 2638, num: "EX07-03" }, ["en", "fr"], table), ["en", "fr"]);
  // Le ristampe americane della «Magnificent Collection» non sono uscite in francese.
  assert.deepEqual(cardLangsFor("dragonball", ex07, { id: 5, s: 2638, num: "BT1-052" }, ["en", "fr"], table), ["en"]);
  // Versioni: con [v] solo quelle.
  const t2 = { carte: { dragonball: { 9: { fr: { num: ["P-*"], v: [null] } } } } };
  assert.deepEqual(cardLangsFor("dragonball", { id: 9 }, { id: 6, num: "P-1", v: "Gold Stamped" }, ["en", "fr"], t2), ["en"]);
  assert.deepEqual(cardLangsFor("dragonball", { id: 9 }, { id: 7, num: "P-1" }, ["en", "fr"], t2), ["en", "fr"]);
  // applySetLangs scrive «l» solo nelle carte che ne hanno meno del set.
  const data = { sets: [mpromo, ex07].map((s) => ({ ...s })), cards: [{ id: 1, s: 2680, num: "P-001" }, { id: 2, s: 2680, num: "P-018" }, { id: 5, s: 2638, num: "BT1-052" }] };
  const log = [];
  applySetLangs("dragonball", data, undefined, table, log);
  assert.deepEqual(data.cards.map((c) => c.l), [["en", "fr"], undefined, ["en"]]);
  assert.ok(log.some((l) => /2 carte in meno lingue del loro set/.test(l)));
  // Le stesse lingue per il job.
  const cl = catalogLangs("dragonball", undefined, table);
  assert.deepEqual(cl.set(mpromo), ["en", "fr", "it"]);
  assert.deepEqual(cl.card({ id: 1, num: "P-001" }, mpromo), ["en", "fr"]);
});

test("Dragon Ball nella tabella del repository: francese e italiano solo nei set del Super Card Game delle cardlist ufficiali", async () => {
  const t = await readTable();
  const db = t.dragonball;
  const withLang = (l) => Object.entries(db).filter(([, v]) => v.includes(l)).map(([k]) => Number(k));
  assert.equal(withLang("fr").length, 89);
  assert.equal(withLang("it").length, 20);
  // Assault of the Saiyans (BT7) in italiano e francese; Cross Spirits (BT14) solo francese; Fusion World mai.
  assert.deepEqual(db["2634"], ["en", "fr", "it"]);
  assert.deepEqual(db["2629"], ["en", "fr"]);
  for (const ids of [withLang("fr"), withLang("it")]) for (const id of ids) assert.ok(!db[id].includes("jp"), `set ${id}`);
  // Promo Masters: per carta (330 blueprint in francese, 25 in italiano), ristampe solo inglesi in ex07, ex08, be21 e be25.
  const promo = t.carte.dragonball["2680"];
  assert.equal(promo.fr.id.length, 330);
  assert.equal(promo.it.id.length, 25);
  // In italiano P-018, P-036 e P-041 ci sono solo come P-0xx_PR (ristampa del Vault Power Up Pack, set vpp): non la promo.
  for (const id of [181760, 181964, 392054]) assert.ok(!promo.it.id.includes(id), `${id} in italiano`);
  // Stampe di un premio o di un evento con un'altra stampa dello stesso numero (P-092 2nd Place, P-080 Finalist, P-041
  // OTAKON 2019, P-219 Player's Choice...): la cardlist prova il numero, non la stampa: solo inglese.
  for (const id of [181615, 181871, 315926, 339267, 339355, 341654, 349224, 349227, 392054]) {
    assert.ok(!promo.fr.id.includes(id) && !promo.it.id.includes(id), `${id}`);
  }
  // Una stampa premio che è l'unica del suo numero resta (P-352 «Promo | Winner»).
  assert.ok(promo.fr.id.includes(181809));
  assert.deepEqual(t.carte.dragonball["4181"], { fr: { num: ["EX25-*"] } });
  // 5th Anniversary Set: in francese solo le EX21 (su CardTrader "001"-"036"), non le ristampe BT e le Premium Edition.
  const be21 = { id: 3176, code: "be21" };
  const be21Langs = (num) => cardLangsFor("dragonball", be21, { id: 9, s: 3176, num }, ["en", "fr"], t);
  assert.deepEqual(be21Langs("018"), ["en", "fr"]);
  for (const num of ["BT11-153", "BT6-125", "BT3-123", "123p", "153p"]) assert.deepEqual(be21Langs(num), ["en"], num);
});

test("la tabella del repository copre i set di oggi e lo spagnolo di Lorcana non c'è mai", async () => {
  const t = await readTable();
  assert.ok(Object.keys(t.onepiece).length >= 97);
  assert.ok(Object.keys(t.dragonball).length >= 172);
  assert.ok(Object.keys(t.lorcana).length >= 28);
  for (const l of Object.values(t.lorcana)) assert.ok(!l.includes("es"));
  // Chinese Exclusives di One Piece: in nessuna lingua dell'app.
  assert.deepEqual(t.onepiece["4243"], []);
});

test("applySetLangs scrive «l» e dice nel registro i set senza fonte", () => {
  const data = { sets: [{ id: 3337, code: "op02p", name: "OP-02: Paramount War Promos", l: ["en", "jp"] }, { id: 1, code: "x", name: "Nuovo" }] };
  const log = [];
  applySetLangs("onepiece", data, undefined, { onepiece: { 3337: ["en"] } }, log);
  assert.deepEqual(data.sets[0].l, ["en"]);
  assert.equal(data.sets[1].l, undefined);
  assert.ok(log.some((l) => l.startsWith("! One Piece: 1 set senza lingue")));
});
