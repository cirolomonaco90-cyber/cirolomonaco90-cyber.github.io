// Il listino della notte (tappa 2b del listino unico, 2 dicembre 2026): dopo il calcolo (programma listino, modo «listino»)
// e prima dei caricamenti. Confronta i file di oggi con quelli pubblicati il giorno prima e decide che cosa caricare.
//
// - Confronto per file (gioco e lingua, rimandi risolti): righe, righe con valore, voci cambiate di oltre il 30% e di oltre 3
//   volte nel valore Near Mint, voci sparite, voci che hanno perso il valore, voci nuove. Solo un avviso: i grandi cambi sono
//   attesi quando cambiano le regole.
// - Un file «ridotto» (meno dell'80% delle righe o delle righe con valore del giorno prima, o sparito: lo segna il programma
//   nel manifesto e lo rifà qui `reducedFrom` sui due manifesti) non si sovrascrive: resta quello di ieri, e con lui tutti i
//   nomi che oggi o ieri ne condividono il file (rimandi), così il manifesto non indica mai un file diverso da quello che c'è.
//   Il manifesto caricato è quello di oggi con quei nomi presi dal manifesto di ieri ("tenuti": nome -> giorno). La parte
//   finisce in errore (email), ma gli altri file si pubblicano. Un calo vero si accetta a mano: --accetta <nomi|tutti>
//   (LISTINO_ACCETTA, input "listino_accetta" del workflow), e da quel giorno il confronto riparte dal file nuovo. Un calo
//   previsto da un rilascio (lingue tolte dal catalogo...) si scrive in anticipo in prezzi/dati/listino-cali-attesi.json
//   (nomi, giorni dal-al, motivo): in quei giorni quei nomi si accettano da soli (18 dicembre 2026, dall'utente: "non puoi
//   fare in modo che si sblocchi in automatico?").
// - Controlli prima di caricare: valuta EUR, md5 di ogni file uguale a quello del manifesto, ogni rimando verso un file del
//   manifesto, manifesto di ieri letto se serve per tenere i file ridotti. Se uno non torna non si carica nulla.
//
//   node prezzi/src/listino-notte.js <uscita del programma> <cartella del piano> [--ieri <url della cartella pubblicata>]
//       [--ieri-manifesto <file già scaricato>] [--accetta <nomi>] [--ingredienti <tsv>] [--motore <versione.txt>]
//
// Scrive nella cartella del piano: carica.txt (i file da caricare, uno per riga, nell'ordine), manifesto.json (da caricare
// per ultimo), dettaglio.json (per stato/listino.json) e stampa le righe per il registro. Esce con 0, con 3 se qualche file
// resta quello di ieri (gli altri si caricano), con 1 se non si deve caricare niente.
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { fetchRetry } from "./rete.js";

const EXPECTED_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dati", "listino-cali-attesi.json");

/**
 * Le voci di un file del listino: chiave (sezione, id, variante, dettaglio) -> valore Near Mint in euro (null = senza). I file
 * delle gradate ("#gradate", dicembre 2026) hanno nella chiave anche ente e voto e come valore quello della copia gradata; gli
 * indici TCGplayer delle gradate ("#tcgplayer") hanno come valore 1 (c'è un prodotto: un cambio di prodotto non è un cambio di
 * prezzo).
 */
export function parseListino(text) {
  const rows = new Map();
  let dec = null, section = "", head = null, kind = "listino";
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    const line = text.slice(start, end);
    start = end + 1;
    if (!line) continue;
    if (line.startsWith("#listino") || line.startsWith("#gradate") || line.startsWith("#tcgplayer")) {
      head = Object.fromEntries(line.split("\t").slice(1).map((f) => [f.slice(0, f.indexOf("=")), f.slice(f.indexOf("=") + 1)]));
      dec = Number(head.dec ?? 0);
      kind = line.slice(1, line.indexOf("\t") < 0 ? line.length : line.indexOf("\t"));
      continue;
    }
    // Ultima riga "#fine" (righe di prodotti e byte prima di lei): non è un prodotto.
    if (line.startsWith("#")) continue;
    if (line.startsWith("@")) { section = line.slice(1); continue; }
    const f = line.split("\t");
    const variant = (f[1] ?? "").replace(/[!x]/g, "");
    if (kind === "gradate") {
      rows.set(`${section}\t${f[0]}\t${variant}\t${f[2] ?? ""}\t${f[3] ?? ""}\t${f[4] ?? ""}`, f[5] ? Number(f[5]) / 10 ** (dec ?? 0) : null);
      continue;
    }
    if (kind === "tcgplayer") {
      rows.set(`${section}\t${f[0]}\t${variant}\t${f[2] ?? ""}`, f[3] ? 1 : null);
      continue;
    }
    const nm = f[3] ? Number(f[3]) / 10 ** (dec ?? 0) : null;
    rows.set(`${section}\t${f[0]}\t${variant}\t${f[2] ?? ""}`, nm);
  }
  return { head, rows };
}

/** Confronto di due file dello stesso nome. */
export function compare(before, after) {
  const s = { righe: after.rows.size, con_valore: 0, ieri_righe: before.rows.size, ieri_con_valore: 0,
    oltre_30: 0, oltre_3x: 0, sparite: 0, senza_piu_valore: 0, nuove: 0, esempi_3x: [] };
  for (const v of after.rows.values()) if (v != null) s.con_valore++;
  for (const [k, old] of before.rows) {
    if (old != null) s.ieri_con_valore++;
    if (!after.rows.has(k)) { s.sparite++; continue; }
    const now = after.rows.get(k);
    if (old == null || old <= 0) continue;
    if (now == null) { s.senza_piu_valore++; continue; }
    const r = now / old;
    if (Math.abs(r - 1) > 0.3) s.oltre_30++;
    if (r > 3 || r < 1 / 3) {
      s.oltre_3x++;
      if (s.esempi_3x.length < 5) s.esempi_3x.push(`${k.split("\t").filter(Boolean).join(" ")}: ${old} -> ${now}`);
    }
  }
  for (const k of after.rows.keys()) if (!before.rows.has(k)) s.nuove++;
  return s;
}

/**
 * Un file da guardare: oltre l'1% delle voci cambiate di oltre 3 volte, oltre il 2% delle voci sparite o senza più valore,
 * o meno del 95% delle righe di ieri. Sotto queste soglie i cambi sono quelli di ogni giorno.
 */
export function isNotable(s) {
  if (s.nuovo || s.sparito) return false;
  return s.oltre_3x > s.righe * 0.01 || s.sparite > s.ieri_righe * 0.02 ||
    s.senza_piu_valore > s.ieri_con_valore * 0.02 || s.righe < s.ieri_righe * 0.95;
}

/** Il file fisico di un nome nel manifesto (un rimando porta al suo file), null se il nome non c'è. */
export function resolve(m, name) {
  if (!m) return null;
  if (m.rimandi?.[name]) return m.rimandi[name];
  return m.file?.[name] ? name : null;
}

export const namesOf = (m) => (m ? [...Object.keys(m.file ?? {}), ...Object.keys(m.rimandi ?? {})] : []);

/** I nomi ridotti segnati dal programma ("pokemon-it: 10 righe, il giorno prima 66324" / "x: non c'è più ..."). */
export function reducedNames(m) {
  return [...new Set((m.ridotti ?? []).map((s) => String(s).split(":")[0].trim()).filter(Boolean))];
}

/** Righe e righe con valore di un nome del manifesto (un rimando ha quelle del suo file), null se il nome non c'è. */
function counts(m, name) {
  const f = resolve(m, name);
  return f ? { righe: m.file[f].righe ?? 0, con_valore: m.file[f].con_valore ?? 0 } : null;
}

/**
 * La stessa regola del programma (ScriviListino.write), rifatta qui sui due manifesti: un nome con meno dell'80% delle righe
 * o delle righe con valore di ieri (da 100 in su), o sparito (se ieri aveva almeno 100 righe). Così il controllo regge anche se il programma non ha letto il
 * manifesto di ieri.
 */
export function reducedFrom(today, yesterday) {
  if (!yesterday) return [];
  const out = [];
  for (const n of namesOf(yesterday)) {
    const b = counts(yesterday, n), a = counts(today, n);
    // Sparito: tenuto di ieri solo se aveva almeno 100 righe (come i ridotti); un file piccolo che sparisce esce dal manifesto.
    if (!a) { if ((b.righe ?? 0) >= 100) out.push(n); continue; }
    if ((b.righe >= 100 && a.righe < b.righe * 0.8) || (b.con_valore >= 100 && a.con_valore < b.con_valore * 0.8)) out.push(n);
  }
  return out;
}

/** I nomi accettati a mano (LISTINO_ACCETTA, "tutti" = ogni nome): un file davvero più piccolo si pubblica lo stesso. */
export function accepted(list, names) {
  const a = String(list ?? "").split(/[,\s]+/).filter(Boolean);
  return a.includes("tutti") ? new Set(names) : new Set(a);
}

/**
 * I cali previsti per il giorno [day] del listino ("2026-12-19"): [data] = contenuto di listino-cali-attesi.json
 * ({cali: [{file: [nomi], dal, al, motivo}]}). Restituisce nome -> motivo, solo per i nomi in [names] (i ridotti di oggi).
 * Le date sono comprese; una voce senza date o scritta male non vale (meglio fermarsi che accettare un calo per sbaglio).
 */
export function expectedDrops(data, day, names) {
  const out = new Map();
  const ok = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  for (const c of data?.cali ?? []) {
    if (!ok(c?.dal) || !ok(c?.al) || !Array.isArray(c?.file) || !ok(day)) continue;
    if (day < c.dal || day > c.al) continue;
    for (const n of names) if (c.file.includes(n) && !out.has(n)) out.set(n, String(c.motivo ?? ""));
  }
  return out;
}

/**
 * Il piano dei caricamenti: [today] e [yesterday] sono i manifesti (yesterday null = primo listino). I nomi ridotti restano di
 * ieri insieme a tutti i nomi che oggi o ieri ne condividono il file. Restituisce i file da caricare, il manifesto da
 * caricare e i nomi tenuti.
 */
export function plan(today, yesterday, reduced) {
  const kept = new Set(yesterday ? reduced.filter((n) => resolve(yesterday, n)) : []);
  const all = [...new Set([...namesOf(today), ...namesOf(yesterday)])];
  for (let grew = true; grew;) {
    grew = false;
    const files = new Set();
    for (const n of kept) for (const f of [resolve(today, n), resolve(yesterday, n)]) if (f) files.add(f);
    for (const m of all) {
      if (kept.has(m)) continue;
      if (files.has(resolve(today, m)) || files.has(resolve(yesterday, m)) || files.has(m)) { kept.add(m); grew = true; }
    }
  }
  const out = structuredClone(today);
  out.file ??= {};
  out.rimandi ??= {};
  const tenuti = {};
  for (const n of kept) {
    delete out.file[n];
    delete out.rimandi[n];
  }
  for (const n of kept) {
    if (yesterday.file?.[n]) {
      out.file[n] = { ...yesterday.file[n], giorno: yesterday.file[n].giorno ?? yesterday.giorno };
      tenuti[n] = out.file[n].giorno;
    } else if (yesterday.rimandi?.[n]) {
      out.rimandi[n] = yesterday.rimandi[n];
      tenuti[n] = yesterday.file?.[yesterday.rimandi[n]]?.giorno ?? yesterday.giorno;
    }
  }
  const upload = Object.keys(today.file ?? {}).filter((n) => !kept.has(n));
  if (Object.keys(tenuti).length) out.tenuti = tenuti;
  const files = Object.values(out.file);
  out.totale = { ...(out.totale ?? {}), file: files.length, nomi: namesOf(out).length,
    righe: files.reduce((a, f) => a + (f.righe ?? 0), 0), byte: files.reduce((a, f) => a + (f.byte ?? 0), 0),
    gzip: files.reduce((a, f) => a + (f.gzip ?? 0), 0) };
  return { upload, manifest: out, kept: [...kept].sort() };
}

/** Controlli del manifesto da caricare: valuta, versione, rimandi verso file che ci sono. Restituisce i problemi. */
export function checkManifest(m) {
  const p = [];
  if (m.valuta !== "EUR") p.push(`valuta ${m.valuta}`);
  if (m.v !== 1) p.push(`versione del formato ${m.v}`);
  for (const [n, t] of Object.entries(m.rimandi ?? {})) if (!m.file?.[t]) p.push(`rimando ${n} -> ${t} verso un file che non c'è`);
  for (const [n, f] of Object.entries(m.file ?? {})) if (!/^[a-z0-9-]+$/.test(n) || !/^[0-9a-f]{32}$/.test(f.md5 ?? "")) p.push(`voce ${n} non valida`);
  return p;
}

const md5 = (buf) => crypto.createHash("md5").update(buf).digest("hex");

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) opt[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  return { pos, opt };
}

async function main() {
  const { pos: [outDir, planDir], opt } = parseArgs(process.argv.slice(2));
  if (!outDir || !planDir) { console.error("uso: node prezzi/src/listino-notte.js <uscita> <piano> [--ieri <url>] [--ingredienti <tsv>] [--motore <file>]"); process.exit(2); }
  await fs.mkdir(planDir, { recursive: true });
  const lines = [];
  const today = JSON.parse(await fs.readFile(path.join(outDir, "manifesto.json"), "utf8"));
  // I file di oggi devono essere quelli del manifesto (md5).
  const problems = checkManifest(today);
  for (const [n, f] of Object.entries(today.file ?? {})) {
    const buf = await fs.readFile(path.join(outDir, `${n}.txt`)).catch(() => null);
    if (!buf) problems.push(`${n}.txt non scritto`);
    else if (md5(buf) !== f.md5) problems.push(`${n}.txt diverso dal manifesto`);
  }
  // Ieri: manifesto e file (solo per il confronto e per i nomi da tenere). Il manifesto è quello già scaricato da
  // job-notte.sh e dato al programma (--ieri-manifesto): riscaricarlo qui poteva non riuscire e far caricare i file ridotti.
  let yesterday = null;
  const older = new Map();
  if (opt["ieri-manifesto"]) {
    try { yesterday = JSON.parse(await fs.readFile(opt["ieri-manifesto"], "utf8")); }
    catch { problems.push("manifesto di ieri non leggibile"); }
  } else if (opt.ieri) {
    const r = await fetchRetry(`${opt.ieri}/manifesto.json?t=${Date.now()}`, {}, { attempts: 3, waitMs: 5000 }).catch(() => null);
    if (r?.ok) yesterday = await r.json();
    else problems.push(`manifesto di ieri non letto (HTTP ${r?.status ?? "senza risposta"})`);
  }
  // Il programma ha trovato file ridotti ma qui non c'è ieri con cui tenerli: non si carica niente.
  if (!yesterday && (today.ridotti ?? []).length) problems.push("file ridotti senza il manifesto di ieri per tenerli");
  // I file di ieri solo con l'indirizzo della cartella pubblicata (senza, niente confronto per file).
  if (yesterday && opt.ieri) {
    for (const f of Object.keys(yesterday.file ?? {})) {
      const r = await fetchRetry(`${opt.ieri}/${f}.txt?t=${Date.now()}`, {}, { attempts: 3, waitMs: 5000 }).catch(() => null);
      if (r?.ok) older.set(f, parseListino(await r.text()));
      else lines.push(`! ${f}.txt di ieri non letto: niente confronto per quel file`);
    }
  }
  // Ridotti: quelli del programma più quelli rifatti qui sui due manifesti, meno quelli accettati a mano (--accetta).
  const found = [...new Set([...reducedNames(today), ...reducedFrom(today, yesterday)])].sort();
  const accept = accepted(opt.accetta, found);
  // Cali previsti da un rilascio (listino-cali-attesi.json): accettati da soli nei giorni scritti.
  let expectedData = null;
  try { expectedData = JSON.parse(await fs.readFile(opt["cali-attesi"] ?? EXPECTED_PATH, "utf8")); }
  catch (e) { if (e?.code !== "ENOENT") lines.push(`! listino-cali-attesi.json non leggibile (${e?.message ?? e}): nessun calo accettato da solo`); }
  const expected = expectedDrops(expectedData, today.giorno, found.filter((n) => !accept.has(n)));
  for (const n of expected.keys()) accept.add(n);
  const reduced = found.filter((n) => !accept.has(n));
  const acceptedNow = found.filter((n) => accept.has(n));
  const byHand = acceptedNow.filter((n) => !expected.has(n));
  if (byHand.length) lines.push(`! file più piccoli di ieri accettati a mano (LISTINO_ACCETTA): ${byHand.join(", ")}`);
  if (expected.size) lines.push(`! file più piccoli di ieri accettati perché attesi (listino-cali-attesi.json): ${[...expected].map(([n, m]) => m ? `${n} (${m})` : n).join(", ")}`);
  const p = plan(today, yesterday, reduced);
  problems.push(...checkManifest(p.manifest));
  // Confronto per nome.
  const confronto = {};
  const parsedToday = new Map();
  for (const n of namesOf(today).sort()) {
    const tf = resolve(today, n), yf = resolve(yesterday, n);
    if (!parsedToday.has(tf)) parsedToday.set(tf, parseListino(await fs.readFile(path.join(outDir, `${tf}.txt`), "utf8")));
    const after = parsedToday.get(tf);
    const before = yf ? older.get(yf) : null;
    confronto[n] = before ? compare(before, after) : { righe: after.rows.size, con_valore: [...after.rows.values()].filter((v) => v != null).length, nuovo: true };
  }
  for (const n of namesOf(yesterday)) if (!(n in confronto)) confronto[n] = { sparito: true };
  // Righe per il registro: totali, poi solo i file da guardare.
  // Nel registro solo i file da guardare (lo stato tiene le ultime 40 righe; il confronto intero è nel dettaglio).
  for (const [n, s] of Object.entries(confronto)) if (s.sparito) lines.push(`! ${n}: c'era ieri e oggi no`);
  const notable = Object.entries(confronto).filter(([, s]) => isNotable(s))
    .sort((a, b) => b[1].oltre_3x / b[1].righe - a[1].oltre_3x / a[1].righe);
  for (const [n, s] of notable.slice(0, 12)) {
    lines.push(`${n}: ${s.righe} righe (ieri ${s.ieri_righe}), oltre 3 volte ${s.oltre_3x}, sparite ${s.sparite}, senza più valore ${s.senza_piu_valore}`);
  }
  if (notable.length > 12) lines.push(`... e altri ${notable.length - 12} file da guardare (dettaglio in stato/listino.json)`);
  const tot = Object.values(confronto).reduce((a, s) => ({ r: a.r + (s.righe ?? 0), v: a.v + (s.con_valore ?? 0), c30: a.c30 + (s.oltre_30 ?? 0), c3: a.c3 + (s.oltre_3x ?? 0), sp: a.sp + (s.sparite ?? 0) }), { r: 0, v: 0, c30: 0, c3: 0, sp: 0 });
  lines.push(`listino ${today.giorno}: ${namesOf(today).length} nomi, ${Object.keys(today.file ?? {}).length} file, ${tot.r} righe (${tot.v} con valore)` +
    (yesterday ? `; rispetto a ieri (${yesterday.giorno}) oltre il 30%: ${tot.c30}, oltre 3 volte: ${tot.c3}, sparite: ${tot.sp}` : "; primo listino, niente confronto"));
  if (p.kept.length) {
    const days = [...new Set(Object.values(p.manifest.tenuti ?? {}))].sort();
    lines.push(`! file tenuti di ieri (molto più piccoli o spariti; i più vecchi del ${days[0] ?? "?"}): ${p.kept.join(", ")}`);
    lines.push(`! se il calo è vero: rilanciare la parte listino con listino_accetta=${reduced.join(",")} (o LISTINO_ACCETTA sul Mac)`);
  }
  if (problems.length) lines.push(...problems.slice(0, 10).map((x) => `! listino non caricato: ${x}`));
  // Ingredienti e motore per lo stato.
  const ingredienti = opt.ingredienti ? (await fs.readFile(opt.ingredienti, "utf8")).trim().split("\n").filter(Boolean).map((l) => {
    const [nome, percorso, md5sum, byte, modificato] = l.split("\t");
    return { nome, percorso, md5: md5sum || null, byte: Number(byte) || 0, modificato: modificato || null };
  }) : [];
  const motore = opt.motore ? Object.fromEntries((await fs.readFile(opt.motore, "utf8").catch(() => "")).split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {};
  const ok = problems.length === 0;
  await fs.writeFile(path.join(planDir, "carica.txt"), ok ? p.upload.map((n) => `${n}.txt`).join("\n") + "\n" : "");
  await fs.writeFile(path.join(planDir, "manifesto.json"), JSON.stringify(p.manifest, null, 1) + "\n");
  await fs.writeFile(path.join(planDir, "dettaglio.json"), JSON.stringify({ giorno: today.giorno, regole: today.regole, motore, ingredienti,
    caricati: ok ? p.upload : [], tenuti: p.manifest.tenuti ?? {}, ridotti: found, accettati: acceptedNow, attesi: [...expected.keys()], problemi: problems,
    note: today.note ?? [], fuori: today.fuori ?? {}, confronto }, null, 1));
  console.log(lines.join("\n"));
  process.exit(!ok ? 1 : p.kept.length ? 3 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
