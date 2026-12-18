// Fotografia dei dati di PokemonPriceTracker per il listino (gradate nel listino, dicembre 2026). Il servizio graded-price
// salva nella tabella graded_prices i prezzi per voto che PokemonPriceTracker dà per un prodotto TCGplayer; il programma del
// listino li legge da questo file (`--gradate-ppt <file>`, PptSnapshot.parseAll in listino/src/main/kotlin/Riferimento.kt):
//
//   {"<id TCGplayer>": {"at": "<ora ISO UTC in cui il servizio li ha chiesti>", "data": {<risposta del servizio>}}}
//
// Il file resta nella cartella di lavoro della notte e non si pubblica: nel listino finiscono solo i valori finali.
// Nel registro (pubblico) solo numeri.
//
//   SUPABASE_SECRET_KEY=... node prezzi/src/gradate-ppt.js <gradate-ppt.json>
//
// Esce con 1 (senza scrivere il file) se la lettura non riesce: la parte «listino» si ferma (resta il listino di ieri),
// perché senza questi dati le gradate Pokémon perderebbero il prezzo di PokemonPriceTracker.
import fs from "node:fs/promises";
import { fetchRetry } from "./rete.js";

const SUPA = "https://lafgthxgasunkxrgwqng.supabase.co";
const PAGE = 1000;
const MAX_ROWS = 200_000;

/** Le righe della tabella (tcgplayer_id, data, fetched_at) nel formato del file; quelle senza id, data o ora si saltano. */
export function snapshotOf(rows) {
  const out = {};
  let skipped = 0;
  for (const r of rows) {
    const id = Number(r.tcgplayer_id);
    const at = typeof r.fetched_at === "string" ? new Date(r.fetched_at) : null;
    if (!Number.isInteger(id) || id <= 0 || !r.data || typeof r.data !== "object" || !at || isNaN(at)) { skipped++; continue; }
    out[id] = { at: at.toISOString().replace(/\.\d{3}Z$/, "Z"), data: r.data };
  }
  return { snapshot: out, skipped };
}

export async function readRows({ key, fetchFn = fetchRetry, page = PAGE, max = MAX_ROWS }) {
  const rows = [];
  for (let from = 0; ; from += page) {
    if (from >= max) throw new Error(`più di ${max} righe: lettura fermata`);
    const url = `${SUPA}/rest/v1/graded_prices?select=tcgplayer_id,data,fetched_at&order=tcgplayer_id.asc`;
    const r = await fetchFn(url, { headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + page - 1}`, "Range-Unit": "items" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const batch = await r.json();
    if (!Array.isArray(batch)) throw new Error("risposta non è un elenco");
    rows.push(...batch);
    if (batch.length < page) return rows;
  }
}

async function main() {
  const [out] = process.argv.slice(2);
  if (!out) { console.error("uso: node prezzi/src/gradate-ppt.js <gradate-ppt.json>"); process.exit(2); }
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) { console.log("! dati di PokemonPriceTracker non letti: chiave del database mancante"); process.exit(1); }
  try {
    const { snapshot, skipped } = snapshotOf(await readRows({ key }));
    await fs.writeFile(out, JSON.stringify(snapshot));
    console.log(`dati di PokemonPriceTracker: ${Object.keys(snapshot).length} prodotti` + (skipped ? ` (${skipped} righe saltate)` : ""));
  } catch (err) {
    console.log(`! dati di PokemonPriceTracker non letti: ${String(err?.message ?? err).slice(0, 120)}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
