// Lingue in cui esiste ogni set di One Piece, Lorcana e Dragon Ball (15 dicembre 2026, scelto dall'utente: "Lettura
// automatica"). Regola dell'utente: "i prezzi sono una cosa ed il catalogo è un'altra": prima l'app ricavava le lingue di
// un set dalle offerte CardTrader delle sue carte (Lorcana in spagnolo, che non esiste; promo dei negozi americani in
// giapponese). Ora le lingue vengono da fonti di catalogo:
//   1. ogni notte i siti ufficiali, per i set che hanno un codice nei loro elenchi:
//      - One Piece: elenco delle serie di en.onepiece-cardgame.com e www.onepiece-cardgame.com ([OP-01], 【ST-05】);
//      - Dragon Ball Fusion World: elenco delle serie di dbs-cardgame.com/fw/en e /fw/jp ([FB12], [FS07]); il vecchio Super
//        Card Game («Masters») non è mai uscito in giapponese, in francese e italiano sì (cardlist ufficiali europe-fr e italy di
//        dbs-cardgame.com, ricerca del 17 dicembre 2026: francese da BT1 a BT32, italiano dalla Serie 5 alla 9);
//      - Lorcana, giapponese: ricerca carte ufficiale di Takara Tomy (numero del set nel nome del file della carta, DLCS10);
//   2. la tabella prezzi/dati/lingue-set.json (ricerca del 15 dicembre 2026, fonti in prezzi/dati/lingue-set/<gioco>.json)
//      per i set senza codice (promo, eventi, prodotti speciali) e quando un sito non risponde.
// Un set nuovo che né i siti né la tabella conoscono resta senza "l" e il registro lo dice con «!»: va aggiunto alla tabella.
import fs from "node:fs/promises";
import { fetchRetry } from "./rete.js";

export const TABLE_PATH = new URL("../dati/lingue-set.json", import.meta.url);
const UA = "CollectorOne/1.0 (https://collectorone.app; lingue dei set)";
// Siti che non rispondono non devono tenere fermo il giro: al massimo due tentativi da 30 secondi per richiesta (con la
// tabella le lingue ci sono comunque).
const LIMITS = { attempts: 2, waitMs: 10000, timeoutMs: 30000 };

export async function readTable(path = TABLE_PATH) {
  return JSON.parse(await fs.readFile(path, "utf8"));
}

function decode(s) {
  return String(s)
    .replace(/&lt;[\s\S]*?&gt;/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'");
}

/** "OP-01", "op01", "OP14-EB04", "ST-05" -> "OP01"; altro -> null. */
export function onePieceCode(s) {
  const m = /(?:^|[^A-Z0-9])(OP|ST|EB|PRB)-?(\d{2})(?![0-9])/i.exec(String(s ?? ""));
  return m ? `${m[1].toUpperCase()}${m[2]}` : null;
}

/** Codici delle serie nell'elenco delle carte di un sito ufficiale One Piece (le <option> del filtro). */
export function onePieceSiteCodes(html) {
  const out = new Set();
  for (const m of String(html).matchAll(/<option value="\d+"[^>]*>([\s\S]*?)<\/option>/g)) {
    const inBrackets = /[[【]([A-Z0-9-]+)[\]】]/.exec(decode(m[1]));
    const code = inBrackets ? onePieceCode(inBrackets[1]) : null;
    if (code) out.add(code);
  }
  return out;
}

/** Il codice ufficiale di un set CardTrader One Piece, solo per i set principali (op01, st04, eb-01, prb01): i promo no. */
export function onePieceSetCode(set) {
  return /^(op|st|eb|prb)-?\d{2}$/i.test(set.code ?? "") ? onePieceCode(set.code) : null;
}

/** Codici delle serie Fusion World nell'elenco delle carte di dbs-cardgame.com ("... [FB12]"). */
export function fusionWorldSiteCodes(html) {
  const out = new Set();
  for (const m of String(html).matchAll(/data-val="\d+"[^>]*>([^<]*)</g)) {
    const c = /\[\s*([A-Z]{2}\d{2})\s*\]/.exec(decode(m[1]));
    if (c) out.add(c[1]);
  }
  return out;
}

/** true per i set di Fusion World: il nome lo dice, oppure il codice (fb01, fs11, sb02: gli starter EX «Starter Deck: EX The
 * Beat Of Ki» non hanno «Fusion World» nel nome). Il Super Card Game usa altri codici (bt, sd, ex, tb, xd, db...). */
export function isFusionWorld(set) {
  return /fusion world/i.test(set.name ?? "") || /^(fb|fs|sb)\d{2}/i.test(set.code ?? "");
}

/** Codice Fusion World di un set CardTrader (fb01, fs07, sb02, st01); i promo e le prerelease no. */
export function fusionWorldSetCode(set) {
  if (!isFusionWorld(set) || /pre-?release|promo/i.test(set.name ?? "")) return null;
  return /^(fb|fs|sb|st)\d{2}$/i.test(set.code ?? "") ? set.code.toUpperCase() : null;
}

/** Numero di un set principale Lorcana dal codice CardTrader (ch1 = 1, lor12 = 12); gli altri null. */
export function lorcanaSetNumber(set) {
  const m = /^(?:ch|lor)(\d+)$/i.exec(set.code ?? "");
  return m ? Number(m[1]) : null;
}

/** Numero del set dal nome del file di una carta Takara Tomy ("001_DLCS10_..._JA" -> 10). */
export function takaraSetNumber(cardFile) {
  const m = /_DLCS(\d+)_/i.exec(String(cardFile ?? ""));
  return m ? Number(m[1]) : null;
}

/** I set dell'elenco Takara Tomy (env.js: sets.sets e sets.etc, senza quelli commentati). */
export function takaraSetNames(js) {
  const block = /sets:\s*\{\s*sets:([\s\S]*?)\n\s*\},/.exec(String(js));
  if (!block) return [];
  const body = block[1].replace(/\/\*[\s\S]*?\*\//g, "");
  return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

async function text(url, fetchFn) {
  const res = await fetchFn(url, { headers: { "User-Agent": UA } }, LIMITS);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/**
 * Lettura dei siti ufficiali: { onepiece: {en, jp}, dragonball: {en, jp}, lorcana: {jp: Map numero del set -> carte} }.
 * Un gioco che non si legge resta assente (vale la tabella) e il registro lo dice.
 */
export async function readOfficial({ games = ["onepiece", "lorcana", "dragonball"], fetchFn = fetchRetry, log = [] } = {}) {
  const out = {};
  if (games.includes("onepiece")) {
    try {
      const en = await text("https://en.onepiece-cardgame.com/cardlist/", fetchFn);
      const jp = await text("https://www.onepiece-cardgame.com/cardlist/", fetchFn);
      const r = { en: onePieceSiteCodes(en), jp: onePieceSiteCodes(jp) };
      if (r.en.size < 20 || r.jp.size < 20) throw new Error(`elenco delle serie incompleto (${r.en.size} inglesi, ${r.jp.size} giapponesi)`);
      out.onepiece = r;
    } catch (err) {
      log.push(`! One Piece, siti ufficiali non letti (${err.message}): lingue dalla tabella`);
    }
  }
  if (games.includes("dragonball")) {
    try {
      const en = await text("https://www.dbs-cardgame.com/fw/en/cardlist/", fetchFn);
      const jp = await text("https://www.dbs-cardgame.com/fw/jp/cardlist/", fetchFn);
      const r = { en: fusionWorldSiteCodes(en), jp: fusionWorldSiteCodes(jp) };
      if (r.en.size < 10 || r.jp.size < 10) throw new Error(`elenco delle serie incompleto (${r.en.size} inglesi, ${r.jp.size} giapponesi)`);
      out.dragonball = r;
    } catch (err) {
      log.push(`! Dragon Ball, siti ufficiali non letti (${err.message}): lingue dalla tabella`);
    }
  }
  if (games.includes("lorcana")) {
    try {
      out.lorcana = { jp: await readTakaraTomy(fetchFn) };
    } catch (err) {
      log.push(`! Lorcana, sito Takara Tomy non letto (${err.message}): lingue dalla tabella`);
    }
  }
  return out;
}

/** Numeri dei set Lorcana con carte giapponesi -> quante carte, dalla ricerca ufficiale di Takara Tomy. */
async function readTakaraTomy(fetchFn) {
  const base = "https://www.takaratomy.co.jp/products/disneylorcana";
  const names = takaraSetNames(await text(`${base}/common/components/js/env.js`, fetchFn));
  if (names.length < 5) throw new Error(`elenco dei set incompleto (${names.length})`);
  const tokenRes = await fetchFn(`${base}/api1.0/card-search/token.json`, { method: "POST", headers: { "User-Agent": UA } }, LIMITS);
  if (!tokenRes.ok) throw new Error(`token: HTTP ${tokenRes.status}`);
  const cookie = (tokenRes.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const { csrf } = await tokenRes.json();
  const found = new Map();
  for (const name of names) {
    const body = new URLSearchParams([["freeword", ""], ["sets[]", name], ["search_sort", "リリース順"], ["posts_per_page", "50"], ["page", "1"]]);
    const res = await fetchFn(`${base}/api1.0/card-search/result`, {
      method: "POST",
      headers: { "User-Agent": UA, "X-CSRF-Token": csrf, Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    }, LIMITS);
    if (!res.ok) throw new Error(`ricerca «${name}»: HTTP ${res.status}`);
    const j = await res.json();
    for (const c of j.cards ?? []) {
      const n = takaraSetNumber(c.card_file);
      if (n != null) found.set(n, (found.get(n) ?? 0) + 1);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  if (found.size < 5) throw new Error(`pochi set con carte (${found.size})`);
  return found;
}

const ORDER = { onepiece: ["en", "jp"], dragonball: ["en", "jp"] };

/**
 * Lingue del set [set] del gioco [game]: { l, fonte } oppure null (nessuna fonte). [official] = readOfficial()[game].
 * I set coi codici seguono i siti ufficiali quando sono stati letti; gli altri la tabella.
 */
export function langsFor(game, set, official, table) {
  const fromTable = table?.[game]?.[String(set.id)];
  if (game === "onepiece") {
    const code = onePieceSetCode(set);
    if (code && official && (official.en.has(code) || official.jp.has(code))) {
      return { l: ORDER.onepiece.filter((l) => official[l].has(code)), fonte: "sito" };
    }
    return fromTable ? { l: fromTable, fonte: "tabella" } : null;
  }
  if (game === "dragonball") {
    const code = fusionWorldSetCode(set);
    if (code && official && (official.en.has(code) || official.jp.has(code))) {
      return { l: ORDER.dragonball.filter((l) => official[l].has(code)), fonte: "sito" };
    }
    if (fromTable) return { l: fromTable, fonte: "tabella" };
    // Il Super Card Game («Masters») è uscito solo nelle lingue occidentali, mai in giapponese. Un booster principale nuovo
    // ("bt33", "bt-27") anche in francese: nelle cardlist ufficiali Bandai (europe-fr) ci sono tutti da BT1 a BT32; l'italiano
    // si è fermato alla Serie 9 (2020: il sito italiano non elenca prodotti dopo). Promo, prerelease e prodotti speciali nuovi
    // solo in inglese finché la tabella non dice altro (17 dicembre 2026). Le prerelease di Fusion World solo nell'elenco inglese.
    if (!isFusionWorld(set)) return { l: /^bt-?\d+$/i.test(set.code ?? "") ? ["en", "fr"] : ["en"], fonte: "regola" };
    if (/pre-?release/i.test(set.name ?? "")) return { l: ["en"], fonte: "regola" };
    return null;
  }
  if (game === "lorcana") {
    const n = lorcanaSetNumber(set);
    if (fromTable) {
      // Il giapponese dei set principali lo dice ogni notte Takara Tomy (esce dopo l'inglese).
      if (n != null && official?.jp?.has(n) && !fromTable.includes("jp")) return { l: [...fromTable, "jp"], fonte: "sito" };
      return { l: fromTable, fonte: "tabella" };
    }
    // Set principale nuovo: inglese, francese, tedesco e italiano (ogni set da Into the Inklands è uscito in queste lingue;
    // lo spagnolo non esiste), giapponese se Takara Tomy lo ha.
    if (n != null && n >= 3) return { l: ["en", "fr", "de", "it", ...(official?.jp?.has(n) ? ["jp"] : [])], fonte: "regola" };
    return null;
  }
  return fromTable ? { l: fromTable, fonte: "tabella" } : null;
}

/**
 * Lingue della carta [card] del set [set] che ha le lingue [setLangs]: quelle del set, tolte quelle in cui la tabella dice che
 * esiste solo una parte delle carte del set (sezione "carte" di prezzi/dati/lingue-set.json, 17 dicembre 2026) e la carta non è
 * tra quelle. Forma: { <gioco>: { <id del set>: { <lingua>: { id: [blueprint], num: ["EX07-*"], v: [null] } } } }: [id] blueprint
 * CardTrader, [num] numeri esatti o, con "*" in fondo, che cominciano così (basta uno dei due); [v] (facoltativo) = solo le carte
 * con una di queste versioni (null = senza versione). Dragon Ball: «Masters Promo» in francese e italiano solo le promo delle
 * cardlist ufficiali (per blueprint: dove CardTrader ha più stampe con lo stesso numero, solo quella senza versione o «Promo»),
 * «Magnificent Collection» e «Premium Anniversary Box 2025» in francese solo le carte nuove (EX07-, EX08-, EX25-), non le
 * ristampe americane. Un blueprint nuovo di quei set resta senza quella lingua finché la tabella non lo aggiunge.
 */
export function cardLangsFor(game, set, card, setLangs, table) {
  const rules = table?.carte?.[game]?.[String(set?.id ?? card?.s)];
  if (!rules || !Array.isArray(setLangs)) return setLangs;
  return setLangs.filter((l) => {
    const r = rules[l];
    if (!r) return true;
    const num = String(card?.num ?? "");
    const byNum = (r.num ?? []).some((n) => (n.endsWith("*") ? num.startsWith(n.slice(0, -1)) : num === n));
    const byId = (r.id ?? []).includes(card?.id);
    const byVersion = !Array.isArray(r.v) || r.v.includes(card?.v ?? null);
    return (byNum || byId) && byVersion;
  });
}

/**
 * Le lingue del catalogo di un gioco per il job (onepiece.js, opzione `langsOf`): `set(s)` = lingue del set o null (nessuna
 * fonte), `card(c, s)` = lingue della carta. Le stesse funzioni di [applySetLangs]: le offerte si chiedono solo dove la carta
 * esiste, e "l" scritto dopo dice le stesse lingue.
 */
export function catalogLangs(game, official, table) {
  return {
    set: (s) => langsFor(game, s, official, table)?.l ?? null,
    card: (c, s) => cardLangsFor(game, s, c, langsFor(game, s, official, table)?.l ?? null, table),
  };
}

/**
 * Scrive "l" in ogni set del catalogo [data] del gioco [game] e, dove la tabella dice che solo una parte delle carte del set
 * esiste in una lingua ([cardLangsFor]), "l" nelle carte che ne hanno meno del set; il riepilogo nel registro [log].
 */
export function applySetLangs(game, data, official, table, log = []) {
  const count = { sito: 0, tabella: 0, regola: 0 };
  const missing = [];
  const changed = [];
  const setById = new Map();
  for (const s of data.sets ?? []) {
    const r = langsFor(game, s, official, table);
    if (!r) {
      delete s.l;
      missing.push(`${s.code ?? s.id} «${s.name}»`);
      continue;
    }
    count[r.fonte]++;
    const old = table?.[game]?.[String(s.id)];
    if (old && r.fonte === "sito" && old.join() !== r.l.join()) changed.push(`${s.code} ${old.join("+") || "-"} -> ${r.l.join("+") || "-"}`);
    s.l = r.l;
    setById.set(s.id, s);
  }
  let fewer = 0;
  if (table?.carte?.[game]) {
    for (const c of data.cards ?? []) {
      const s = setById.get(c.s);
      if (!s) continue;
      const l = cardLangsFor(game, s, c, s.l, table);
      if (l.length < s.l.length) {
        c.l = l;
        fewer++;
      }
    }
  }
  const label = { onepiece: "One Piece", lorcana: "Lorcana", dragonball: "Dragon Ball" }[game] ?? game;
  log.push(`${label}: lingue dei set dai siti ufficiali ${count.sito}, dalla tabella ${count.tabella}, per regola ${count.regola}${fewer ? `; ${fewer} carte in meno lingue del loro set (tabella, sezione "carte")` : ""}`);
  if (changed.length) log.push(`${label}: sui siti ufficiali lingue diverse dalla tabella (aggiornarla): ${changed.join(", ")}`);
  if (missing.length) log.push(`! ${label}: ${missing.length} set senza lingue da una fonte (aggiungerli a prezzi/dati/lingue-set.json): ${missing.slice(0, 10).join(", ")}`);
  return { count, missing, changed };
}
