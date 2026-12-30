// Il listino della notte (listino-notte.js): lettura dei file, confronto con ieri, file tenuti di ieri, senza rete.
import test from "node:test";
import assert from "node:assert/strict";
import { parseListino, compare, plan, resolve, reducedNames, checkManifest, reducedFrom, accepted, expectedDrops } from "../src/listino-notte.js";

const HEAD = "#listino\tv=1\tgioco=pokemon\tgiorno=2026-11-30\tregole=x\tvaluta=EUR\tdec=4\tpct=105,100,85,70,55,40,25\tcondizioni=tutte\tprefisso=\tsezioni=id\n";

test("lettura: sezioni, segni tolti dalla variante, righe senza prezzo, decimali dell'intestazione", () => {
  const { head, rows } = parseListino(HEAD + "@base1\n4\tH!\tsubtype:unlimited\t9021330\tm2016681\tc\n4\tF\tsubtype:shadowless\t20588893\tm-1\n45\tRx\n");
  assert.equal(head.valuta, "EUR");
  assert.equal(rows.get("base1\t4\tH\tsubtype:unlimited"), 902.133);
  assert.equal(rows.get("base1\t4\tF\tsubtype:shadowless"), 2058.8893);
  assert.equal(rows.get("base1\t45\tR\t"), null);
  assert.equal(rows.size, 3);
});

test("confronto: oltre il 30%, oltre 3 volte, sparite, senza più valore, nuove", () => {
  const before = parseListino(HEAD + "@s\n1\tN\t\t10000\n2\tN\t\t10000\n3\tN\t\t10000\n4\tN\t\t10000\n5\tN\t\t10000\n");
  const after = parseListino(HEAD + "@s\n1\tN\t\t10500\n2\tN\t\t14000\n3\tN\t\t40000\n4\tN\n6\tN\t\t1\n");
  const s = compare(before, after);
  assert.equal(s.righe, 5);
  assert.equal(s.con_valore, 4);
  assert.equal(s.oltre_30, 2); // 1,4 e 4 volte
  assert.equal(s.oltre_3x, 1);
  assert.equal(s.sparite, 1); // la 5
  assert.equal(s.senza_piu_valore, 1); // la 4
  assert.equal(s.nuove, 1); // la 6
});

const man = (giorno, file, rimandi = {}, ridotti = []) => ({
  v: 1, giorno, valuta: "EUR", file: Object.fromEntries(file.map((n) => [n, { righe: 100, byte: 10, gzip: 5, md5: "0".repeat(32) }])),
  rimandi, ridotti,
});

test("niente di ridotto: si carica tutto e il manifesto è quello di oggi", () => {
  const t = man("2026-12-02", ["pokemon-it", "pokemon-nl"], { "pokemon-pl": "pokemon-nl" });
  const p = plan(t, man("2026-12-01", ["pokemon-it", "pokemon-nl"], { "pokemon-pl": "pokemon-nl" }), []);
  assert.deepEqual(p.upload, ["pokemon-it", "pokemon-nl"]);
  assert.deepEqual(p.kept, []);
  assert.equal(p.manifest.tenuti, undefined);
  assert.deepEqual(checkManifest(p.manifest), []);
});

test("un file ridotto resta quello di ieri, coi nomi che ne condividono il file oggi o ieri", () => {
  // Ieri pl rimandava a nl; oggi pl ha un file suo e ru rimanda a nl. nl è ridotto: restano di ieri nl, pl (ieri su nl) e ru
  // (oggi su nl): caricare il pl di oggi non serve, perché il manifesto lo dà ancora su nl.
  const y = man("2026-12-01", ["pokemon-it", "pokemon-nl", "pokemon-ru"], { "pokemon-pl": "pokemon-nl" });
  const t = man("2026-12-02", ["pokemon-it", "pokemon-nl", "pokemon-pl"], { "pokemon-ru": "pokemon-nl" }, ["pokemon-nl: 10 righe, il giorno prima 100"]);
  const p = plan(t, y, reducedNames(t));
  assert.deepEqual(p.kept, ["pokemon-nl", "pokemon-pl", "pokemon-ru"]);
  assert.deepEqual(p.upload, ["pokemon-it"]);
  assert.equal(resolve(p.manifest, "pokemon-pl"), "pokemon-nl");
  assert.equal(resolve(p.manifest, "pokemon-ru"), "pokemon-ru");
  assert.deepEqual(p.manifest.tenuti, { "pokemon-nl": "2026-12-01", "pokemon-pl": "2026-12-01", "pokemon-ru": "2026-12-01" });
  assert.deepEqual(checkManifest(p.manifest), []);
  assert.equal(p.manifest.totale.file, 3);
});

test("un nome sparito oggi resta quello di ieri; primo listino senza ieri: tutto caricato", () => {
  const y = man("2026-12-01", ["pokemon-it", "yugioh-pt"]);
  const t = man("2026-12-02", ["pokemon-it"], {}, ["yugioh-pt: non c'è più (il giorno prima 100 righe)"]);
  const p = plan(t, y, reducedNames(t));
  assert.deepEqual(p.kept, ["yugioh-pt"]);
  assert.deepEqual(p.upload, ["pokemon-it"]);
  assert.ok(p.manifest.file["yugioh-pt"]);
  const first = plan(t, null, reducedNames(t));
  assert.deepEqual(first.upload, ["pokemon-it"]);
  assert.deepEqual(first.kept, []);
});

test("controlli del manifesto: valuta, rimandi verso file che non ci sono", () => {
  const m = man("2026-12-02", ["pokemon-it"], { "pokemon-pl": "pokemon-nl" });
  m.valuta = "USD";
  const p = checkManifest(m);
  assert.equal(p.length, 2);
});

test("la riga «#fine» non è un prodotto", () => {
  const { rows } = parseListino(HEAD + "@s\n1\tN\t\t10000\n#fine\trighe=1\tbyte=200\n");
  assert.equal(rows.size, 1);
});

test("ridotti rifatti sui due manifesti: righe, righe con valore, nomi spariti, rimandi; accettati a mano", () => {
  const m = (file, rimandi = {}) => ({ v: 1, valuta: "EUR", file, rimandi });
  const y = m({ "pokemon-it": { righe: 1000, con_valore: 900 }, "pokemon-nl": { righe: 1000, con_valore: 900 }, "yugioh-it": { righe: 1000, con_valore: 900 }, "lorcana-it": { righe: 50, con_valore: 50 } },
    { "pokemon-pl": "pokemon-nl", "yugioh-zz": "yugioh-it" });
  // Il manifesto pubblicato è quello scritto con spazi e a capo: si legge lo stesso (qui gli oggetti, non il testo).
  const t = m({ "pokemon-it": { righe: 1000, con_valore: 500 }, "pokemon-nl": { righe: 790, con_valore: 790 }, "yugioh-it": { righe: 1000, con_valore: 900 }, "lorcana-it": { righe: 10, con_valore: 1 } },
    { "pokemon-pl": "pokemon-nl" });
  assert.deepEqual(reducedFrom(t, y).sort(), ["pokemon-it", "pokemon-nl", "pokemon-pl", "yugioh-zz"]);
  assert.deepEqual(reducedFrom(t, null), []);
  assert.deepEqual([...accepted("pokemon-it, yugioh-zz", [])].sort(), ["pokemon-it", "yugioh-zz"]);
  assert.deepEqual([...accepted("tutti", ["a", "b"])].sort(), ["a", "b"]);
  assert.equal(accepted("", ["a"]).size, 0);
});

test("file delle gradate e indice TCGplayer: chiave con ente e voto, valore della copia gradata", () => {
  const g = parseListino("#gradate\tv=1\tgioco=gradate-pokemon\tgiorno=2026-12-16\tregole=x\tvaluta=EUR\tdec=4\tpct=105,100,85,70,55,40,25\tprefisso=\n" +
    "@base1\n4\tH\t\tPSA\t10\t20000000\tp\tb=20000000,n=5,d=2026-12-16,tp=42382\n4\tH\t\tPSA\t9\t\t\tr=1,rn=1\n#fine\trighe=2\tbyte=10\n");
  assert.deepEqual([...g.rows], [["base1\t4\tH\t\tPSA\t10", 2000], ["base1\t4\tH\t\tPSA\t9", null]]);
  const t = parseListino("#tcgplayer\tv=1\tgiorno=2026-12-16\tregole=x\n@base1\n4\tH\t\t42382\n");
  assert.deepEqual([...t.rows], [["base1\t4\tH\t", 1]]);
});

test("un file piccolo che sparisce esce dal manifesto, uno grande resta tenuto", () => {
  const ieri = { file: { "gradate-topps-libere": { righe: 3, con_valore: 3, md5: "a".repeat(32) }, "pokemon-it": { righe: 5000, con_valore: 4000, md5: "b".repeat(32) } } };
  const oggi = { file: {} };
  assert.deepEqual(reducedFrom(oggi, ieri), ["pokemon-it"]);
});

test("cali attesi: accettati solo nei giorni scritti e solo per i nomi elencati", async () => {
  const data = { cali: [{ file: ["topps-it", "gradate-topps-it"], dal: "2026-12-19", al: "2026-12-21", motivo: "lingue Topps" }] };
  const found = ["topps-it", "pokemon-it", "gradate-topps-it"];
  assert.deepEqual([...expectedDrops(data, "2026-12-19", found).keys()].sort(), ["gradate-topps-it", "topps-it"]);
  assert.equal(expectedDrops(data, "2026-12-21", found).get("topps-it"), "lingue Topps");
  assert.equal(expectedDrops(data, "2026-12-18", found).size, 0);
  assert.equal(expectedDrops(data, "2026-12-22", found).size, 0);
  assert.equal(expectedDrops(data, "2026-12-19", ["pokemon-it"]).size, 0);
  assert.equal(expectedDrops({ cali: [{ file: ["topps-it"], dal: "19/12/2026", al: "2026-12-21" }] }, "2026-12-19", found).size, 0);
  assert.equal(expectedDrops(null, "2026-12-19", found).size, 0);
  // Il file vero del repo: si legge e ogni voce ha date valide.
  const fs = await import("node:fs/promises");
  const vero = JSON.parse(await fs.readFile(new URL("../dati/listino-cali-attesi.json", import.meta.url), "utf8"));
  for (const c of vero.cali) {
    assert.match(c.dal, /^\d{4}-\d{2}-\d{2}$/); assert.match(c.al, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(c.dal <= c.al && Array.isArray(c.file) && c.file.length);
  }
});
