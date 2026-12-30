// Lingue ed edizioni dei set Yu-Gi-Oh!, dal CATALOGO di Yugipedia e mai dalle offerte (regola dell'utente, 30 novembre 2026:
// "i prezzi sono una cosa ed il catalogo è un'altra ... prima devi definire se il prodotto esiste in quella variante e se
// esiste cerchi il prezzo! se non esiste non deve esserci nel catalogo").
//
// Fonte: API MediaWiki di Yugipedia (al massimo una richiesta al secondo, nome del programma generico).
//   - elenco delle pagine "Set Card Galleries:<set> (TCG-IT-1E)" e "Set Card Lists:<set> (TCG-EN)": regione ed edizione
//     (1E = 1ª edizione, UE = unlimited, LE = limited) di ogni set;
//   - testo della pagina del set: riquadro {{Set navigation}} (stesse informazioni), prefissi e date d'uscita per regione.
//
// Risultato in prezzi/dati/yugioh-set.json: id del set CardTrader -> {p: pagina, l: lingue del file, ed: {lingua: "1ul"}, d: giorno}.
// buildCtGame (onepiece.js) lo scrive nei set del catalogo come "l" (già letto dall'app al posto delle offerte) e "ed"
// (lingua -> edizioni: "1" = 1ª edizione, "u" = unlimited, "l" = limited). I set che non sono nella cache non hanno né l'uno
// né l'altro: mai indovinati dai prezzi.
import fs from "node:fs/promises";
import { fetchRetry } from "./rete.js";

export const API = "https://yugipedia.com/api.php";
export const UA = "CollectorOne/1.0 (https://collectorone.app; lingue ed edizioni dei set)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Regioni di Yugipedia -> lingua del file del catalogo (Yu-Gi-Oh!: en, it, fr, de, es, pt, jp). Le altre non si emettono. */
export const REGION_LANG = {
  EN: "en", NA: "en", EU: "en", AU: "en", AE: "en", OC: "en", UK: "en",
  FR: "fr", FC: "fr",
  DE: "de",
  IT: "it",
  SP: "es", ES: "es",
  PT: "pt",
  JP: "jp", JA: "jp",
};
/** Regioni dell'OCG asiatico: contano solo per i set OCG (giapponese) e non per quelli TCG. */
const ASIAN_JP = new Set(["JP", "JA"]);
/** Regioni che l'app non ha per Yu-Gi-Oh!: si registrano nel rapporto, non si emettono. */
export const UNUSED_REGIONS = new Set(["KR", "SC", "TC", "ZH"]);
export const LANG_ORDER = ["en", "it", "fr", "de", "es", "pt", "jp"];

// Duel Terminal ("DT", gallerie TCG-EN-DT) è un'edizione sola senza segno su CardTrader, come la Limited: vale "l".
const EDITION_KEY = { "1E": "1", UE: "u", LE: "l", DT: "l" };
const EDITION_ORDER = ["1", "u", "l"];

export function normName(s) {
  return String(s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’‘`´']/g, "") // "Warrior's" e "Warriors'" sono lo stesso nome
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanRegion(r) {
  return String(r).replace(/\(.*?\)/g, "").trim().toUpperCase();
}

// ---------------------------------------------------------------------------------------------------------------------
// Lettura dei dati di Yugipedia.

/**
 * Titoli "Set Card Galleries:<set> (TCG-EN-1E)" e "Set Card Lists:<set> (TCG-EN)" -> Map nome del set -> regioni.
 * Ogni regione: {type: "TCG"|"OCG", eds: Set("1E"|"UE"|"LE"|"DT"), listed: bool}. Titoli con un altro formato si saltano.
 */
export function parseTitles(titles) {
  const rx = /^Set Card (Galleries|Lists):(.*) \(([A-Z]{3,4})-([A-Z]{2})(?:-([A-Z0-9]+))?\)$/;
  const out = new Map();
  for (const t of titles) {
    const m = rx.exec(t);
    if (!m || (m[3] !== "TCG" && m[3] !== "OCG")) continue;
    const name = m[2];
    const regions = out.get(name) ?? new Map();
    out.set(name, regions);
    const key = `${m[3]}-${m[4]}`;
    const r = regions.get(key) ?? { type: m[3], region: m[4], eds: new Set(), listed: false };
    regions.set(key, r);
    if (m[1] === "Lists") r.listed = true;
    else if (m[5]) r.eds.add(m[5]);
    else r.listed = true;
  }
  return out;
}

/**
 * Pagina di un set: nomi, prefissi, regioni del riquadro {{Set navigation}} (con le edizioni delle gallerie) e anno
 * d'uscita per regione (dal riquadro {{Infobox set}}).
 */
export function parseSetPage(text) {
  const c = String(text ?? "");
  const info = { names: [], prefixes: [], regions: null, years: new Map(), releaseRegions: new Set(), prefixRegions: new Set() };
  // Commenti e note tolti prima di leggere i campi: dentro hanno indirizzi e {{cite|…}} con le barre.
  const infobox = (/\{\{Infobox set([\s\S]*?)\n\}\}/.exec(c)?.[1] ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/g, "")
    .replace(/<ref[\s\S]*?(<\/ref>|$)/g, "");
  for (const m of infobox.matchAll(/\|\s*en_name\s*=\s*([^\n]+)/g)) info.names.push(m[1].trim());
  for (const m of infobox.matchAll(/\|\s*(?:([a-z/]+)_)?prefix\s*=\s*([^\n|]*)/g)) {
    const codes = m[2].split(/[,/]/).map((p) => p.trim().toLowerCase()).filter(Boolean);
    info.prefixes.push(...codes);
    // "it_prefix = SDF-I": il set è uscito in quella regione (anche con un altro prefisso, come i primi set europei).
    if (m[1] && codes.length) for (const r of m[1].split("/")) info.prefixRegions.add(r.toUpperCase());
  }
  // "| it_release_date = February 2004" (anche "fr/de/it/sp_release_date"); un campo vuoto non dice nulla.
  for (const m of infobox.matchAll(/\|\s*([a-z/]+)_release_date\s*=\s*([^\n|]*)/g)) {
    const value = m[2].trim();
    if (!value) continue;
    const year = /(\d{4})/.exec(value)?.[1];
    for (const r of m[1].split("/")) {
      const R = r.toUpperCase();
      info.releaseRegions.add(R);
      if (year) info.years.set(R, Number(year));
    }
  }
  const nav = /\{\{Set navigation([\s\S]*?)\n\}\}/.exec(c);
  if (nav) {
    const regions = new Map();
    const get = (r) => regions.get(r) ?? regions.set(r, new Set()).get(r);
    for (const ln of nav[1].split("\n")) {
      const mm = /^\s*\|\s*(\w+)\s*=\s*(.*)$/.exec(ln);
      if (!mm) continue;
      const key = mm[1];
      const list = mm[2].split(",").map(cleanRegion).filter(Boolean);
      if (key === "lists") list.forEach(get);
      else if (/^(1e|ue|le|dt)_gall/.test(key)) {
        const ed = key.slice(0, 2).toUpperCase() === "1E" ? "1E" : key.slice(0, 2).toUpperCase();
        for (const r of list) get(r).add(ed);
      }
    }
    info.regions = regions;
  }
  return info;
}

// ---------------------------------------------------------------------------------------------------------------------
// Dalle regioni alle lingue e alle edizioni del file.

/** Un set CardTrader dell'OCG giapponese ("bach-jp", "Battle of Chaos OCG"). */
export function isOcgSet(set) {
  return /-jp$/i.test(set.code || "") || /\bOCG\b/.test(set.name || "");
}

/** Anno di una ristampa nel nome CardTrader: "Retro Pack (2024 Reprint)" -> 2024. */
export function reprintYear(name) {
  const m = /\((\d{4}) Reprint\)/i.exec(name || "");
  return m ? Number(m[1]) : null;
}

/**
 * Lingue ed edizioni di un set. [regions]: Map regione ("EN", o "TCG-EN" dai titoli) -> {eds: Set, type?}.
 * Un set TCG prende le regioni occidentali, un set OCG solo il giapponese; una pagina solo asiatica vale come giapponese.
 * [onlyYear]: ristampe, solo le regioni uscite in quell'anno (da [years]).
 */
export function languagesOf({ regions, ocg = false, onlyYear = null, years = new Map(), jpOk = false }) {
  const langEds = new Map(); // lingua -> Set di "1"/"u"/"l"
  const unused = new Set();
  const viaAsia = new Set();
  const entries = [...regions].map(([k, v]) => ({ region: cleanRegion(k.includes("-") ? k.split("-").pop() : k), type: v.type ?? null, eds: v.eds ?? v, page: v.page ?? false }));
  for (const e of entries) {
    if (onlyYear && years.get(e.region) !== onlyYear) continue;
    const lang = REGION_LANG[e.region];
    if (!lang) {
      if (UNUSED_REGIONS.has(e.region)) unused.add(e.region);
      continue;
    }
    const jp = ASIAN_JP.has(e.region);
    // OCG solo il giapponese. Un set TCG prende il giapponese solo se la sua pagina stessa lo elenca (riquadri, non i titoli
    // delle gallerie, che per i set storici sono del set giapponese omonimo) e il catalogo non ha un'espansione OCG a parte
    // per lo stesso set ([jpOk]): Anniversary Pack (YAP1-JP001), 25th Anniversary Ultimate Kaiba Set (KC01-JP002).
    if (ocg ? !jp : jp && !(jpOk && e.page)) continue;
    if (!ocg && e.type === "OCG" && !jp && e.region !== "AE") continue; // OCG coreano ecc. è già escluso sopra
    const set = langEds.get(lang) ?? langEds.set(lang, new Set()).get(lang);
    for (const ed of e.eds) if (EDITION_KEY[ed]) set.add(EDITION_KEY[ed]);
    if (e.region === "AE") viaAsia.add(lang);
  }
  const l = LANG_ORDER.filter((x) => langEds.has(x));
  const ed = {};
  for (const lang of l) {
    const s = langEds.get(lang);
    if (s.size) ed[lang] = EDITION_ORDER.filter((x) => s.has(x)).join("");
  }
  return { l, ed, unused: [...unused].sort(), onlyAsiaEnglish: l.includes("en") && !entries.some((e) => ["EN", "NA", "EU", "AU", "OC", "UK"].includes(e.region)) };
}

/**
 * Regioni da una pagina unite a quelle dei titoli del suo nome. Dalla pagina: riquadro {{Set navigation}} (con le edizioni)
 * e, dal riquadro {{Infobox set}}, le regioni con un prefisso o una data d'uscita (senza edizioni: una lingua uscita di cui
 * la pagina non dà le gallerie). Le regioni della pagina hanno `page: true` (servono per il giapponese dei set TCG).
 */
export function mergeRegions(pageInfo, titleRegions) {
  const out = new Map();
  if (titleRegions) for (const [k, v] of titleRegions) out.set(k, { type: v.type, eds: new Set(v.eds), page: false });
  const fromPage = (r) => {
    const asian = ["JP", "JA", "KR", "SC", "TC", "AE"].includes(r);
    const key = `${asian ? "OCG" : "TCG"}-${r}`;
    const cur = out.get(key) ?? out.set(key, { type: asian ? "OCG" : "TCG", eds: new Set(), page: true }).get(key);
    cur.page = true;
    return cur;
  };
  if (pageInfo?.regions) {
    for (const [r, eds] of pageInfo.regions) {
      const cur = fromPage(r);
      for (const e of eds) cur.eds.add(e);
    }
  }
  for (const r of pageInfo?.releaseRegions ?? []) fromPage(r);
  for (const r of pageInfo?.prefixRegions ?? []) fromPage(r);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Abbinamento dei set CardTrader alle pagine di Yugipedia.

/** Nomi di Yugipedia scritti in un altro modo da CardTrader: codice del set -> titolo della pagina. Controllati a mano. */
export const ALIASES = {
  // Set con un nome diverso su Yugipedia (controllati a mano sull'elenco dei titoli del 30 novembre 2026).
  lcgx: "Legendary Collection 2: The Duel Academy Years Mega Pack",
  lcyw: "Legendary Collection 3: Yugi's World Mega Pack",
  lcjw: "Legendary Collection 4: Joey's World Mega Pack",
  mp25: "2025 Mega-Pack Tin",
  gld1: "Gold Series",
  gld5: "Gold Series: Haunted Mine",
  fl1: "Forbidden Legacy",
  pp01: "Premium Pack",
  dp10: "Duelist Pack: Yusei 3",
  ysds: "Starter Deck: Syrus Truesdale",
  ss03: "Speed Duel Starter Decks: Ultimate Predators",
  evsd: "Event Pack Speed Duel",
  tu01: "Turbo Pack: Booster One",
  jump: "Shonen Jump Magazine Promotional Cards",
  bnz: "Banzai! promotional cards",
  wc4: "World Championship 2004 Promotional Cards",
  dtp1: "Duel Terminal - Preview",
  wc09: "Yu-Gi-Oh! 5D's World Championship 2009: Stardust Accelerator promotional cards",
  wc10: "Yu-Gi-Oh! 5D's World Championship 2010: Reverse of Arcadia promotional cards",
  wc11: "Yu-Gi-Oh! 5D's World Championship 2011: Over the Nexus promotional cards",
  "5ds2": "Starter Deck: Yu-Gi-Oh! 5D's 2009",
  mf01: "Mattel Action Figure promotional cards: Series 1",
  mf02: "Mattel Action Figure promotional cards: Series 2",
  mf03: "Mattel Action Figure promotional cards: Series 3",
};

/** Varianti del nome CardTrader da provare, dalla più fedele (la prima che esiste vince). */
export function nameVariants(name) {
  const out = [];
  const add = (s) => { const n = normName(s); if (n && !out.includes(n)) out.push(n); };
  const n0 = String(name ?? "").trim();
  add(n0);
  const noOcg = n0.replace(/\s+OCG$/i, "");
  add(noOcg);
  const noReprint = noOcg.replace(/\s*\((?:\d{4}) Reprint\)/i, "");
  add(noReprint);
  let m = /^(Structure|Starter|Speed Duel Starter) Deck:\s*(.*)$/i.exec(noReprint);
  if (m) { add(`${m[2]} ${m[1]} Deck`); add(`${m[1]} Deck ${m[2]}`); add(`${m[1]} Deck: ${m[2]}`); }
  m = /^(.*)\s+(Structure|Starter) Deck$/i.exec(noReprint);
  if (m) add(`${m[2]} Deck: ${m[1]}`);
  add(noReprint.replace(/\bVol\.\s*(\d+)/i, "Volume $1"));
  add(noReprint.replace(/^Dark Revelation (\d+)$/i, "Dark Revelation Volume $1"));
  m = /^Collector'?s Tins (\d{4})$/i.exec(noReprint);
  if (m) { add(`Collectible Tins ${m[1]}`); add(`${m[1]} Collectible Tins`); }
  add(noReprint.replace(/Mega-Tins Mega-Pack/i, "Mega-Tin Mega Pack"));
  m = /^Structure Deck:\s*The\s+(.*)$/i.exec(noReprint);
  if (m) { add(`${m[1]} Structure Deck`); add(`Structure Deck: ${m[1]}`); }
  // Promo dei videogiochi e dei film: Yugipedia le chiama "Yu-Gi-Oh! <titolo> promotional cards".
  const bare = noReprint.replace(/^Yu-Gi-Oh!\s*/i, "").replace(/\s*(Promotional Cards|Promos!?)$/i, "");
  for (const suffix of [" promotional cards", " promotional card", " participation cards"]) {
    add(`${bare}${suffix}`);
    add(`Yu-Gi-Oh! ${bare}${suffix}`);
  }
  add(noReprint.replace(/ Promos$/i, " promotional cards"));
  add(`Yu-Gi-Oh! ${bare}`);
  add(noReprint.replace(/^Duelist League (\d+)$/i, (x, d) => `Duelist League ${Number(d)}`));
  add(noReprint.replace(/\s*\(.*?\)\s*/g, " "));
  add(noReprint.replace(/^Booster Pack\b[:\s]*/i, ""));
  return out;
}

/**
 * Indice per l'abbinamento: nomi normalizzati (pagine, titoli delle gallerie, rimandi) -> nome vero della pagina, e prefissi
 * dei set -> pagine.
 */
export function buildIndex({ pages = {}, titles = new Map(), redirects = {} }) {
  const byName = new Map();
  const put = (n, title) => { const k = normName(n); if (k && !byName.has(k)) byName.set(k, title); };
  // "Ghosts From the Past (set)": la pagina del set vince su quella omonima della carta (che non ha il riquadro delle edizioni).
  for (const t of Object.keys(pages)) if (SET_PAGE.test(t)) put(t.replace(SET_PAGE, ""), t);
  for (const t of Object.keys(pages)) put(t, t);
  for (const t of titles.keys()) put(t, t);
  for (const [from, to] of Object.entries(redirects)) if (pages[to] || titles.has(to)) put(from, to);
  const byPrefix = new Map();
  const infos = new Map();
  for (const [t, txt] of Object.entries(pages)) {
    const info = parseSetPage(txt);
    infos.set(t, info);
    for (const p of new Set(info.prefixes)) byPrefix.set(p, [...(byPrefix.get(p) ?? []), t]);
    for (const n of info.names) put(n, t);
  }
  return { byName, byPrefix, infos, titles, pages };
}

/** Suffisso delle pagine dei set con lo stesso nome di una carta su Yugipedia. */
const SET_PAGE = / \(set\)$/;

/** Regioni dai titoli delle gallerie di una pagina: quelle di "X (set)" sono nei titoli col nome "X". */
function titlesOf(index, page) {
  return index.titles.get(page) ?? index.titles.get(String(page).replace(SET_PAGE, ""));
}

/** La pagina ha almeno una regione occidentale (TCG); senza nessuna regione nota non si può dire: vale come sì. */
function hasTcgRegion(page, index) {
  const regions = mergeRegions(index.infos.get(page) ?? null, titlesOf(index, page));
  if (regions.size === 0) return true;
  return [...regions.keys()].some((k) => !/^OCG-/.test(k) && !["JP", "JA", "KR", "SC", "TC"].includes(k.split("-").pop()));
}

const GENERIC = new Set(["the", "of", "and", "yu", "gi", "oh", "pack", "set"]);
const words = (s) => new Set(normName(s).split(" ").filter((w) => w && !GENERIC.has(w)));

/** Il nome CardTrader ha quasi tutte le sue parole nel titolo della pagina (per l'abbinamento dal codice). */
export function similarEnough(setName, page) {
  const a = words(String(setName).replace(/\s*\((?:\d{4} Reprint)\)/i, ""));
  const b = words(page);
  if (a.size === 0) return false;
  let hit = 0;
  for (const w of a) if (b.has(w)) hit++;
  return hit / a.size >= 0.6;
}

/**
 * Pagina di Yugipedia per un set CardTrader: {page, via} oppure null. [claimed]: pagine già prese da un altro set con il nome
 * (un codice non le ruba). Passi: alias scritto a mano, nome e sue varianti, poi il prefisso della pagina (codice del set) solo
 * se il nome somiglia.
 */
export function matchSet(set, index, aliases = ALIASES, claimed = null) {
  const alias = aliases[set.code];
  if (alias) return { page: alias, via: "alias" };
  const variants = nameVariants(set.name);
  const ocg = isOcgSet(set);
  for (const v of variants) {
    const page = index.byName.get(v);
    // Yugipedia ha due pagine con nomi quasi uguali per il TCG e l'OCG ("Structure Deck: Synchron Extreme" è quella OCG,
    // "Synchron Extreme Structure Deck" quella TCG): un set TCG non prende la pagina che ha solo regioni asiatiche.
    if (page && (ocg || hasTcgRegion(page, index))) return { page, via: v === variants[0] ? "nome" : "nome-simile" };
  }
  const code = String(set.code || "").toLowerCase().replace(/-jp$/, "").replace(/-\d{4}$/, "");
  const pages = index.byPrefix.get(code);
  if (pages && pages.length === 1 && !claimed?.has(pages[0]) && (ocg || hasTcgRegion(pages[0], index)) && similarEnough(set.name, pages[0])) return { page: pages[0], via: "codice" };
  return null;
}

/** Abbina tutti i set: prima alias e nomi, poi i codici sulle pagine rimaste libere. Restituisce Map id -> {page, via}. */
export function matchAll(sets, index, aliases = ALIASES) {
  const out = new Map();
  const claimed = new Set();
  const late = [];
  for (const s of sets) {
    const m = matchSet(s, index, aliases, new Set(["\0"]));
    if (m) { out.set(s.id, m); claimed.add(m.page); } else late.push(s);
  }
  for (const s of late) {
    const m = matchSet(s, index, aliases, claimed);
    if (m) out.set(s.id, m);
  }
  // Due set per la stessa pagina senza che uno sia la ristampa o la versione OCG dell'altro: vince chi ha il nome uguale.
  const byPage = new Map();
  for (const s of sets) {
    const m = out.get(s.id);
    if (m) byPage.set(m.page, [...(byPage.get(m.page) ?? []), s]);
  }
  for (const group of byPage.values()) {
    if (group.length < 2) continue;
    const exact = group.filter((s) => ["nome", "alias"].includes(out.get(s.id).via));
    for (const s of group) {
      const sibling = reprintYear(s.name) || isOcgSet(s);
      if (!sibling && !exact.includes(s) && exact.length) out.delete(s.id);
    }
  }
  return out;
}

/** Lingue ed edizioni di un set già abbinato a [page]: {l, ed} oppure null se Yugipedia non dice nulla di sicuro. */
export function infoForSet(set, page, index, { jpOk = false } = {}) {
  const info = index.infos.get(page) ?? null;
  const regions = mergeRegions(info, titlesOf(index, page));
  if (regions.size === 0) return null;
  const year = reprintYear(set.name);
  if (year && !(info && info.years.size)) return null; // ristampa senza date per regione: niente di sicuro
  const r = languagesOf({ regions, ocg: isOcgSet(set), onlyYear: year, years: info?.years, jpOk: jpOk && !year });
  if (r.l.length === 0) return null;
  return r;
}

/**
 * Il catalogo ha un'espansione OCG a parte per questo set TCG ("lob-jp", "Battle of Chaos OCG"; [sets] = tutti i set del
 * catalogo, [matches] = abbinamenti alle pagine, se ci sono): allora il giapponese sta lì e il set TCG non lo prende.
 */
export function hasOcgTwin(set, sets, matches = null) {
  if (isOcgSet(set)) return true;
  const code = String(set.code || "").toLowerCase();
  const names = new Set(nameVariants(set.name).slice(0, 3));
  const page = matches?.get(set.id)?.page;
  return (sets ?? []).some((o) => o !== set && isOcgSet(o) && (
    String(o.code || "").toLowerCase().replace(/-jp$/, "") === code ||
    names.has(normName(String(o.name || "").replace(/\s+OCG$/i, ""))) ||
    (page && matches?.get(o.id)?.page === page)));
}

// ---------------------------------------------------------------------------------------------------------------------
// Cache nel repository e scrittura nel catalogo.

export const CACHE_PATH = new URL("../dati/yugioh-set.json", import.meta.url);

export const MANUAL_PATH = new URL("../dati/yugioh-set-a-mano.json", import.meta.url);

/**
 * La cache dei set. Con [manual] (di partenza) le voci controllate a mano (prezzi/dati/yugioh-set-a-mano.json: set che la
 * ricerca su Yugipedia non abbina da sola, con le pagine usate come prova) riempiono i set che la cache non ha con le lingue.
 * Non va mai riscritta così com'è (la scrittura della cache usa manual: false).
 */
export async function readCache(path = CACHE_PATH, { manual = true, manualPath = MANUAL_PATH } = {}) {
  let cache;
  try {
    const j = JSON.parse(await fs.readFile(path, "utf8"));
    cache = j && typeof j === "object" && j.s ? j : { v: 1, s: {} };
  } catch {
    cache = { v: 1, s: {} };
  }
  if (!manual) return cache;
  try {
    const m = JSON.parse(await fs.readFile(manualPath, "utf8"));
    const s = { ...cache.s };
    for (const [id, e] of Object.entries(m?.s ?? {})) {
      if (s[id]?.l?.length || !e?.l?.length) continue;
      s[id] = { ...s[id], l: e.l, ...(e.ed ? { ed: e.ed } : {}), m: true };
    }
    // Lingue che la pagina del set non elenca ma che le pagine delle carte di Yugipedia danno (sezione "x": "PSV-SP053",
    // "YUCB-IT001"): si aggiungono a quelle del set, con le edizioni delle gallerie delle carte se dette. Mai tolte.
    for (const [id, e] of Object.entries(m?.x ?? {})) {
      const cur = s[id];
      if (!cur?.l?.length || !e?.l?.length) continue;
      const l = LANG_ORDER.filter((x) => cur.l.includes(x) || e.l.includes(x));
      const ed = { ...(cur.ed ?? {}) };
      for (const [lang, v] of Object.entries(e.ed ?? {})) if (!cur.l.includes(lang)) ed[lang] = v;
      s[id] = { ...cur, l, ...(Object.keys(ed).length ? { ed } : {}), x: true };
    }
    return { ...cache, s };
  } catch {
    return cache;
  }
}

export async function writeCache(cache, path = CACHE_PATH) {
  // Le edizioni per carta ("c") una carta per riga: con l'indentazione di tutto il resto il file triplicava.
  const compact = new Map();
  const s = {};
  for (const [id, e] of Object.entries(cache?.s ?? {})) {
    if (!e?.c) { s[id] = e; continue; }
    const token = `\u0000c${id}\u0000`;
    compact.set(JSON.stringify(token), "{\n" + Object.entries(e.c).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n   }");
    s[id] = { ...e, c: token };
  }
  let text = JSON.stringify({ ...cache, s }, null, 1);
  for (const [token, value] of compact) text = text.replace(token, () => value);
  await fs.writeFile(path, text + "\n");
}

/** Voce della cache per un set: {p, l, ed, d} (p null = nessuna pagina trovata). */
export function entryFor(set, index, day, match = undefined, { jpOk = false } = {}) {
  const m = match === undefined ? matchSet(set, index) : match;
  if (!m) return { p: null, d: day };
  const r = infoForSet(set, m.page, index, { jpOk });
  if (!r) return { p: m.page, d: day };
  const e = { p: m.page, l: r.l, d: day };
  if (Object.keys(r.ed).length) e.ed = r.ed;
  return e;
}

/**
 * Che cosa esiste di una lingua in un set, dal catalogo (mai dalle offerte) [set = {l?, ed?}]:
 *  - "unknown": il set non ha fonte (nessun "l"): si fa come prima, edizioni divise dai segni dei venditori;
 *  - "none": la lingua non è tra quelle stampate: nessun prezzo;
 *  - "first": esiste solo la 1ª edizione: tutte le offerte della lingua fanno il suo prezzo (i venditori spesso non spuntano
 *    «1ª edizione»);
 *  - "unlimited": esiste una sola edizione che non è la 1ª (unlimited o limited, che su CardTrader non ha segno): idem;
 *  - "split": esistono 1ª edizione e unlimited, o la fonte non dice le edizioni di quella lingua: come prima.
 * «l» (limited) insieme a «1» o «u» non conta per la divisione.
 */
export function editionMode(set, lang, card = null) {
  if (!set?.l?.length) return "unknown";
  if (!set.l.includes(lang)) return "none";
  // Edizioni della singola carta (campo "ed" della carta, dalle gallerie del set per edizione: cardEditionsFromGalleries), che per quella
  // lingua valgono al posto di quelle del set (1° dicembre 2026, "Sì, segui i consigli": ZTIN-ITV03 Gagagabolt è solo
  // Limited, le carte del Mega Pack dello stesso set solo 1ª edizione).
  const ed = card?.ed?.[lang] || set.ed?.[lang];
  if (!ed) return "split";
  const first = ed.includes("1");
  const unl = ed.includes("u");
  if (first && unl) return "split";
  if (first) return "first";
  return "unlimited"; // solo "u" o solo "l"
}

/**
 * La stima di riferimento di una carta [c] in [lang] (quella che storico e rapporti di lingua leggono): nei set dove la
 * lingua ha solo la 1ª edizione ([editionMode] "first") il campo "xx1", che è l'unico prezzo della carta lì; altrimenti "xx".
 * Per i set senza "ed" (e per gli altri giochi) sempre "xx", come prima.
 * Dal 16 dicembre 2026 (rilievo B1 del punto 9) dove esistono tutte e due le edizioni ([bothEditions]) e la unlimited non ha
 * offerte il campo "xx" è vuoto: qui resta vuoto, così lo storico non segna la 1ª edizione sotto la unlimited e i rapporti di
 * lingua non mescolano le due edizioni (sono carte diverse). Per l'ordine delle ricerche eBay c'è [ebayValueEstimate].
 */
export function editionEstimate(c, lang, set) {
  // Anche con le edizioni della carta (campo "ed" della carta): stessa forma di prima per storico e rapporti.
  return editionMode(set, lang, c) === "first" ? (c?.[`${lang}1`] ?? c?.[lang]) : c?.[lang];
}

/**
 * La stima con cui la rotazione eBay (ebay-prezzi.js, buildUniverse) decide ogni quanto cercare una carta in [lang]:
 * [editionEstimate] e, dove esistono tutte e due le edizioni ([bothEditions]) e la unlimited non ha stima, quella della 1ª
 * edizione. La ricerca eBay è una sola per carta e serve tutte e due le edizioni (secchi "n" e "1"): una carta con la sola 1ª
 * edizione in vendita su CardTrader va cercata col ritmo del suo valore, e ora la sua unlimited si prezza proprio da eBay.
 * Uguale a prima del 16 dicembre 2026, quando quella stima stava anche nel campo "xx".
 */
export function ebayValueEstimate(c, lang, set) {
  const v = editionEstimate(c, lang, set);
  if (v == null && bothEditions(set, lang, c)) return c?.[`${lang}1`];
  return v;
}

/**
 * True se per la carta [card] nella lingua [lang] il catalogo dice che esistono sia la 1ª edizione sia la unlimited (campo "ed"
 * della carta, altrimenti del set, con "1" e "u"). Lì sono due carte diverse, senza legame tra i prezzi: una unlimited senza
 * offerte unlimited non prende la stima della 1ª edizione (scelto dall'utente il 16 dicembre 2026, "Sì, come consigli").
 * Edizioni sconosciute ("split" senza "ed") e set di un'edizione sola: false.
 */
export function bothEditions(set, lang, card = null) {
  if (editionMode(set, lang, card) !== "split") return false;
  return !!(card?.ed?.[lang] || set?.ed?.[lang]);
}

/**
 * Coppie set-lingua stampate (in "l") senza le edizioni della fonte (nessun "ed" per quella lingua): lì le edizioni restano
 * divise dalle spunte dei venditori. Per il registro: vanno guardate (galleria che manca su Yugipedia, pagina sbagliata).
 */
export function setsWithoutEditions(sets) {
  const out = [];
  for (const s of sets ?? []) for (const l of s.l ?? []) if (!s.ed?.[l]) out.push(`${s.code || s.id}:${l}`);
  return out;
}

/**
 * Scrive nei set del catalogo [data.sets] i campi "l" ed "ed" dei set che la cache conosce con le lingue. Gli altri set
 * restano com'erano: mai indovinati dai prezzi. Restituisce quanti set sono stati scritti.
 */
export function applyYugiohSets(data, cache, stats = null) {
  let n = 0;
  const bySet = new Map();
  for (const c of data.cards ?? []) {
    // Il campo "ed" della carta lo scrive solo questa funzione: quello di un giro prima non resta.
    if (c.ed) delete c.ed;
    if (!bySet.has(c.s)) bySet.set(c.s, []);
    bySet.get(c.s).push(c);
  }
  for (const s of data.sets ?? []) {
    const e = cache?.s?.[s.id];
    if (!e?.l?.length) continue;
    s.l = e.l;
    if (e.ed) s.ed = e.ed;
    n++;
    // Le ristampe ("Retro Pack (2024 Reprint)") hanno la pagina dell'originale: le gallerie sono delle carte di allora.
    if (e.c && e.cl?.length && !reprintYear(s.name)) applyCardEditions(s, e, bySet.get(s.id) ?? [], stats);
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Edizioni per carta (1° dicembre 2026, deciso dall'utente: "Sì, segui i consigli"). In alcuni set la Limited Edition è di
// alcune carte e non del set: nella Zexal Collection Tin le tre ZTIN-xxV01-V03 della latta sono solo Limited, le 21 del Mega
// Pack solo 1ª edizione; il set dice "1l" e la copia Limited non si poteva né tenere né prezzare. Fonte: le gallerie del set
// per lingua ed edizione ("Set Card Galleries:Zexal Collection Tin (TCG-IT-LE)") elencano codice stampato e nome di ogni
// carta di quell'edizione. Si leggono solo per i set con la «l» insieme a un'altra edizione in una lingua (mixedLangs), più
// le gallerie inglesi, che fanno da riferimento.
//
// Nella cache (prezzi/dati/yugioh-set.json), per il set: "c" = {chiave della carta ("ztin-v03"): [nome, {lingua: "l"}]},
// "cl" = lingue dette, "cg" = quelle con le sole carte Limited dalle gallerie delle carte (addFromCardGalleries). Nel
// catalogo la carta abbinata (stesso numero e stesso nome) prende "ed": {lingua: lettere} solo dove le sue lettere sono
// diverse da quelle del set; le altre seguono il set.

/** Regioni di Yugipedia di ogni lingua del file (per i titoli delle gallerie). */
const LANG_REGIONS = Object.entries(REGION_LANG).reduce((o, [r, l]) => ((o[l] ||= []).push(r), o), {});
/** Lettera dell'edizione -> sigle delle gallerie (Duel Terminal vale come la Limited, vedi EDITION_KEY). */
const GALLERY_EDITIONS = { 1: ["1E"], u: ["UE"], l: ["LE", "DT"] };

/** Lingue del set [entry] della cache in cui la «l» sta insieme a un'altra edizione: lì l'edizione va letta carta per carta. */
export function mixedLangs(entry) {
  return LANG_ORDER.filter((l) => {
    const ed = entry?.ed?.[l];
    return entry?.l?.includes(l) && ed && ed.includes("l") && ed.length > 1;
  });
}

/** Titolo della pagina del set senza " (set)": le gallerie usano il nome ("Ghosts From the Past (TCG-EN-1E)"). */
function galleryBase(page) {
  return String(page ?? "").replace(SET_PAGE, "");
}

/**
 * Gallerie da leggere per un set della cache: [{title, lang, ed}] per ogni lingua mista, regione della lingua ed edizione del
 * set (le gallerie che non esistono tornano "missing" e non costano una richiesta in più: 50 titoli per richiesta).
 */
export function galleryTitles(entry) {
  const out = [];
  if (!entry?.p) return out;
  const base = galleryBase(entry.p);
  const langs = mixedLangs(entry);
  // L'inglese sempre, anche senza la «l» mista: fa da riferimento per le altre lingue (cardEditionsFromGalleries).
  if (!langs.length) return out;
  if (!langs.includes("en") && entry.l?.includes("en") && entry.ed?.en) langs.unshift("en");
  for (const lang of langs) {
    for (const ed of entry.ed[lang]) {
      for (const region of LANG_REGIONS[lang] ?? []) {
        for (const code of GALLERY_EDITIONS[ed] ?? []) out.push({ title: `Set Card Galleries:${base} (TCG-${region}-${code})`, lang, ed });
      }
    }
  }
  return out;
}

/** Righe di una galleria ("ZTIN-ITV03; Gagagabolt; UtR"): [{code, name, rarity}]. Le righe senza codice si saltano. */
export function parseGallery(text) {
  const out = [];
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    const m = /^([A-Z0-9]+-[A-Z0-9]+)\s*;\s*([^;]+?)\s*(?:;\s*([^;]*?))?\s*(?:;.*)?$/.exec(line);
    if (!m) continue;
    // "(card)", "(original)", "(alternate password)": disambiguazioni di Yugipedia, non fanno parte del nome stampato.
    out.push({ code: m[1], name: m[2].replace(/\s*\([^)]*\)$/, "").trim(), rarity: (m[3] ?? "").trim() });
  }
  return out;
}

/**
 * Parti di un numero Yu-Gi-Oh! ("ZTIN-ITV03", "ZTIN-003ul", "LDK2-Y07", "DLCS-EN001"): set, lettere prima delle cifre (V, SE,
 * G, Y…), numero. La regione (EN, IT, una lettera nelle prime stampe europee) e le lettere della stampa CardTrader dopo il
 * numero ("ul", "sec") non contano, come in yugiohKey (onepiece.js). [setCode]: per i numeri senza codice ("001c-u").
 */
export function numberParts(number, setCode = "") {
  const raw = String(number ?? "").trim().toUpperCase().replace(/\s+/g, "");
  const m = /^(?:([A-Z0-9]+)-)?(?:EN|FR|DE|IT|SP|PT|JP|KR|AE|TC|SC|EU|[EFGISP](?=\d))?([A-Z]{0,3})(\d+)[A-Z]*(?:-[A-Z])?$/.exec(raw);
  if (!m) return null;
  const set = (m[1] || String(setCode || "").split("-")[0]).toLowerCase();
  if (!set) return null;
  return { set, letters: m[2].toLowerCase(), n: Number(m[3]), key: `${set}-${m[2].toLowerCase()}${m[3]}` };
}

/** Lo stesso nome, o quasi (due lettere, come closeName dell'app; solo con lo stesso numero). */
function sameCardName(a, b) {
  // "B. Skull Dragon" (nome stampato, quello di CardTrader) = "Black Skull Dragon" (nome di Yugipedia).
  const plain = (n) => normName(n).replace(/\bb\b/g, "black").replace(/ /g, "");
  const x = plain(a);
  const y = plain(b);
  if (x === y) return true;
  if (!x || !y || Math.abs(x.length - y.length) > 2) return false;
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length] <= 2;
}

/**
 * Dalle gallerie lette ([pages]: titolo -> testo; [missing]: titoli che non esistono) le edizioni di ogni carta del set
 * [entry] della cache: {c, cl} oppure null ("cl" = lingue dette).
 * Serve l'inglese con una galleria per ogni sua edizione; una galleria non letta o diversa da quella inglese lascia la
 * lingua senza edizioni per carta (le sue carte seguono il set): meglio non detto che sbagliato.
 */
export function cardEditionsFromGalleries(entry, pages, missing = new Set()) {
  const titles = galleryTitles(entry);
  if (!titles.length) return null;
  const isGallery = (t) => t.title in pages && /\{\{\s*Set gallery/i.test(pages[t.title]);
  // Per lingua: edizione -> chiavi delle carte delle sue gallerie (tutte le regioni della lingua). Lingue con una galleria non
  // letta (limite di richieste, errore) fuori.
  const read = {};
  const rows = {};
  for (const lang of new Set(titles.map((t) => t.lang))) {
    const mine = titles.filter((t) => t.lang === lang);
    if (mine.some((t) => !(t.title in pages) && !missing.has(t.title))) continue;
    const byEd = {};
    for (const t of mine) {
      if (!isGallery(t)) continue;
      const keys = (byEd[t.ed] ??= new Set());
      for (const row of parseGallery(pages[t.title])) {
        const p = numberParts(row.code);
        if (!p) continue;
        keys.add(p.key);
        rows[p.key] ??= row.name;
      }
    }
    read[lang] = byEd;
  }
  // L'inglese fa da riferimento: ogni sua edizione con una galleria con le carte (col codice).
  const en = read.en;
  if (!en || !entry.ed?.en || ![...entry.ed.en].every((ed) => en[ed]?.size)) return null;
  const c = {};
  const cl = [];
  const put = (key, lang, letters) => {
    if (!letters) return;
    const cur = c[key] ?? (c[key] = [rows[key], {}]);
    cur[1][lang] = letters;
  };
  const lettersOf = (byEd, key, allowed) => EDITION_ORDER.filter((x) => allowed.includes(x) && byEd[x]?.has(key)).join("");
  for (const key of Object.keys(rows)) put(key, "en", lettersOf(en, key, entry.ed.en));
  cl.push("en");
  // Le altre lingue: le gallerie delle lingue diverse dall'inglese sono spesso incomplete (Yugi's Legendary Decks: la
  // galleria Unlimited italiana ha le sole tre promo, ma le carte dei mazzi in italiano Unlimited esistono, «YGLD-ITA01; C;
  // UE» nella galleria della carta). Una lingua vale solo se ha la galleria di ogni sua edizione e ognuna ha esattamente le
  // carte di quella inglese della stessa edizione; allora le carte hanno le edizioni dell'inglese tra quelle del set nella
  // lingua. Mai dedurre l'edizione che manca dall'inglese: Hidden Arsenal: Chapter 1 ha la galleria italiana 1ª edizione
  // uguale a quella inglese e nessuna galleria Limited, ma Power Tool Dragon HAC1-IT177 è 1ª edizione (galleria della carta)
  // mentre in inglese è solo Limited. Le lingue senza le gallerie del set: limitedOnlyCards / addFromCardGalleries.
  for (const lang of mixedLangs(entry)) {
    if (lang === "en") continue;
    const byEd = read[lang];
    if (!byEd || ![...entry.ed[lang]].every((ed) => byEd[ed])) continue;
    const same = Object.keys(byEd).every((ed) => en[ed]?.size && en[ed].size === byEd[ed].size && [...en[ed]].every((k) => byEd[ed].has(k)));
    if (!same || ![...entry.ed[lang]].every((ed) => en[ed]?.size)) continue;
    for (const key of Object.keys(rows)) put(key, lang, lettersOf(en, key, entry.ed[lang]));
    cl.push(lang);
  }
  return { c, cl: LANG_ORDER.filter((x) => cl.includes(x)) };
}

/**
 * Lingue miste del set [entry] (già con "c"/"cl") rimaste senza edizioni per carta perché Yugipedia non ha tutte le gallerie
 * del set in quella lingua, o non uguali a quelle inglesi (Battles of Legend: Chapter 1 ha le sole gallerie inglesi; Legendary
 * Duelists: Season 1 in italiano la sola 1ª edizione): le carte che in inglese sono solo Limited
 * ({key, name}) si cercano nella galleria della singola carta ("Card Gallery:Number 11: Big Eye", righe "BLC1-IT001;
 * Battles of Legend: Chapter 1; ScR; LE"). Le altre carte di quelle lingue seguono il set (1ª edizione nei set «1l»).
 */
export function limitedOnlyCards(entry) {
  const langs = mixedLangs(entry).filter((l) => l !== "en" && !entry.cl?.includes(l) && entry.ed[l].includes("l"));
  if (!langs.length || !entry.cl?.includes("en")) return { langs: [], cards: [] };
  const cards = Object.entries(entry.c ?? {}).filter(([, v]) => v[1].en === "l").map(([key, v]) => ({ key, name: v[0] }));
  return { langs, cards };
}

/** Righe della galleria di una carta: [{code, set, ed}] ("YGLD-ITA01; Yugi's Legendary Decks; C; UE"). */
export function parseCardGallery(text) {
  const out = [];
  for (const raw of String(text ?? "").split("\n")) {
    const f = raw.replace(/\/\/.*$/, "").split(";").map((x) => x.trim());
    if (f.length < 4 || !/^[A-Z0-9]+-[A-Z0-9]+$/.test(f[0])) continue;
    const ed = f.slice(3).find((x) => EDITION_KEY[x]);
    if (ed) out.push({ code: f[0], set: f[1], ed });
  }
  return out;
}

/**
 * Scrive in [entry] (vedi limitedOnlyCards) le edizioni delle carte solo Limited in inglese nelle lingue senza gallerie del
 * set, dalle gallerie delle carte [pages] ("Card Gallery:<nome>"): stesso set (nome della pagina), stessa chiave della carta,
 * regione della lingua. Le lingue con almeno una carta trovata vanno in "cl" e in "cg". Restituisce quante carte-lingua.
 */
export function addFromCardGalleries(entry, pages) {
  const { langs, cards } = limitedOnlyCards(entry);
  if (!langs.length) return 0;
  const setName = normName(galleryBase(entry.p));
  const got = new Set();
  let n = 0;
  for (const { key, name } of cards) {
    const text = pages[`Card Gallery:${name}`];
    if (!text) continue;
    const byLang = {};
    for (const row of parseCardGallery(text)) {
      if (normName(row.set) !== setName || numberParts(row.code)?.key !== key) continue;
      const lang = REGION_LANG[/^[A-Z0-9]+-([A-Z]{2})/.exec(row.code)?.[1]];
      if (!langs.includes(lang)) continue;
      (byLang[lang] ??= new Set()).add(EDITION_KEY[row.ed]);
    }
    for (const [lang, eds] of Object.entries(byLang)) {
      const letters = EDITION_ORDER.filter((x) => eds.has(x) && entry.ed[lang].includes(x)).join("");
      if (!letters) continue;
      entry.c[key][1][lang] = letters;
      got.add(lang);
      n++;
    }
  }
  if (got.size) {
    entry.cl = LANG_ORDER.filter((l) => entry.cl.includes(l) || got.has(l));
    entry.cg = LANG_ORDER.filter((l) => (entry.cg ?? []).includes(l) || got.has(l));
  }
  return n;
}

/**
 * Le edizioni di una carta del catalogo [card] ({num, n}) dalle carte delle gallerie del set [entry]: la riga col numero
 * uguale e lo stesso nome; senza, una sola riga con lo stesso numero senza le lettere che CardTrader non scrive ("ZTIN-003ul"
 * = "ZTIN-ITV03" Gagagabolt) e lo stesso nome. Due righe possibili con edizioni diverse = nessuna (meglio non detto). null se
 * la carta non si abbina.
 */
export function matchGalleryCard(entry, card, setCode = "") {
  const p = numberParts(card.num, setCode);
  if (!p || !entry?.c) return null;
  const exact = entry.c[p.key];
  if (exact && sameCardName(exact[0], card.n)) return exact[1];
  // CardTrader non scrive le lettere prima del numero (V, SE, G...): stesso numero, stesso nome, una sola riga.
  if (p.letters) return null;
  const hits = Object.entries(entry.c).filter(([k, v]) => {
    const q = numberParts(k);
    return q && q.set === p.set && q.n === p.n && sameCardName(v[0], card.n);
  });
  if (hits.length !== 1) return null;
  return hits[0][1][1];
}

/** Scrive "ed" nelle carte [cards] del set [s] (vedi sopra). [stats]: conti per il registro e la misura. */
function applyCardEditions(s, entry, cards, stats) {
  for (const card of cards) {
    const eds = matchGalleryCard(entry, card, s.code);
    if (stats) stats.cards = (stats.cards ?? 0) + 1;
    if (!eds) {
      if (stats) {
        stats.unmatched = (stats.unmatched ?? 0) + 1;
        // I codici nel registro (i primi 30): una carta non abbinata segue il set, e va guardata a mano.
        if ((stats.unmatchedCodes ??= []).length < 30) stats.unmatchedCodes.push(card.num);
      }
      continue;
    }
    const out = {};
    for (const lang of entry.cl) {
      const v = eds[lang];
      if (v && v !== s.ed?.[lang]) out[lang] = v;
    }
    if (Object.keys(out).length) card.ed = out;
    if (stats) stats.matched = (stats.matched ?? 0) + 1;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Rete: una richiesta al secondo, ogni errore lascia la cache com'era.

async function api(params, { fetchFn = fetchRetry, pause = 1100 } = {}) {
  await sleep(pause);
  const url = `${API}?${new URLSearchParams({ format: "json", ...params })}`;
  const res = await fetchFn(url, { headers: { "User-Agent": UA } }, { attempts: 2, waitMs: 30000 });
  if (!res.ok) throw new Error(`Yugipedia ${res.status}`);
  return res.json();
}

/** Titoli di tutte le gallerie (spazio 3024) e liste (spazio 3006) dei set: una trentina di richieste da 500. */
export async function fetchTitles(opts = {}) {
  const titles = [];
  for (const ns of ["3024", "3006"]) {
    let cont = null;
    do {
      const j = await api({ action: "query", list: "allpages", apnamespace: ns, aplimit: "500", ...(cont ? { apcontinue: cont } : {}) }, opts);
      for (const p of j?.query?.allpages ?? []) titles.push(p.title);
      cont = j?.continue?.apcontinue ?? null;
    } while (cont);
  }
  return titles;
}

/** Testo delle pagine [titles], 50 per richiesta, con i rimandi. */
export async function fetchPages(titles, opts = {}) {
  const pages = {};
  const redirects = {};
  for (let i = 0; i < titles.length; i += 50) {
    const j = await api({ action: "query", redirects: "1", prop: "revisions", rvprop: "content", rvslots: "main", titles: titles.slice(i, i + 50).join("|") }, opts);
    for (const r of j?.query?.redirects ?? []) redirects[r.from] = r.to;
    for (const p of Object.values(j?.query?.pages ?? {})) {
      const txt = p?.revisions?.[0]?.slots?.main?.["*"];
      if (txt) pages[p.title] = txt;
    }
  }
  return { pages, redirects };
}

/**
 * Testo delle gallerie [titles], al massimo [batch] per richiesta e [maxRequests] richieste in tutto (con le continuazioni
 * dell'API quando le pagine sono troppe per una risposta). {pages, missing, requests, done}: [done] false = il limite è
 * finito prima (le gallerie non lette non sono né in [pages] né in [missing]: le loro lingue restano senza edizioni per carta).
 */
export async function fetchGalleryPages(titles, { maxRequests = 20, batch = 50, ...opts } = {}) {
  const pages = {};
  const missing = new Set();
  let requests = 0;
  for (let i = 0; i < titles.length; i += batch) {
    const chunk = titles.slice(i, i + batch);
    let cont = null;
    do {
      if (requests >= maxRequests) return { pages, missing, requests, done: false };
      const j = await api({ action: "query", redirects: "1", prop: "revisions", rvprop: "content", rvslots: "main", titles: chunk.join("|"), ...(cont ?? {}) }, opts);
      requests++;
      // Titolo chiesto per ogni titolo restituito (rimandi e titoli normalizzati).
      const asked = new Map();
      for (const r of [...(j?.query?.normalized ?? []), ...(j?.query?.redirects ?? [])]) {
        const from = asked.get(r.from) ?? [r.from];
        asked.set(r.to, [...(asked.get(r.to) ?? []), ...from]);
      }
      for (const p of Object.values(j?.query?.pages ?? {})) {
        const names = asked.get(p.title) ?? [p.title];
        const txt = p?.revisions?.[0]?.slots?.main?.["*"];
        for (const title of names) {
          if ("missing" in p) missing.add(title);
          if (txt) pages[title] = txt;
        }
      }
      cont = j?.continue?.rvcontinue ? j.continue : null;
    } while (cont);
  }
  return { pages, missing, requests, done: true };
}

/**
 * Edizioni per carta dei set [entries] (id -> voce della cache appena rifatta) con la «l» insieme a un'altra edizione in una
 * lingua: legge le loro gallerie (al massimo [maxRequests] richieste) e scrive "c"/"cl" nelle voci. Un set non letto per
 * intero tiene quelle di prima ([previous], se la pagina è la stessa). Restituisce quante richieste ha fatto.
 */
export async function refreshCardEditions(entries, previous = {}, { maxRequests = 20, log = [], ...opts } = {}) {
  const todo = Object.entries(entries).filter(([, e]) => mixedLangs(e).length);
  const keep = (id, e) => {
    const old = previous[id];
    if (old?.c && old.p === e.p) {
      e.c = old.c;
      e.cl = old.cl;
      if (old.cg) e.cg = old.cg;
    }
  };
  if (!todo.length) return 0;
  const titles = [...new Set(todo.flatMap(([, e]) => galleryTitles(e).map((t) => t.title)))];
  let r;
  try {
    r = await fetchGalleryPages(titles, { maxRequests, ...opts });
  } catch (err) {
    log.push(`! Yugipedia: edizioni per carta non lette (${err.message}), restano quelle di prima`);
    for (const [id, e] of todo) keep(id, e);
    return 0;
  }
  let n = 0;
  const fresh = [];
  // Giro interrotto dal limite di richieste: un set già letto prima (stessa pagina) tiene le edizioni di prima per intero,
  // perché le gallerie non lette toglierebbero lingue già note (nei set "1l" una carta Limited tornerebbe 1ª edizione).
  const had = (id, e) => previous[id]?.c && previous[id].p === e.p;
  for (const [id, e] of todo) {
    const got = r.done === false && had(id, e) ? null : cardEditionsFromGalleries(e, r.pages, r.missing);
    delete e.cg;
    if (got) {
      e.c = got.c;
      e.cl = got.cl;
      fresh.push([id, e]);
      n++;
    } else keep(id, e);
  }
  // Lingue senza gallerie del set: le carte solo Limited in inglese dalle gallerie delle carte, con le richieste che restano.
  let requests = r.requests;
  let fromCards = 0;
  const names = [...new Set(fresh.flatMap(([, e]) => limitedOnlyCards(e).cards.map((c) => `Card Gallery:${c.name}`)))];
  // Le gallerie delle carte non lette (richieste finite, errore, limite a metà): i set già letti prima tengono quelle di prima.
  let cardsRead = !names.length;
  if (names.length && requests < maxRequests) {
    try {
      const rc = await fetchGalleryPages(names, { maxRequests: maxRequests - requests, ...opts });
      requests += rc.requests;
      if (rc.done !== false) {
        for (const [, e] of fresh) fromCards += addFromCardGalleries(e, rc.pages);
        cardsRead = true;
      }
    } catch (err) {
      log.push(`! Yugipedia: gallerie delle carte non lette (${err.message})`);
    }
  }
  if (!cardsRead) {
    for (const [id, e] of fresh) if (had(id, e)) keep(id, e);
    log.push("! Yugipedia: gallerie delle carte non lette per intero, i set già letti tengono le edizioni di prima");
  }
  log.push(`Yugipedia: edizioni per carta di ${n} set su ${todo.length} con la Limited di alcune carte, ${fromCards} carte-lingua dalle gallerie delle carte (${requests} richieste${r.done ? "" : ", limite raggiunto: gli altri restano come prima"})`);
  return requests;
}

/**
 * Aggiorna la cache con garbo: i set non ancora nella cache più i [max] con la voce più vecchia (40 di partenza). Ogni errore
 * di rete lascia la cache com'è. [sets] = set del catalogo ({id, code, name}). Restituisce {cache, log}.
 */
export async function refreshCache({ cache, sets, max = 40, day = new Date().toISOString().slice(0, 10), fetchFn, pause, log = [], maxGalleryRequests = 20 }) {
  const known = cache?.s ?? {};
  const fresh = sets.filter((s) => !known[s.id]);
  const old = sets.filter((s) => known[s.id]).sort((a, b) => String(known[a.id].d).localeCompare(String(known[b.id].d))).slice(0, max);
  const todo = [...fresh, ...old];
  if (todo.length === 0) return { cache, log };
  const opts = { fetchFn, pause };
  try {
    const titlesList = await fetchTitles(opts);
    const titles = parseTitles(titlesList);
    // Pagine candidate: per nome (e varianti) e per codice, in un solo giro di richieste.
    const wanted = new Set();
    for (const s of todo) {
      const alias = ALIASES[s.code];
      if (alias) wanted.add(alias);
      for (const v of nameVariants(s.name)) {
        for (const t of titles.keys()) if (normName(t) === v) wanted.add(t);
      }
    }
    // Anche "<nome> (set)": quando una carta ha lo stesso nome del set, la pagina col nome è quella della carta.
    for (const t of [...wanted]) if (!SET_PAGE.test(t)) wanted.add(`${t} (set)`);
    const { pages, redirects } = await fetchPages([...wanted], opts);
    const index = buildIndex({ pages, titles, redirects });
    const next = { v: 1, s: { ...known } };
    const matches = matchAll(sets, index);
    for (const s of todo) next.s[s.id] = entryFor(s, index, day, matches.get(s.id) ?? null, { jpOk: !hasOcgTwin(s, sets, matches) });
    log.push(`Yugipedia: ${todo.length} set riletti (${fresh.length} nuovi), ${Object.keys(pages).length} pagine`);
    // Set riletti con la «l» insieme a un'altra edizione: anche l'edizione di ogni carta, dentro [maxGalleryRequests] richieste.
    const redone = Object.fromEntries(todo.map((s) => [s.id, next.s[s.id]]));
    await refreshCardEditions(redone, known, { maxRequests: maxGalleryRequests, log, fetchFn, pause });
    return { cache: next, log };
  } catch (err) {
    log.push(`! Yugipedia: set non aggiornati (${err.message}), cache invariata`);
    return { cache, log };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// A mano sul Mac (la rete di Yugipedia non si tocca nei test né nel giro notturno):
//   node prezzi/src/yugioh-set.js aggiorna <yugioh.json> [quanti]   -> riscrive prezzi/dati/yugioh-set.json
// <yugioh.json> è il catalogo pubblicato (set con id, code, name). Il file della cache va poi committato.
import { pathToFileURL } from "node:url";
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === "aggiorna") {
  const catalog = JSON.parse(await fs.readFile(process.argv[3], "utf8"));
  const max = Number(process.argv[4] ?? 40);
  const r = await refreshCache({ cache: await readCache(CACHE_PATH, { manual: false }), sets: catalog.sets, max });
  r.log.forEach((l) => console.log(l));
  await writeCache(r.cache);
}
//   node prezzi/src/yugioh-set.js edizioni [richieste]   -> edizioni per carta di tutti i set della cache con la «l» mista
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === "edizioni") {
  const cache = await readCache(CACHE_PATH, { manual: false });
  const previous = structuredClone(cache.s);
  const log = [];
  await refreshCardEditions(cache.s, previous, { maxRequests: Number(process.argv[3] ?? 40), log });
  log.forEach((l) => console.log(l));
  await writeCache(cache);
}
