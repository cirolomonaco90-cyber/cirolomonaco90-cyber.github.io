// Lettore minimo del listino unico pubblicato (listino/v1 su R2: manifesto.json e un file di testo per gioco e lingua), per il
// job: i giochi sui prezzi (giochi.js) prendono da qui il valore di ogni carta e sigillato, lo stesso che l'app mostra
// (17 dicembre 2026, decisione dell'utente: "le sfide usano i valori del job così come sono", e il valore del job ora è il
// listino). Non è un secondo calcolo: legge i numeri scritti dal programma del listino (listino/, Kotlin), con le stesse
// regole del lettore dell'app (shared/.../data/Listino.kt) per quello che serve qui: la riga con cui si apre la scheda di
// una carta nuova e il suo valore Near Mint. Formato completo in listino/LEGGIMI.md.
//
// Riga di un prodotto (campi separati da TAB, gli ultimi vuoti mancano):
//   id corto, variante con i segni ("!" = la scheda si apre qui, "x" = il catalogo non la propone), dettaglio,
//   valore Near Mint in unità di 10^-dec euro (vuoto = senza prezzo), eccezioni delle condizioni, etichette.
// Chiave intera: prefisso + id corto (giochi CardTrader e sigillati, "yg:78164", "sl:690516"); per le carte Pokémon
// (sezioni=id) sezione + "-" + id corto ("base1-4"), "tp-" + id per le sezioni "tp~…", l'id corto da solo per la sezione "~".

import crypto from "node:crypto";
import { fetchRetry } from "./rete.js";

/** Il listino è letto come le app: oltre questi giorni dal giorno di chi legge non vale più (ListinoStore.MAX_AGE_DAYS). */
export const MAX_AGE_DAYS = 3;

/** Etichette di una riga con cui il valore non è abbastanza sicuro per una domanda: «1 offerta», «2 offerte», «1 fonte», indicativo. */
export const UNSURE_LABELS = /[12si]/;

/** %XX dei caratteri speciali negli id e nelle sezioni (ListinoText.unesc): byte UTF-8. */
export function unesc(s) {
  if (!s.includes("%")) return s;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function pokemonKey(section, short) {
  if (section.startsWith("tp~")) return `tp-${short}`;
  if (section === "~") return short;
  return `${section}-${short}`;
}

/**
 * Legge il testo di un file del listino. null se non è un listino intero (intestazione, versione, valuta, ultima riga "#fine"
 * con righe e byte che non tornano: file troncato o rovinato), come Listino.parse. Restituisce { game, day, rules, opening(key) }:
 * opening = la riga con cui si apre la scheda di una carta nuova (proposta, col segno "!", altrimenti la prima proposta) con
 * { variant, nm (euro, null = senza prezzo), labels }; null = carta che il listino non ha.
 */
export function parseListino(text) {
  if (typeof text !== "string" || !text.startsWith("#listino\t") || !text.endsWith("\n")) return null;
  const headerEnd = text.indexOf("\n");
  const bodyEnd = text.lastIndexOf("\n", text.length - 2) + 1;
  if (bodyEnd <= headerEnd || !text.startsWith("#fine\t", bodyEnd)) return null;
  const fieldsOf = (line) => Object.fromEntries(line.split("\t").slice(1).map((f) => [f.slice(0, f.indexOf("=")), f.slice(f.indexOf("=") + 1)]));
  const tail = fieldsOf(text.slice(bodyEnd, text.length - 1));
  // I byte (UTF-8) prima dell'ultima riga: un file troncato, anche a fine riga, o con un pezzo perso non torna.
  if (Number(tail.byte) !== Buffer.byteLength(text.slice(0, bodyEnd), "utf8")) return null;
  const head = fieldsOf(text.slice(0, headerEnd));
  if (head.v !== "1" || head.valuta !== "EUR") return null;
  const dec = Number(head.dec);
  if (!Number.isInteger(dec) || dec < 0 || dec > 8) return null;
  const scale = 10 ** dec;
  const prefix = head.prefisso ?? "";
  const byId = head.sezioni === "id";
  const rows = new Map();
  let section = null;
  let count = 0;
  for (const line of text.slice(headerEnd + 1, bodyEnd - 1).split("\n")) {
    if (line.startsWith("@")) {
      section = unesc(line.slice(1));
      continue;
    }
    count++;
    if (section === null) return null;
    const f = line.split("\t");
    const short = unesc(f[0]);
    const key = byId ? pokemonKey(section, short) : prefix + short;
    const mark = f[1] ?? "";
    // Una riga che non si legge (segno della variante o valore sconosciuti) si salta da sola, come fa l'app
    // (Listino.parseRowOrNull): quella carta resta senza riga, il resto del file vale. Il file intero si scarta solo per
    // intestazione e ultima riga che non tornano (troncato o rovinato).
    if (!/^[NRHF][!x]*$/.test(mark)) continue;
    const nm = f[3] ? Number(f[3]) : null;
    if (nm !== null && !Number.isFinite(nm)) continue;
    const row = { variant: mark[0], opens: mark.includes("!"), proposed: !mark.includes("x"), nm: nm === null ? null : nm / scale, labels: f[5] ?? "" };
    const list = rows.get(key);
    if (list) list.push(row);
    else rows.set(key, [row]);
  }
  if (count !== Number(tail.righe)) return null;
  return {
    game: head.gioco ?? "",
    day: head.giorno ?? "",
    rules: unesc(head.regole ?? ""),
    size: rows.size,
    opening(key) {
      const list = rows.get(key) ?? (key.includes("%") ? rows.get(unesc(key)) : undefined);
      if (!list) return null;
      const proposed = list.filter((r) => r.proposed);
      return proposed.find((r) => r.opens) ?? proposed[0] ?? null;
    },
  };
}

/**
 * Il valore Near Mint di apertura di [key] in centesimi, se è abbastanza sicuro per una domanda: almeno [min] centesimi e
 * nessuna delle etichette [UNSURE_LABELS]. null altrimenti (carta che il listino non ha, senza prezzo, poche offerte).
 */
export function openingCents(file, key, min = 0) {
  const row = file?.opening(key);
  if (!row || row.nm === null || UNSURE_LABELS.test(row.labels)) return null;
  const cents = Math.round(row.nm * 100);
  return cents >= min ? cents : null;
}

const epochDay = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);

/**
 * Apre il listino pubblicato in [base] (".../listino/v1") per chi legge il giorno [today] (aaaa-mm-gg): legge il manifesto
 * e dà { day, rules, file(nome), why(nome) } (file = promessa del file letto e controllato, md5 compreso; null se il manifesto
 * non lo elenca o se il file è scaduto; why = il perché di un null, per il registro). Errore (e il job non scrive nulla) se il
 * manifesto non si legge, non è della versione 1 in euro, è più vecchio di [MAX_AGE_DAYS] giorni o nel futuro; un file
 * elencato che non si scarica, ha un altro md5 o non si legge è un errore anche lui. Un file «tenuto» dal giro di prima ha il
 * suo giorno nel manifesto (campo "giorno" della voce): oltre [MAX_AGE_DAYS] giorni non vale, come nell'app
 * (ListinoStore.valid), e conta come mancante. [fetchText] per i test.
 */
export async function openListino(base, today, { fetchText = defaultFetch } = {}) {
  const manifest = JSON.parse(await fetchText(`${base}/manifesto.json?t=${Date.now()}`));
  if (manifest?.v !== 1 || manifest.valuta !== "EUR" || !manifest.file || !/^\d{4}-\d{2}-\d{2}$/.test(manifest.giorno ?? "")) {
    throw new Error("listino: manifesto non valido");
  }
  const age = epochDay(today) - epochDay(manifest.giorno);
  if (!(age <= MAX_AGE_DAYS)) throw new Error(`listino: manifesto del ${manifest.giorno}, più vecchio di ${MAX_AGE_DAYS} giorni`);
  if (age < -1) throw new Error(`listino: manifesto del ${manifest.giorno}, nel futuro`);
  // Il giorno di un file: il suo (file tenuti dal giro di prima) o quello del manifesto. Vale come nell'app: non più vecchio di
  // MAX_AGE_DAYS giorni e non oltre domani.
  const fileAge = (info) => {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(info.giorno ?? "") ? info.giorno : manifest.giorno;
    return { day: d, age: epochDay(today) - epochDay(d) };
  };
  const why = (name) => {
    const real = manifest.rimandi?.[name] ?? name;
    const info = manifest.file[real];
    if (!info) return "non nel manifesto";
    const { day: d, age: a } = fileAge(info);
    if (!(a <= MAX_AGE_DAYS) || a < -1) return `scaduto (del ${d})`;
    return null;
  };
  const cache = new Map();
  const file = (name) => {
    const real = manifest.rimandi?.[name] ?? name;
    const info = manifest.file[real];
    if (!info || why(name)) return Promise.resolve(null);
    if (!cache.has(real)) {
      cache.set(real, (async () => {
        const text = await fetchText(`${base}/${real}.txt?m=${info.md5}`);
        const md5 = crypto.createHash("md5").update(text, "utf8").digest("hex");
        if (info.md5 && md5 !== info.md5) throw new Error(`listino: ${real}.txt con un altro md5 (${md5}, manifesto ${info.md5})`);
        const parsed = parseListino(text);
        if (!parsed) throw new Error(`listino: ${real}.txt non si legge`);
        return parsed;
      })());
    }
    return cache.get(real);
  };
  return { day: manifest.giorno, rules: manifest.regole ?? "", age, file, why };
}

async function defaultFetch(url) {
  const r = await fetchRetry(url);
  if (!r.ok) throw new Error(`${url.replace(/\?.*$/, "")}: HTTP ${r.status}`);
  return r.text();
}
