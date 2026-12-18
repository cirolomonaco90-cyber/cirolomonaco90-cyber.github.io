// Chiavi delle copie salvate per il listino (tappa 2b del listino unico, 2 dicembre 2026). Il listino mette anche le
// combinazioni che il catalogo non propone ma che qualcuno ha in collezione (lingua o edizione che il set non ha: le YAP1
// giapponesi, la PGD-036 italiana...), così ogni copia salvata ha la sua riga. Il programma del listino le riceve con
// `--chiavi <file>` (formato letto da CopyKey.parse in listino/src/main/kotlin/Riferimento.kt):
//
//   #chiavi v1
//   <carta>\t<gioco>\t<lingua>\t<variante>\t<dettaglio>[\t<ente>\t<voto>]
//
// Ente e voto (dicembre 2026, gradate nel listino): solo per le copie gradate, perché il listino abbia la riga gradata di ogni
// copia salvata anche quando nessuna fonte ha un prezzo per quel voto.
//
// Da owned_cards di tutti gli utenti si leggono SOLO questi campi delle copie non eliminate (data->>cardId, game,
// lang, variantName, variantDetail, grader, grade): mai utente, uid, quantità, condizione, prezzi pagati, raccoglitore o note. Righe uguali
// una volta sola, in ordine: il file non dice né chi né quante. Le carte libere Topps ("tt:-…", scritte dagli utenti)
// restano fuori: il listino non le ha. Nel registro (pubblico) solo numeri, mai una chiave.
//
//   SUPABASE_SECRET_KEY=... node prezzi/src/chiavi-copie.js <chiavi.tsv>
//
// Esce con 1 (senza scrivere il file) se la lettura non riesce: il listino si fa senza chiavi e lo stato lo dice.
import fs from "node:fs/promises";
import { fetchRetry } from "./rete.js";

const SUPA = "https://lafgthxgasunkxrgwqng.supabase.co";
const PAGE = 1000;
/** Righe lette al massimo: oltre, qualcosa non va (oggi circa 2.000 copie in tutto). */
const MAX_ROWS = 500_000;
/** Le varianti che il programma del listino conosce (enum Variant dell'app): una sconosciuta si salta e si conta. */
export const VARIANTS = ["NORMAL", "REVERSE", "HOLO", "FIRST_EDITION"];
export const HEADER = "#chiavi v1";

const ID = /^[A-Za-z0-9][A-Za-z0-9._:~!%+\/-]{0,99}$/;
const GAME = /^[a-z][a-z0-9-]{0,29}$/;
const LANG = /^[a-z]{2}(-[a-z]{2,4})?$/;
const DETAIL = /^[^\t\r\n]{1,200}$/;
/** Enti e voti che l'app propone (Grader in GradedCore.kt); un voto diverso vale come copia non gradata. */
export const GRADERS = ["PSA", "BGS", "CGC", "SGC"];
const GRADE = /^(10|[1-9](\.5)?)$/;

/**
 * Le righe lette (campi c, g, l, v, d) diventano chiavi: una stringa per chiave, senza doppioni, in ordine. Le righe senza
 * carta o lingua e le carte libere Topps si saltano (contate in `skipped`). Le copie le scrivono i telefoni (anche app vecchie
 * o modificate): una chiave con un campo strano o una variante sconosciuta si salta e si conta in `invalid` (una sola copia
 * rovinata non deve togliere le chiavi di tutti); `unknownVariants` conta le varianti sconosciute, che vogliono dire di solito
 * una variante nuova dell'app da aggiungere a VARIANTS (e al programma del listino).
 */
export function keysOf(rows) {
  const keys = new Set();
  let skipped = 0, invalid = 0, unknownVariants = 0;
  for (const r of rows) {
    const card = r.c ?? "", lang = r.l ?? "";
    if (!card || !lang || card.startsWith("tt:-")) { skipped++; continue; }
    const game = r.g ?? "", variant = r.v || "NORMAL", detail = r.d ?? "";
    if (!VARIANTS.includes(variant)) { invalid++; unknownVariants++; continue; }
    if (!ID.test(card) || (game && !GAME.test(game)) || !LANG.test(lang) || (detail && !DETAIL.test(detail))) { invalid++; continue; }
    const graded = GRADERS.includes(r.e ?? "") && GRADE.test(r.o ?? "") && !(r.e === "PSA" && r.o === "9.5") ? [r.e, r.o] : [];
    keys.add([card, game, lang, variant, detail, ...graded].join("\t"));
  }
  return { keys: [...keys].sort(), skipped, invalid, unknownVariants };
}

/** Il testo del file per --chiavi. */
export function fileOf(keys) {
  return [HEADER, ...keys].join("\n") + "\n";
}

/** Le chiavi di tutte le copie non eliminate, a pagine (ordine della chiave primaria: pagine stabili). */
export async function readRows({ key, fetchFn = fetchRetry, page = PAGE, max = MAX_ROWS }) {
  const select = "c:data->>cardId,g:data->>game,l:data->>lang,v:data->>variantName,d:data->>variantDetail,e:data->>grader,o:data->>grade";
  const rows = [];
  for (let from = 0; ; from += page) {
    if (from >= max) throw new Error(`più di ${max} copie: lettura fermata`);
    const url = `${SUPA}/rest/v1/owned_cards?select=${select}&deleted=eq.false&data=not.is.null&order=user_id.asc,uid.asc`;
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
  if (!out) { console.error("uso: node prezzi/src/chiavi-copie.js <chiavi.tsv>"); process.exit(2); }
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) { console.log("! chiavi delle copie non lette: chiave del database mancante"); process.exit(1); }
  try {
    const rows = await readRows({ key });
    const { keys, skipped, invalid, unknownVariants } = keysOf(rows);
    await fs.writeFile(out, fileOf(keys));
    if (invalid) console.log(`! chiavi delle copie scartate perché non valide: ${invalid}` + (unknownVariants ? ` (${unknownVariants} con una variante sconosciuta: aggiornare VARIANTS e il programma del listino)` : ""));
    console.log(`chiavi delle copie: ${keys.length} da ${rows.length} copie (${skipped} senza carta o lingua o carte libere Topps)`);
  } catch (err) {
    // Solo il motivo, mai dati delle copie (il messaggio delle nostre eccezioni non ne contiene).
    console.log(`! chiavi delle copie non lette: ${String(err?.message ?? err).slice(0, 120)}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
