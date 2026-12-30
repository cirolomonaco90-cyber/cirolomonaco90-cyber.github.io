// Il piano delle richieste a PokemonPriceTracker della notte (gradate nel listino, dicembre 2026; decisioni dell'utente del 16
// dicembre 2026): quali prodotti TCGplayer chiedere per primi coi crediti del giorno. Prima le copie gradate Pokémon salvate
// nelle collezioni (le chiavi delle copie, prezzi/src/chiavi-copie.js), poi le carte che valgono di più (Near Mint del listino
// inglese di ieri); mai le carte asiatiche (PokemonPriceTracker ha le vendite americane delle carte inglesi) e mai i prodotti
// con dati di PokemonPriceTracker di meno di 30 giorni. Il prodotto di una carta lo dice l'indice delle gradate del listino di
// ieri (gradate-tcgplayer-<lingua>) con la stessa regola del servizio (nucleo comune, `prodotto`).
//
//   node prezzi/src/gradate-piano.js <cartella del listino di ieri | url> <chiavi.tsv> <gradate-ppt.json> <giorno> > coda.json
//
// Scrive {"mode": "coda", "items": [{"tp", "reason", "card", "lang"}, ...]}: la richiesta del modo «coda» del servizio
// graded-price. Nel registro solo numeri.
import fs from "node:fs/promises";
import { fetchRetry } from "./rete.js";
import { nucleo } from "./nucleo-gradate.js";

const ASIAN = new Set(["ja", "ko", "zh-tw", "zh-cn", "id", "th"]);
const VARIANTS = { NORMAL: "N", REVERSE: "R", HOLO: "H", FIRST_EDITION: "F" };
const GRADERS = new Set(["PSA", "BGS", "CGC", "SGC"]);
// Quante voci legge il servizio in una volta (PostgREST: al massimo 1000).
export const MAX_ITEMS = 1000;

const unesc = (s) => decodeURIComponent(s);
/** La chiave della carta di una riga del listino: sezione e id corto (come ListinoText). */
export const keyOf = (sec, short) => (sec.startsWith("tp~") ? `tp-${short}` : sec === "~" ? short : `${sec}-${short}`);

/** Le righe (carta, variante, dettaglio, campi) di un file del listino o delle gradate, senza intestazione e fine. */
export function* rowsOf(text) {
  let sec = "", start = 0;
  while (start < text.length) {
    let end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    const line = text.slice(start, end);
    start = end + 1;
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("@")) { sec = unesc(line.slice(1)); continue; }
    const f = line.split("\t");
    yield { card: keyOf(sec, unesc(f[0])), variant: (f[1] ?? "").replace(/[!x]/g, ""), detail: unesc(f[2] ?? ""), f };
  }
}

/** Le copie gradate Pokémon non asiatiche delle chiavi: carta, lingua, variante (N R H F), dettaglio. */
export function gradedCopies(chiavi) {
  const out = [];
  for (const line of chiavi.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [card, game, lang, variant, detail, grader] = line.split("\t");
    if (game || !card || !lang || ASIAN.has(lang) || !GRADERS.has(grader)) continue;
    out.push({ card, lang, variant: VARIANTS[variant] ?? "N", detail: detail ?? "" });
  }
  return out;
}

/**
 * Il piano. [indexes] = lingua -> testo dell'indice gradate-tcgplayer; [listinoEn] = testo di pokemon-en; [snapshot] = la
 * fotografia di graded_prices ({tp: {at}}); [nucleoFns] = funzioni del nucleo.
 */
export function plan({ indexes, listinoEn, chiavi, snapshot, today, nucleoFns, max = MAX_ITEMS }) {
  const { prodotto, pptVecchi } = nucleoFns;
  const fresh = (tp) => snapshot[tp] && !pptVecchi(String(snapshot[tp].at).slice(0, 10), today);
  // Near Mint di ieri per carta, variante e dettaglio (il prodotto vale la più cara delle sue carte).
  const nm = new Map();
  for (const r of rowsOf(listinoEn ?? "")) if (r.f[3]) nm.set(`${r.card}\t${r.variant}\t${r.detail}`, Number(r.f[3]));
  const valueOf = new Map();
  const where = new Map();
  for (const r of rowsOf(indexes.en ?? "")) {
    const tp = Number(r.f[3]);
    if (!tp) continue;
    const v = nm.get(`${r.card}\t${r.variant}\t${r.detail}`) ?? 0;
    if (v >= (valueOf.get(tp) ?? -1)) { valueOf.set(tp, v); where.set(tp, r.card); }
  }
  const items = [], seen = new Set();
  let collection = 0, noProduct = 0, alreadyFresh = 0;
  const copies = gradedCopies(chiavi ?? "")
    .map((c) => ({ ...c, tp: indexes[c.lang] ? prodotto(indexes[c.lang], c.card, c.variant, c.detail || null) : -1 }));
  copies.sort((a, b) => (valueOf.get(b.tp) ?? 0) - (valueOf.get(a.tp) ?? 0));
  for (const c of copies) {
    if (c.tp < 0) { noProduct++; continue; }
    if (seen.has(c.tp)) continue;
    seen.add(c.tp);
    if (fresh(c.tp)) { alreadyFresh++; continue; }
    items.push({ tp: c.tp, reason: "collezione", card: c.card, lang: c.lang });
    collection++;
  }
  const byValue = [...valueOf].filter(([tp, v]) => v > 0 && !seen.has(tp)).sort((a, b) => b[1] - a[1]);
  for (const [tp] of byValue) {
    if (items.length >= max) break;
    if (fresh(tp)) { alreadyFresh++; continue; }
    items.push({ tp, reason: "valore", card: where.get(tp), lang: "en" });
  }
  return { items: items.slice(0, max), collection, noProduct, alreadyFresh };
}

async function read(base, name) {
  if (/^https?:/.test(base)) {
    const r = await fetchRetry(`${base}/${name}?t=${Date.now()}`, {}, { attempts: 3, waitMs: 5000 }).catch(() => null);
    return r?.ok ? r.text() : null;
  }
  return fs.readFile(`${base}/${name}`, "utf8").catch(() => null);
}

async function main() {
  const [base, chiaviFile, pptFile, today] = process.argv.slice(2);
  if (!base || !chiaviFile || !pptFile || !/^\d{4}-\d{2}-\d{2}$/.test(today ?? "")) {
    console.error("uso: node prezzi/src/gradate-piano.js <listino di ieri> <chiavi.tsv> <gradate-ppt.json> <aaaa-mm-gg>");
    process.exit(2);
  }
  const manifest = JSON.parse(await read(base, "manifesto.json") ?? "null");
  if (!manifest) { console.error("! piano delle gradate: manifesto di ieri non letto"); process.exit(1); }
  const fileOf = (n) => { const r = manifest.rimandi?.[n] ?? n; return manifest.file?.[r] ? `${r}.txt` : null; };
  const langs = new Set(["en"]);
  const chiavi = await fs.readFile(chiaviFile, "utf8").catch(() => "");
  for (const c of gradedCopies(chiavi)) langs.add(c.lang);
  const indexes = {};
  for (const l of langs) { const f = fileOf(`gradate-tcgplayer-${l}`); if (f) indexes[l] = await read(base, f); }
  const listinoEn = fileOf("pokemon-en") ? await read(base, fileOf("pokemon-en")) : null;
  const snapshot = JSON.parse(await fs.readFile(pptFile, "utf8"));
  const p = plan({ indexes, listinoEn, chiavi, snapshot, today, nucleoFns: await nucleo() });
  process.stdout.write(JSON.stringify({ mode: "coda", items: p.items }));
  console.error(`piano delle gradate: ${p.items.length} prodotti (copie in collezione ${p.collection}, senza prodotto ${p.noProduct}, ` +
    `con dati di PokemonPriceTracker recenti ${p.alreadyFresh})`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
