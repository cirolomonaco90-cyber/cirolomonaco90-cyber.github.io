// Lettura "fresca" del listino Cardmarket (src/listino.js): senza rete, con un CloudFront e un orologio finti.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readGuideDetailed, expectedDay, windowEnd, guideInfoDay, resetWait } from "../src/listino.js";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const MIN = 60_000;

/** Listino del giorno [day] come lo scrive Cardmarket (createdAt in ora tedesca). */
const created = (day) => `${day}T02:40:58+0100`;
const body = (day, trend = 1) => JSON.stringify({ version: 1, createdAt: created(day), priceGuides: [{ idProduct: 271439, idCategory: 52, trend }] });

/**
 * CloudFront finto: [voci] dice, per ogni voce ("identity", "gzip"), il giorno del listino che dà all'istante t (o lancia
 * un errore di rete). Conta le richieste: piccole (Range) e intere.
 */
function cloudfront(voci, clock, { full = null, ignoreRange = false } = {}) {
  const seen = { probes: 0, full: 0, fullBy: [], urls: new Set() };
  const fetchFn = async (url, init = {}) => {
    seen.urls.add(String(url));
    const h = init.headers ?? {};
    const voce = String(h["accept-encoding"] ?? "").includes("gzip") ? "gzip" : "identity";
    // [full]: il download intero può arrivare da un altro server del nodo, con un altro listino dei primi byte.
    const day = h.range || !full ? voci[voce](clock.t) : full[voce](clock.t);
    if (day instanceof Error) throw day;
    const text = body(day);
    const headers = { "last-modified": new Date(Date.parse(`${day}T01:41:04Z`)).toUTCString(), age: "100" };
    if (h.range && !ignoreRange) {
      seen.probes++;
      return new Response(text.slice(0, 200), { status: 206, headers: { ...headers, "content-range": `bytes 0-199/${text.length}` } });
    }
    if (h.range) seen.probes++;
    seen.full++;
    seen.fullBy.push(voce);
    return new Response(text, { status: 200, headers });
  };
  return { fetchFn, seen };
}

function clockAt(iso) {
  const clock = { t: Date.parse(iso), slept: 0 };
  clock.now = () => clock.t;
  clock.sleep = async (ms) => {
    clock.t += ms;
    clock.slept += ms;
  };
  return clock;
}

const quiet = () => {};
const opts = (clock, cf, extra = {}) => ({ fetchFn: cf.fetchFn, now: clock.now, sleepFn: clock.sleep, log: quiet, dir: null, registro: null, env: {}, ...extra });

test.beforeEach(() => resetWait());

test("giorno atteso e finestra dell'attesa", () => {
  assert.equal(expectedDay(Date.parse("2026-12-02T02:00:00Z")), "2026-12-02");
  assert.equal(expectedDay(Date.parse("2026-12-02T01:44:00Z")), "2026-12-01"); // prima dell'uscita: va bene quello di ieri
  assert.equal(expectedDay(Date.parse("2026-12-02T23:59:00Z")), "2026-12-02");
  assert.equal(windowEnd(Date.parse("2026-12-02T01:30:00Z")), null);
  assert.equal(new Date(windowEnd(Date.parse("2026-12-02T02:00:00Z"))).toISOString(), "2026-12-02T03:05:00.000Z"); // 01:50 + 60 + 15
  assert.equal(new Date(windowEnd(Date.parse("2026-12-02T02:00:00Z"), 120)).toISOString(), "2026-12-02T04:05:00.000Z");
  assert.equal(guideInfoDay({ createdAt: "2026-12-02T02:40:58+0100" }), "2026-12-02");
  assert.equal(guideInfoDay({ lastModified: "Wed, 02 Dec 2026 01:41:04 GMT" }), "2026-12-02"); // senza createdAt
  assert.equal(guideInfoDay({}), null);
});

test("di oggi al primo colpo: due richieste piccole e un solo download", async () => {
  const clock = clockAt("2026-12-02T02:00:00Z");
  const cf = cloudfront({ identity: () => "2026-12-02", gzip: () => "2026-12-02" }, clock);
  const r = await readGuideDetailed(6, opts(clock, cf));
  assert.equal(r.fresh, true);
  assert.equal(r.day, "2026-12-02");
  assert.equal(r.createdAt, "2026-12-02T02:40:58+0100");
  assert.equal(r.waitedMs, 0);
  assert.deepEqual([cf.seen.probes, cf.seen.full, r.requests], [2, 1, 3]);
  assert.equal(clock.slept, 0);
  assert.equal(r.guide.priceGuides[0].idProduct, 271439);
  assert.match(r.line, /^listino Cardmarket Pokémon \(6\): del 2026-12-02 \(createdAt 2026-12-02T02:40:58\+0100, voce /);
});

test("una voce di CloudFront vecchia e l'altra di oggi: si scarica quella di oggi, senza aspettare", async () => {
  // 2 dicembre 2026: la voce del job (gzip, quella che il fetch di Node usa da solo) dava ancora il listino dell'1.
  const clock = clockAt("2026-12-02T02:03:00Z");
  for (const [stale, fresh] of [["gzip", "identity"], ["identity", "gzip"]]) {
    resetWait();
    const cf = cloudfront({ [stale]: () => "2026-12-01", [fresh]: () => "2026-12-02" }, clock);
    const r = await readGuideDetailed(6, opts(clock, cf));
    assert.equal(r.fresh, true);
    assert.equal(r.day, "2026-12-02");
    assert.deepEqual(cf.seen.fullBy, [fresh]);
    assert.equal(clock.slept, 0);
    assert.match(r.line, /CloudFront dava anche quello del 2026-12-01/);
    assert.doesNotMatch(r.line, /^!/);
  }
});

test("vecchie tutte e due, poi una diventa di oggi: si aspetta un minuto alla volta", async () => {
  const clock = clockAt("2026-12-02T02:00:00Z");
  const start = clock.t;
  const cf = cloudfront({ identity: (t) => (t >= start + 7 * MIN ? "2026-12-02" : "2026-12-01"), gzip: () => "2026-12-01" }, clock);
  const lines = [];
  const r = await readGuideDetailed(6, opts(clock, cf, { log: (m) => lines.push(m) }));
  assert.equal(r.fresh, true);
  assert.equal(r.day, "2026-12-02");
  assert.equal(r.waitedMs, 7 * MIN);
  // 8 giri di due richieste piccole, il listino vecchio scaricato una volta (per avere almeno quello) e quello nuovo.
  assert.equal(cf.seen.probes, 16);
  assert.deepEqual(cf.seen.fullBy, ["identity", "identity"]);
  assert.ok(lines.some((l) => /CloudFront dà ancora quello del 2026-12-01 \(atteso il 2026-12-02\); riprovo ogni minuto fino alle 03:05 UTC/.test(l)));
  assert.match(r.line, /dopo 7 minuti di attesa/);
});

test("mai di oggi: dopo l'attesa massima si va avanti col più nuovo che c'è, con l'avviso", async () => {
  const clock = clockAt("2026-12-02T02:00:00Z");
  const cf = cloudfront({ identity: () => "2026-12-01", gzip: () => "2026-11-30" }, clock);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "listino-test-"));
  const registro = path.join(dir, "registro.txt");
  const r = await readGuideDetailed(6, opts(clock, cf, { env: { LISTINO_ATTESA_MIN: "30" }, registro }));
  assert.equal(r.fresh, false);
  assert.equal(r.day, "2026-12-01"); // il più nuovo dei due
  assert.equal(r.waitedMs, 30 * MIN);
  assert.equal(cf.seen.full, 1); // il vecchio non si riscarica a ogni giro
  assert.match(r.line, /^! listino Cardmarket Pokémon \(6\): usato quello del 2026-12-01 .*NON di oggi \(atteso il 2026-12-02\): dopo 30 minuti di attesa, attesa massima finita alle 02:30 UTC/);
  // Nel registro della parte: l'annuncio dell'attesa e la riga finale.
  const lines = (await fs.readFile(registro, "utf8")).trim().split("\n");
  assert.match(lines[0], /riprovo ogni minuto fino alle 02:30 UTC$/);
  assert.deepEqual(lines.slice(1), [r.line]);
  // Senza limite di LISTINO_ATTESA_MIN vale la fine della finestra (03:05 UTC).
  resetWait();
  const clock2 = clockAt("2026-12-02T02:00:00Z");
  const cf2 = cloudfront({ identity: () => "2026-12-01", gzip: () => "2026-12-01" }, clock2);
  const r2 = await readGuideDetailed(6, opts(clock2, cf2, { env: { LISTINO_ATTESA_MIN: "600" } }));
  assert.equal(r2.waitedMs, 65 * MIN);
  assert.match(r2.line, /fuori dalla finestra dell'attesa \(fino alle 03:05 UTC\)/);
  await fs.rm(dir, { recursive: true, force: true });
});

test("fuori dalla finestra (giro di giorno, riserva delle 13:00) e prima dell'uscita: nessuna attesa", async () => {
  const day = cloudfront({ identity: () => "2026-12-01", gzip: () => "2026-12-01" }, clockAt("2026-12-02T13:00:00Z"));
  const c1 = clockAt("2026-12-02T13:00:00Z");
  const r1 = await readGuideDetailed(6, opts(c1, cloudfront({ identity: () => "2026-12-01", gzip: () => "2026-12-01" }, c1)));
  assert.equal(c1.slept, 0);
  assert.equal(r1.fresh, false);
  assert.match(r1.line, /^! .*nessuna attesa, fuori dalla finestra/);
  assert.ok(day);
  // Alle 01:30 UTC quello di ieri è quello giusto: nessun avviso, nessuna attesa.
  const c2 = clockAt("2026-12-02T01:30:00Z");
  const r2 = await readGuideDetailed(6, opts(c2, cloudfront({ identity: () => "2026-12-01", gzip: () => "2026-12-01" }, c2)));
  assert.equal(c2.slept, 0);
  assert.equal(r2.fresh, true);
  assert.equal(r2.expected, "2026-12-01");
});

test("listino di un altro gioco: stesso giro, indirizzo e nome del gioco", async () => {
  const clock = clockAt("2026-12-02T02:05:00Z");
  const cf = cloudfront({ identity: () => "2026-12-01", gzip: () => "2026-12-02" }, clock);
  const r = await readGuideDetailed(18, opts(clock, cf));
  assert.equal(r.fresh, true);
  assert.deepEqual([...cf.seen.urls], ["https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_18.json"]);
  assert.match(r.line, /^listino Cardmarket One Piece \(18\): del 2026-12-02/);
});

test("errore di rete su una voce: vale l'altra; su tutte e due senza nulla: errore come prima", async () => {
  const clock = clockAt("2026-12-02T02:05:00Z");
  const down = () => new TypeError("fetch failed");
  const cf = cloudfront({ identity: down, gzip: () => "2026-12-02" }, clock);
  const r = await readGuideDetailed(6, opts(clock, cf));
  assert.equal(r.fresh, true);
  assert.deepEqual(cf.seen.fullBy, ["gzip"]);
  // Tutte e due giù: dopo i tentativi di rete il programma va in errore, come quando il listino non si leggeva.
  resetWait();
  const c2 = clockAt("2026-12-02T02:05:00Z");
  const lines = [];
  await assert.rejects(readGuideDetailed(6, opts(c2, cloudfront({ identity: down, gzip: down }, c2), { log: (m) => lines.push(m) })), /fetch failed/);
  assert.ok(lines.some((l) => /^! listino Cardmarket Pokémon \(6\): non letto/.test(l)));
});

test("stessa parte del job: il listino si riusa dalla copia e l'attesa si fa una volta sola", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "listino-parte-"));
  // Primo programma della parte: il listino di oggi c'è.
  const clock = clockAt("2026-12-02T02:05:00Z");
  const cf = cloudfront({ identity: () => "2026-12-02", gzip: () => "2026-12-02" }, clock);
  await readGuideDetailed(6, opts(clock, cf, { dir }));
  // Secondo programma: le voci dicono lo stesso listino, quindi niente download (solo le due richieste piccole).
  const cf2 = cloudfront({ identity: () => "2026-12-02", gzip: () => "2026-12-01" }, clock);
  const r2 = await readGuideDetailed(6, opts(clock, cf2, { dir }));
  assert.equal(r2.fresh, true);
  assert.equal(cf2.seen.full, 0);
  assert.equal(r2.source, "copia");
  assert.match(r2.line, /copia già scaricata in questa parte/);
  // Un listino mai di oggi in un altro gioco: il primo programma aspetta i suoi 20 minuti, il secondo (stessa parte,
  // stato in memoria perso come in un processo nuovo) non riaspetta.
  const stale = { identity: () => "2026-12-01", gzip: () => "2026-12-01" };
  const a = await readGuideDetailed(19, opts(clock, cloudfront(stale, clock), { dir, env: { LISTINO_ATTESA_MIN: "20" } }));
  assert.equal(a.waitedMs, 20 * MIN);
  resetWait();
  const b = await readGuideDetailed(13, opts(clock, cloudfront(stale, clock), { dir, env: { LISTINO_ATTESA_MIN: "20" } }));
  assert.equal(b.waitedMs, 0);
  assert.match(b.line, /nessuna attesa, attesa massima finita alle 02:25 UTC/);
  await fs.rm(dir, { recursive: true, force: true });
});

test("server che ignora il Range: la risposta intera della prova vale come scaricata, nessun download in più", async () => {
  const clock = clockAt("2026-12-02T02:05:00Z");
  const cf = cloudfront({ identity: () => "2026-12-02", gzip: () => "2026-12-02" }, clock, { ignoreRange: true });
  const r = await readGuideDetailed(6, opts(clock, cf));
  assert.equal(r.fresh, true);
  assert.equal(r.requests, 2);
  assert.equal(cf.seen.full, 2); // le due prove, già intere
  assert.equal(r.guide.priceGuides[0].idProduct, 271439);
});

test("i primi byte dicono di oggi ma il download intero dà quello di ieri: si riscarica al massimo ogni 10 minuti", async () => {
  // Revisione del 2 dicembre 2026: prima si riscaricavano 16 MB a ogni minuto della finestra (fino a 1 GB in una parte).
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "listino-riscarica-"));
  const clock = clockAt("2026-12-02T02:00:00Z");
  const start = clock.t;
  // Primi byte di oggi da subito; il download intero di ieri fino a 25 minuti dopo.
  const fullDay = (t) => (t >= start + 25 * MIN ? "2026-12-02" : "2026-12-01");
  const cf = cloudfront({ identity: () => "2026-12-02", gzip: () => "2026-12-01" }, clock, { full: { identity: fullDay, gzip: () => "2026-12-01" } });
  const r = await readGuideDetailed(6, opts(clock, cf, { dir }));
  assert.equal(r.fresh, true);
  assert.equal(r.day, "2026-12-02");
  // Download a 0, 10, 20 e 30 minuti (a 30 arriva quello di oggi): 4, non 26.
  assert.deepEqual(cf.seen.fullBy, ["identity", "identity", "identity", "identity"]);
  assert.equal(r.waitedMs, 30 * MIN);
  const info = JSON.parse(await fs.readFile(path.join(dir, "price_guide_6.info.json"), "utf8"));
  assert.equal(info.createdAt, "2026-12-02T02:40:58+0100");
  await fs.rm(dir, { recursive: true, force: true });
});

test("la copia della parte non si riscrive con un listino più vecchio di quello usato", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "listino-copia-"));
  // Primo programma: le voci sono dell'1 e del 30 novembre (si usa l'1); fuori dalla finestra, niente attesa.
  const clock = clockAt("2026-12-02T13:00:00Z");
  await readGuideDetailed(6, opts(clock, cloudfront({ identity: () => "2026-12-01", gzip: () => "2026-11-30" }, clock), { dir }));
  // Secondo programma: i primi byte della voce gzip dicono 2 dicembre ma il download intero dà il 29 novembre.
  const cf = cloudfront({ identity: () => "2026-11-30", gzip: () => "2026-12-02" }, clock, { full: { identity: () => "2026-11-30", gzip: () => "2026-11-29" } });
  const r = await readGuideDetailed(6, opts(clock, cf, { dir }));
  assert.equal(r.day, "2026-12-01"); // la copia della parte, più nuova di quello arrivato
  const info = JSON.parse(await fs.readFile(path.join(dir, "price_guide_6.info.json"), "utf8"));
  assert.equal(info.createdAt, "2026-12-01T02:40:58+0100");
  await fs.rm(dir, { recursive: true, force: true });
});

test("voce che non risponde ai primi byte e annuncio dell'attesa: nel registro della parte", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "listino-registro-"));
  const registro = path.join(dir, "registro.txt");
  const clock = clockAt("2026-12-02T02:00:00Z");
  const start = clock.t;
  const down = () => new TypeError("fetch failed");
  const cf = cloudfront({ identity: (t) => (t >= start + 2 * MIN ? "2026-12-02" : "2026-12-01"), gzip: down }, clock);
  const r = await readGuideDetailed(6, opts(clock, cf, { registro }));
  assert.equal(r.fresh, true);
  assert.match(r.line, /dopo 2 minuti di attesa .*; voci senza risposta: gzip: fetch failed$/);
  const lines = (await fs.readFile(registro, "utf8")).trim().split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^listino Cardmarket Pokémon \(6\): CloudFront dà ancora quello del 2026-12-01 .*riprovo ogni minuto fino alle 03:05 UTC$/);
  assert.equal(lines[1], r.line);
  await fs.rm(dir, { recursive: true, force: true });
});

test("nessun file di src legge un listino Cardmarket senza passare da listino.js", async () => {
  // 2 dicembre 2026: ogni programma aveva il suo getJson del listino e prendeva quello che CloudFront dava.
  const files = [];
  const walk = async (d) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.(m?js|ts|py|sh)$/.test(e.name)) files.push(p);
    }
  };
  await walk(SRC);
  // Anche gli script del job fuori da src (scripts/ e prezzi/immagini/, Python e bash), se ci sono: la copia pubblica del
  // job (pubblica-sito-e-job.sh) ha scripts/ accanto a prezzi/.
  for (const d of [path.join(SRC, "..", "immagini"), path.join(SRC, "..", "..", "scripts")]) {
    try {
      await walk(d);
    } catch {
      // cartella che in questa copia non c'è
    }
  }
  const bad = [];
  for (const f of files) {
    if (path.basename(f) === "listino.js") continue;
    // Commenti tolti (non i "//" degli indirizzi): un commento può nominare price_guide_6.json.
    const code = (await fs.readFile(f, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/^\s*#.*$/gm, "");
    const rel = path.relative(path.join(SRC, ".."), f);
    if (/price_?guide_|priceGuide\//i.test(code)) bad.push(rel);
    // L'indirizzo per l'archivio di Internet: solo storico.js, e solo per le copie dei giorni passati.
    if (/\barchiveGuideUrl\b/.test(code) && rel !== path.join("src", "storico.js")) bad.push(`${rel} (archiveGuideUrl)`);
  }
  assert.deepEqual(bad, [], "leggere il listino con readGuide di listino.js");
  // In storico.js archiveGuideUrl dà solo la costante GUIDE, usata solo per l'archivio di Internet (CDX e copie).
  const storico = await fs.readFile(path.join(SRC, "storico.js"), "utf8");
  assert.deepEqual(storico.match(/archiveGuideUrl\([^)]*\)/g), ["archiveGuideUrl(6)"]);
  const uses = storico.split("\n").filter((l) => /\bGUIDE\b/.test(l) && !/^\s*(\/\/|\*|\/\*\*)/.test(l)).map((l) => l.trim());
  assert.equal(uses.length, 3, uses.join("\n")); // definizione, CDX, lettura di una copia dell'archivio
  assert.ok(uses.every((l) => /^const GUIDE = archiveGuideUrl\(6\);$|web\.archive\.org/.test(l)), uses.join("\n"));
});
