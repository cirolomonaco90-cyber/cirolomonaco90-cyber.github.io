// Prezzi Cardmarket di tutte le carte TCGdex in un file solo, per aggiornare i prezzi della collezione
// senza chiedere a TCGdex una carta alla volta (800 richieste per 900 copie, e niente senza rete).
// Per ogni carta la struttura che serve all'app per scegliere la variante della copia (prodotti Cardmarket
// della carta e delle varianti dettagliate, dalla cache di tcgdex-scan.js) e, a parte, i prezzi del listino
// ufficiale Cardmarket (price guide) di ogni prodotto, con gli stessi campi che dà TCGdex (che li copia da lì).
//
//   node src/cm-prezzi.js <cache-carte-tcgdex.json> <output.json> [cache-carte-giapponesi.json] [listino.json]
//
// Output: { v, updated, guide, c: {idCarta: "prodotto;variante;variante…"}, j: {idCarta giapponese: "prodotto"},
//           p: {prodotto: [avg, low, trend, avg1, avg7, avg30, avg-holo, low-holo, trend-holo, avg1-holo, avg7-holo, avg30-holo]},
//           ct: {idCarta: riga}, jt: {idCarta giapponese: riga}, t: ["versione=mercato/medio,…"] }
//   - c: carte del catalogo inglese (tutte le lingue occidentali): prodotto principale (vuoto se TCGdex non lo dà), poi
//     una voce per variante dettagliata nel formato di compactVariant ("tipo:prodotto|subtype:…|stamp:…|foil:…|size:…";
//     "!" dopo il prodotto = variante senza prezzi su TCGdex);
//   - j: carte del catalogo giapponese, solo il prodotto (l'app non usa le varianti dettagliate delle carte giapponesi), coi
//     prodotti sbagliati di TCGdex corretti (asia-prodotti.js). Le quattordici con lo stesso id di una carta inglese (Neo Destiny
//     100-113) sono altre carte: fino al 28 dicembre 2026 prendevano prodotto e varianti dell'inglese (la carta Allenatore
//     «Team Rocket's Evil Deeds» neo4-107 valeva 1.389,70 €, lo Shining Charizard), ora solo i loro;
//   - p: solo i prodotti usati dalle carte, nei campi di TCGdex (che li copia dal listino, zeri compresi): 0 = campo a zero
//     o mancante, gli zeri finali si tolgono (anche tutti: "[]" = prodotto nel listino senza nessun prezzo); un prodotto
//     senza nessun campo nel listino non c'è, come su TCGdex non c'è il blocco dei prezzi.
//   - ct, jt, t (10 novembre 2026): le carte con prezzi TCGplayer su TCGdex (19.000 su 24.000 inglesi), che prima restavano
//     fuori dal file e l'app chiedeva a TCGdex una alla volta. Stesse righe di c e j, con in più "|t:<n>" dopo i prodotti
//     della carta e dopo ogni variante che ha prezzi TCGplayer: n (in base 36) è la posizione in t dei suoi prezzi,
//     "versione=mercato/medio" per ogni versione di TCGdex ("normal", "holofoil", "reverse-holofoil", "1st-edition-holofoil"…),
//     in dollari come li dà TCGdex (marketPrice e midPrice, vuoto = manca). Le app fino alla 0.9.172 leggono solo c, j e p:
//     per loro queste carte restano fuori dal file (le chiedono a TCGdex, come prima), perché senza i prezzi TCGplayer
//     darebbero un valore diverso.
//   - ck: il giorno (giorni dal 1970) della lettura più vecchia tra le carte del file senza nessuna fonte di prezzo (né
//     prodotto Cardmarket né prezzi TCGplayer). La scansione le rilegge ogni notte: se ck è di oggi o di ieri l'app si fida
//     del file e non le chiede più a TCGdex; se è vecchio (scansione ferma) torna a chiederle, come faceva prima.
//   - in fondo a ogni riga, se c'è qualcosa da dire, una voce ":lettere" (cardFlags di tcgdex-scan.js: versioni che TCGdex
//     dichiara, rarità holo o no, nome senza reverse): servono all'app per proporre le stesse varianti e segnare gli
//     stessi prezzi indicativi che con la risposta di TCGdex. Le app vecchie la saltano (una variante senza tipo).
//     Dal 17 dicembre 2026 anche "b": la carta ha la reverse per la regola B (reverse-catalogo.js, set di Sole e Luna, XY,
//     Generations e Double Crisis dove TCGdex ha solo dati ricavati), e "u": carta di quei set senza i dati per decidere
//     (per lei l'app tiene la reverse dai prezzi, Variants.marketReverse).
//   - rb: quante carte dei set della regola B sono state valutate (almeno una). Senza "rb" l'app non usa le lettere "b" e "u"
//     e tiene la reverse dai prezzi per tutte le carte, come le app di prima.
import fs from "node:fs/promises";
import { readGuide } from "./listino.js";
import { cardNumber } from "./cardmarket.js";
import { norm } from "./matching.js";
import { ruleBCards, RULE_B_SETS } from "./reverse-catalogo.js";
import { cmCardName, correctJaProducts, loadManualAsia, previousJaProducts, readSingles } from "./asia-prodotti.js";
import { DATI } from "./dati.js";
import { fetchRetry } from "./rete.js";


/** Campi del listino nell'ordine del file, gli stessi nomi di TCGdex. */
export const FIELDS = ["avg", "low", "trend", "avg1", "avg7", "avg30", "avg-holo", "low-holo", "trend-holo", "avg1-holo", "avg7-holo", "avg30-holo"];

/** Prodotto di una voce di variante compatta ("holo:547881!|foil:…" -> 547881), null se non c'è. */
export function variantProduct(v) {
  const m = /^[^:|]*:(\d+)/.exec(v);
  return m ? Number(m[1]) : null;
}

/** Un blocco di prezzi TCGplayer di tcgdex-scan.js ({versione: [mercato, medio]}) in una riga: "versione=mercato/medio,…". */
export function tcgBlock(block) {
  const n = (x) => (typeof x === "number" && Number.isFinite(x) ? String(x) : "");
  return Object.entries(block)
    .filter(([key]) => !/[,=/|;]/.test(key))
    .map(([key, v]) => `${key}=${[n(v?.[0]), n(v?.[1])].join("/").replace(/\/+$/, "")}`)
    .join(",");
}

/** true se la carta compatta ha prezzi TCGplayer scritti (formato 3 di tcgdex-scan.js). */
export function hasTcgPrices(c) {
  return !!c?.tpp || (Array.isArray(c?.vt) && c.vt.some(Boolean));
}

/**
 * La riga di una carta nel file ("prodotto;variante;…"; [variants] false: solo il prodotto), null se la carta non ci va
 * (mai letta, o con prezzi TCGplayer su TCGdex ma letta da uno script vecchio che non li salvava: l'app la chiede a TCGdex).
 * [ref]: per le carte con prezzi TCGplayer, la funzione che dà a un blocco la sua posizione nella tabella "t" (senza,
 * quelle carte restano fuori).
 */
export function cardLine(c, { variants = true, ref = null } = {}) {
  if (!Array.isArray(c?.vd)) return null;
  const tcg = hasTcgPrices(c);
  if (c.tp && (!tcg || !ref)) return null;
  const mark = (block) => (tcg && block && Object.keys(block).length > 0 ? `|t:${ref(block).toString(36)}` : "");
  const roots = [c.cm2, c.cm].filter((x) => Number.isFinite(x) && x > 0);
  const flags = typeof c.fl === "string" && /^[A-Za-z0-9]+$/.test(c.fl) ? [`:${c.fl}`] : [];
  return [roots.join(",") + mark(c.tpp), ...(variants ? c.vd.map((v, i) => v + mark(c.vt?.[i])) : []), ...flags].join(";");
}

/** Una riga del file nelle sue parti: prodotti della carta (con "|t:"), varianti dettagliate e voce delle lettere (o null). */
export function lineParts(line) {
  const [root, ...rest] = line.split(";");
  return { root, vd: rest.filter((x) => !x.startsWith(":")), flags: rest.find((x) => x.startsWith(":")) ?? null };
}

/** true se la carta non ha nessuna fonte di prezzo: né un prodotto Cardmarket (suo o di una variante) né prezzi TCGplayer. */
function noPriceSource(card) {
  return !card.cm && !card.cm2 && !(card.vd || []).some(variantProduct) && !hasTcgPrices(card);
}

/** Lettere dei tipi di energia con cui TCGplayer scrive le Unit Energy e i Fairy Charm ("Unit Energy FDY", "Fairy Charm L"). */
const TYPE_LETTERS = { grass: "G", fire: "R", water: "W", lightning: "L", psychic: "P", fighting: "F", darkness: "D", metal: "M", fairy: "Y" };
/** Parentesi che non cambiano la carta: Team Plasma, il tipo di allenatore, la rarità segreta (il numero dice già quale). */
const SAME_CARD = /^(team plasma|supporter|item|stadium|secret|secret rare|full art)$/i;

/**
 * Il nome di una carta per abbinare TCGdex e TCGplayer, con le parentesi in [fillName]: { key, other, finish }.
 * [number] è il numero della carta (una parentesi uguale al numero non conta: "Lycanroc GX (SV66)"). Riverifica del 19
 * novembre 2026: TCGplayer scrive «Unown [H]» per «Unown H», «Nidoran F» per «Nidoran♀», «Mew Star (Delta Species)» per
 * «Mew ☆ δ», «Delta Rainbow Energy» per «δ Rainbow Energy», «Unit Energy FDY» per «Unit Energy FightingDarknessFairy»,
 * «Professor's Research [Professor Magnolia]» per «Professor's Research (Professor Magnolia)».
 * [other]: c'è una parentesi che dice un'altra stampa ("(Prerelease)", "(Staff)", "(Cosmos Holo)"); [finish]: "n" per
 * "(Non-Holo)", "h" per "(Holo)"/"(Holofoil)", altrimenti null.
 */
export function fillName(name, number = "") {
  let s = String(name ?? "");
  // Nome giapponese con quello inglese tra quadre (TCGdex: "ナッシー[Exeggutor]").
  const latin = /[\u3040-\u30ff\u4e00-\u9fff]/.test(s) && /\[([A-Za-z][^\]]*)\]/.exec(s);
  if (latin) s = latin[1];
  let other = false;
  let finish = null;
  const num = cardNumber(String(number ?? "").split("/")[0]);
  s = s.replace(/[(\[]([^)\]]*)[)\]]/g, (all, inner) => {
    const x = inner.trim();
    if (/^delta species$/i.test(x)) return " Delta ";
    if (/^non-?holo$/i.test(x)) { finish = "n"; return " "; }
    if (/^holo(foil)?$/i.test(x)) { finish = "h"; return " "; }
    if (SAME_CARD.test(x) || (num && cardNumber(x) === num)) return " ";
    // Una lettera o un simbolo (Unown) o un nome tra quadre (Professor's Research [Professor Magnolia]) sono del nome.
    if (/^[A-Za-z!?]$/.test(x) || all.startsWith("[") || /^Professor /.test(x)) return ` ${x} `;
    other = true;
    return " ";
  });
  s = s
    .replace(/[☆★]/g, " Star ")
    .replace(/δ/g, " Delta ")
    .replace(/♀/g, " F ")
    .replace(/♂/g, " M ")
    .replace(/^(Unit Energy|Fairy Charm)\s+(.+)$/i, (all, head, types) => {
      const letters = types.match(/Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy/gi);
      return letters && letters.join("").length === types.replace(/\s+/g, "").length ? `${head} ${letters.map((t) => TYPE_LETTERS[t.toLowerCase()]).join("")}` : all;
    })
    .replace(/\bMega\b/gi, "M")
    .replace(/\s*\bLV\.?\s*(\d+|X)\b/gi, "");
  return { key: norm(s), other, finish };
}

/** Categoria inglese del catalogo TCGplayer (tcgplayer-all.js). */
const TCGPLAYER_ENGLISH = 3;
/** Carte di un set senza nessun collegamento a TCGplayer: servono almeno tante carte trovate nello stesso gruppo... */
const FILL_MIN_CARDS = 10;
/** ...e questa parte di quelle trovate, perché il gruppo sia quello del set. */
const FILL_GROUP_SHARE = 0.8;
/** Parte delle carte di un set che un gruppo TCGplayer deve avere per essere del set, quando TCGdex non collega nessuna carta. */
const HOME_GROUP_SHARE = 0.2;

/**
 * Prezzi TCGplayer per le carte che TCGdex lascia senza nessuna fonte di prezzo, dal catalogo TCGplayer del job
 * (tcgplayer-all.js: prezzo di mercato in euro di ogni prodotto). Verifica dei prezzi del 17 novembre 2026: 204 carte
 * inglesi senza prezzo, tra cui le 94 della Volta Cromatica di Destino Sfuggente (sma, SV1-SV94: Charizard GX 708 €), che
 * nel catalogo TCGplayer ci sono tutte.
 *
 * Solo abbinamenti certi: un prodotto del catalogo inglese con lo stesso numero e lo stesso nome (senza parentesi: le
 * versioni "(Prerelease)", "(Staff)", "(Cosmos Holo)" sono altre stampe), **l'unico** in tutto il catalogo, nel gruppo
 * TCGplayer del set: quello dei prodotti che TCGdex collega già alle altre carte del set oppure, per un set senza nessun
 * collegamento, il gruppo in cui cadono almeno [FILL_MIN_CARDS] carte e [FILL_GROUP_SHARE] di quelle trovate. E solo se la
 * carta dichiara una finitura sola (normale o holo): il catalogo ha un prezzo per prodotto, non per versione.
 * @param {object[]} cards carte TCGdex compatte (tcgdex-scan.js)
 * @param {{usdEur: number, g: Record<string, [string, number]>, p: Record<string, any[]>}} catalog tcgplayer.json
 * @returns {Map<string, {block: Record<string, number[]>, product: number, group: number}>} carta -> prezzi (in dollari, come TCGdex)
 */
export function tcgplayerFill(cards, catalog) {
  const out = new Map();
  const rate = Number(catalog?.usdEur);
  if (!(rate > 0) || !catalog?.p || !catalog?.g) return out;
  const english = (group) => catalog.g[group]?.[1] === TCGPLAYER_ENGLISH;
  // Numero confrontabile: "SV49/SV94" -> "sv49", "004/005" -> "4".
  const numKey = (n) => cardNumber(String(n ?? "").split("/")[0]);
  // Prodotti inglesi per numero e nome. Il nome senza il numero in fondo ("Charmander - 004/165", "Snivy - BW01"); quelli
  // con una parentesi sono altre stampe e non si scelgono, ma contano per dire che il nome non è di un prodotto solo.
  const byKey = new Map();
  for (const [id, row] of Object.entries(catalog.p)) {
    const [name, group, number, eur] = row;
    if (!number || !english(group) || typeof name !== "string") continue;
    // Il numero in fondo al nome, anche prima delle parentesi ("Trainers' Mail - 92a/108 (Non-Holo)").
    const noNumber = name.replace(/\s+-\s+([^\s([]+)(?=\s*(?:[([]|$))/, (all, n) => (numKey(n) === numKey(number) ? "" : all));
    const f = fillName(noNumber, number);
    const k = `${numKey(number)}|${f.key}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ id: Number(id), group: Number(group), plain: !f.other, finish: f.finish, eur: typeof eur === "number" && eur > 0 ? eur : null });
  }
  // Gruppi TCGplayer "di casa" di ogni set: quelli dei prodotti che TCGdex collega alle sue carte ("tp:<prodotto>").
  const home = new Map();
  for (const c of cards) {
    for (const v of c.vd || []) {
      const m = /\|tp:(\d+)/.exec(v);
      const group = m && catalog.p[m[1]]?.[1];
      if (group === undefined || group === null || !english(group)) continue;
      if (!home.has(c.set)) home.set(c.set, new Set());
      home.get(c.set).add(Number(group));
    }
  }
  // Per i set di cui TCGdex non collega nessuna carta a TCGplayer (Diamante e Perla: 26 Unown senza prezzo, 19 novembre
  // 2026), il gruppo del set dalle sue carte: quello in cui il numero e il nome di quasi tutte trovano un prodotto solo.
  const votes = new Map();
  for (const c of cards) {
    if (!c.name || !c.localId || home.has(c.set)) continue;
    const gs = new Set((byKey.get(`${numKey(c.localId)}|${fillName(c.name, c.localId).key}`) || []).filter((x) => x.plain).map((x) => x.group));
    if (!votes.has(c.set)) votes.set(c.set, { n: 0, by: new Map() });
    const v = votes.get(c.set);
    v.n++;
    if (gs.size === 1) {
      const [g] = gs;
      v.by.set(g, (v.by.get(g) || 0) + 1);
    }
  }
  // Tra le carte con un prodotto in un gruppo solo; più gruppi se ognuno ne ha abbastanza (Generations e la sua Radiant
  // Collection), mai quelli con poche carte (le alternate art, le carte giganti).
  for (const [set, v] of votes) {
    const voters = [...v.by.values()].reduce((a, b) => a + b, 0);
    const groups = [...v.by].filter(([, n]) => n >= FILL_MIN_CARDS && n >= HOME_GROUP_SHARE * voters).map(([g]) => g);
    if (groups.length > 0) home.set(set, new Set(groups));
  }
  // Gruppo delle carte "a" di XY (24a, 55a, XY198a): TCGplayer le mette tutte in «Alternate Art Promos».
  const altArt = new Set(Object.entries(catalog.g).filter(([, g]) => g?.[0] === "Alternate Art Promos").map(([id]) => Number(id)));
  // Candidati: carte senza fonte con un solo prodotto con quel numero e quel nome.
  const bySet = new Map();
  for (const c of cards) {
    if (!noPriceSource(c) || !c.name || !c.localId) continue;
    const fl = typeof c.fl === "string" ? c.fl : "";
    const normal = fl.includes("n");
    const holo = fl.includes("h");
    const letter = /\d+[a-z]$/i.test(String(c.localId));
    const products = byKey.get(`${numKey(c.localId)}|${fillName(c.name, c.localId).key}`) || [];
    if (!bySet.has(c.set)) bySet.set(c.set, []);
    if (normal && holo) {
      // Normale e holo: solo se TCGplayer ha un prodotto per finitura ("Trainers' Mail - 92a/108 (Non-Holo)" e "(Holo)").
      for (const [f, key] of [["n", "normal"], ["h", "holofoil"]]) bySet.get(c.set).push({ card: c, all: products.filter((x) => x.finish === f), letter, key, both: true });
      continue;
    }
    if (normal === holo) continue;
    // Prodotti con quel numero e quel nome, della finitura della carta se il nome la dice ("(Non-Holo)", "(Holo)").
    const all = products.filter((x) => x.finish === null || x.finish === (normal ? "n" : "h"));
    bySet.get(c.set).push({ card: c, all, letter, key: normal ? "normal" : "holofoil" });
  }
  for (const [set, list] of bySet) {
    // Un solo prodotto semplice nei gruppi del set (o, per le carte "a", in «Alternate Art Promos»), e nessun'altra stampa
    // con lo stesso nome in quei gruppi. Le uscite in altri gruppi (carte giganti, mazzi dei Mondiali, Deck Exclusives)
    // sono altre stampe col loro nome e non contano. Senza gruppi del set: come prima, un prodotto unico in tutto il catalogo.
    const homeGroups = home.get(set);
    for (const x of list) {
      const ok = (p) => (homeGroups ? homeGroups.has(p.group) || (x.letter && altArt.has(p.group)) : x.letter ? altArt.has(p.group) : true);
      const inGroups = x.all.filter(ok);
      const plain = inGroups.filter((p) => p.plain);
      x.product = plain.length === 1 && inGroups.length === plain.length && (homeGroups || x.letter || x.all.length === 1) ? plain[0] : null;
    }
    const found = list.filter((x) => x.product);
    let groups = homeGroups && new Set([...homeGroups, ...altArt]);
    if (!groups) {
      // Set senza nessun collegamento: il gruppo dove cadono quasi tutte le carte trovate.
      const count = new Map();
      for (const x of found) count.set(x.product.group, (count.get(x.product.group) || 0) + 1);
      const [best, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
      groups = n >= FILL_MIN_CARDS && n >= FILL_GROUP_SHARE * found.length ? new Set([best]) : new Set();
    }
    for (const x of found) {
      // Le carte "a" stanno in «Alternate Art Promos» anche quando il set non ha un gruppo suo (le 6 carte di xya).
      if (!(groups.has(x.product.group) || (x.letter && altArt.has(x.product.group))) || x.product.eur === null) continue;
      const usd = Math.round(x.product.eur * rate * 100) / 100;
      // Con le due finiture, un blocco solo con entrambe (se ne manca una, la carta resta senza: un prezzo per due no).
      const prev = x.both ? out.get(x.card.id) : null;
      out.set(x.card.id, { block: { ...(prev?.block ?? {}), [x.key]: [usd] }, product: prev?.product ?? x.product.id, group: x.product.group, ...(x.both ? { both: true } : {}) });
    }
  }
  for (const [id, x] of out) if (x.both && Object.keys(x.block).length < 2) out.delete(id);
  return out;
}

/**
 * I prezzi TCGplayer di una carta che TCGdex dichiara di una finitura sola (normale o holo) e che TCGplayer ha solo
 * nell'altra: sono della stessa carta, col nome della finitura di TCGdex. Riverifica del 19 novembre 2026: Pikachu Libre
 * 30 del Trainer Kit XY (TCGdex: normale; TCGplayer: holofoil 72,05 $) e altre restavano senza prezzo perché l'app cerca
 * il prezzo della finitura della copia. Solo con la carta di una finitura e il blocco di una voce.
 */
export function sameFinish(card) {
  const fl = typeof card?.fl === "string" ? card.fl : "";
  const keys = Object.keys(card?.tpp ?? {});
  // Solo per le carte senza un prodotto Cardmarket: per le altre il prezzo viene da lì e TCGplayer non serve.
  if (keys.length !== 1 || fl.includes("r") || card.cm || card.cm2 || (card.vd || []).some(variantProduct)) return card;
  const normal = fl.includes("n");
  const holo = fl.includes("h");
  if (normal === holo) return card;
  const want = normal ? "normal" : "holofoil";
  const have = keys[0];
  if (have === want || !["normal", "holofoil"].includes(have)) return card;
  return { ...card, tpp: { [want]: card.tpp[have] } };
}

/**
 * Giocatori scritti in due modi: «Jeremy Moran» è un errore di TCGplayer su un prodotto solo ("Rocket's Admin. - 2005 (Jeremy
 * Moran)", l'unica carta che manca al mazzo del 2005 di Jeremy Maron); «ross-cawthorn» è il timbro di TCGdex per Ross Cawthon.
 */
const PLAYER_NAMES = { jeremymoran: "jeremymaron", rosscawthorn: "rosscawthon" };
/** Il giocatore di un mazzo, da TCGplayer o dal timbro di TCGdex, per confrontarli. */
const playerKey = (x) => PLAYER_NAMES[norm(x)] ?? norm(x);

/**
 * Prezzi TCGplayer delle versioni dei mazzi dei Mondiali ("stamp:<giocatore>" su TCGdex, senza prodotto né prezzi):
 * TCGplayer le ha nel gruppo «World Championship Decks» col nome del giocatore ("Unown [Q] - 2010 (Mychael Bryan)",
 * 18,23 €; "Jolteon Star - 2007 (Tom Roos)", 107,28 €). Solo con lo stesso numero, lo stesso nome ([fillName]) e lo stesso
 * giocatore, e un prodotto solo. Riverifica del 19 novembre 2026: 11 carte, 133 combinazioni senza prezzo.
 * @returns {Map<string, Map<number, Record<string, number[]>>>} carta -> (posizione in vd -> blocco in dollari, come TCGdex)
 */
export function worldsFill(cards, catalog) {
  const out = new Map();
  const rate = Number(catalog?.usdEur);
  if (!(rate > 0) || !catalog?.p || !catalog?.g) return out;
  const groups = new Set(Object.entries(catalog.g).filter(([, g]) => g?.[0] === "World Championship Decks").map(([id]) => Number(id)));
  const numKey = (n) => cardNumber(String(n ?? "").split("/")[0]);
  const byKey = new Map();
  for (const [id, row] of Object.entries(catalog.p)) {
    const [name, group, number, eur] = row;
    if (!groups.has(Number(group)) || typeof name !== "string" || !(typeof eur === "number" && eur > 0)) continue;
    const m = /^(.*?)\s+-\s+\d{4}\s+\(([^)]+)\)\s*$/.exec(name);
    if (!m) continue;
    const f = fillName(m[1], number);
    if (f.other) continue;
    const k = `${numKey(number)}|${f.key}|${playerKey(m[2])}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ id: Number(id), eur });
  }
  for (const c of cards) {
    if (!c.name || !c.localId) continue;
    (c.vd || []).forEach((v, i) => {
      const stamp = /\|stamp:([a-z-]+)/.exec(v)?.[1];
      // Con prezzi TCGplayer suoi si lascia com'è, salvo che siano quelli della carta (TCGdex dà alla Latias ☆ del mazzo dei
      // Mondiali di Hiroki Yano i prezzi della Latias ☆ originale, 1.800 $, contro i 364,70 € della sua).
      const own = c.vt?.[i] && Object.keys(c.vt[i]).length > 0;
      if (!stamp || variantProduct(v) || (own && JSON.stringify(c.vt[i]) !== JSON.stringify(c.tpp))) return;
      const list = byKey.get(`${numKey(c.localId)}|${fillName(c.name, c.localId).key}|${playerKey(stamp)}`) || [];
      if (list.length !== 1) return;
      const type = v.split(":")[0];
      const key = type === "holo" ? "holofoil" : type === "reverse" ? "reverse-holofoil" : "normal";
      if (!out.has(c.id)) out.set(c.id, new Map());
      out.get(c.id).set(i, { [key]: [Math.round(list[0].eur * rate * 100) / 100] });
    });
  }
  return out;
}

/**
 * I prodotti della sola carta corretti da cardmarket.js (campo "own" di cardmarket.json: carta -> {prodotto sbagliato:
 * prodotto della carta}): si cambiano il prodotto principale e quelli delle varianti senza timbro né foil speciale, mentre
 * le versioni speciali tengono il loro. Milotic 70/147 di Supreme Victors: TCGdex dà a tutte il prodotto della prerelease.
 */
export function applyOwnProducts(cards, own) {
  if (!own || Object.keys(own).length === 0) return cards;
  const special = /\|(stamp|foil):/;
  return cards.map((c) => {
    const m = own[c.id];
    if (!m) return c;
    const to = (x) => (Number.isFinite(x) && String(x) in m ? Number(m[x]) : x);
    // Le versioni speciali senza un prodotto loro né prezzi TCGplayer loro prendevano quello della carta (Leafeon 17/90 Staff):
    // tengono quello di prima. Con prezzi TCGplayer loro (Milotic 70/147 Staff, 215 €) restano senza prodotto, come prima.
    const before = Number.isFinite(c.cm) && String(c.cm) in m ? c.cm : null;
    const ownTcg = (i) => c.vt?.[i] && Object.keys(c.vt[i]).length > 0;
    const vd = (c.vd || []).map((v, i) => {
      if (special.test(v)) return before && variantProduct(v) === null && !ownTcg(i) ? v.replace(/^([^:|]*):/, `$1:${before}`) : v;
      const p = variantProduct(v);
      return p && String(p) in m ? v.replace(`:${p}`, `:${m[p]}`) : v;
    });
    return { ...c, cm: to(c.cm), ...(c.cm2 ? { cm2: to(c.cm2) } : {}), vd };
  });
}

/** Versione TCGplayer di una variante di TCGdex per un prezzo del catalogo (un prezzo per prodotto): mai la reverse. */
const CATALOG_KEY = { normal: "normal", holo: "holofoil" };

/**
 * Collegamenti TCGplayer di TCGdex sbagliati nelle sottoserie numerate con le lettere (Trainer Gallery "TG06", Galarian
 * Gallery "GG01", Radiant Collection "RC1"...): TCGdex collega la carta al prodotto della carta del set principale con lo
 * stesso nome (Dusknoir TG06 di Brilliant Stars -> 263778, «Dusknoir 062/172» del gruppo 2948, invece di 264214 del gruppo
 * 3020 «Brilliant Stars Trainer Gallery»), e i prezzi TCGplayer che TCGdex scrive per la carta sono quelli di quel prodotto
 * (Mimikyu V TG16: 4,29 $ della carta del set principale contro gli 85 € della Trainer Gallery). Verifica del 17 dicembre
 * 2026 (punto 8): 7 carte di swsh9tg (TG06, TG07, TG08, TG16, TG17, TG24, TG26) e 11 di bw11 (RC); le altre gallery
 * (swsh10tg, swsh11tg, swsh12tg, swsh12.5gg) erano giuste.
 *
 * Dal 28 dicembre 2026 anche le carte con la lettera in fondo al numero (Aquapolis 50a e 50b: due carte con illustrazioni
 * diverse, ognuna col suo prodotto): TCGdex collegava Golduck 50b, Porygon 103b e la normale di Drowzee 74b al prodotto
 * della «a», e Mr. Mime 95a a quello della «b».
 *
 * Solo per le carte col numero con le lettere davanti o in fondo, e solo quando il prodotto collegato ha un numero diverso da quello
 * della carta: allora il prodotto giusto è **l'unico** del catalogo TCGplayer inglese con lo stesso numero (lettere
 * comprese) e lo stesso nome ([fillName]; quelli con la parentesi di un'altra stampa contano per l'unicità ma non si
 * scelgono). Se non c'è o non è unico, si lascia com'è.
 * I prezzi TCGplayer che erano del prodotto sbagliato si sostituiscono col prezzo del catalogo del prodotto giusto (uno per
 * prodotto, in dollari come quelli di TCGdex, sotto la versione della variante di TCGdex, normale o holo, come
 * [sameFinish]; la reverse resta senza: il catalogo non dice di quale versione è il prezzo), o si tolgono se il catalogo
 * non ha il prezzo ([relink]). Le versioni dichiarate da TCGdex non si toccano qui: la reverse di TG24, TG26 e delle 11 Radiant
 * Collection che TCGplayer non vende la toglie l'app (Variants.NO_REVERSE_BY_HAND, decisione dell'utente del 17 dicembre 2026).
 * Gli altri collegamenti sbagliati di TCGdex (numero senza lettere) stanno nella tabella a mano ([manualLinks]).
 * @returns {{cards: object[], changes: {id: string, from: number, to: number, before: object|null, after: object|null}[]}}
 */
export function galleryLinks(cards, catalog) {
  const rate = Number(catalog?.usdEur);
  if (!(rate > 0) || !catalog?.p || !catalog?.g) return { cards, changes: [] };
  const english = (group) => catalog.g[group]?.[1] === TCGPLAYER_ENGLISH;
  const numKey = (n) => cardNumber(String(n ?? "").split("/")[0]);
  const lettered = (n) => /^([a-z]+\d+|\d+[a-z])$/.test(numKey(n));
  const byKey = new Map();
  for (const [id, row] of Object.entries(catalog.p)) {
    const [name, group, number, eur] = row;
    if (!number || !english(group) || typeof name !== "string" || !lettered(number)) continue;
    const noNumber = name.replace(/\s+-\s+([^\s([]+)(?=\s*(?:[([]|$))/, (all, n) => (numKey(n) === numKey(number) ? "" : all));
    const f = fillName(noNumber, number);
    const k = `${numKey(number)}|${f.key}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ id: Number(id), plain: !f.other, eur: typeof eur === "number" && eur > 0 ? eur : null });
  }
  const changes = [];
  const out = cards.map((c) => {
    if (!c?.name || !c.localId || !lettered(c.localId) || !Array.isArray(c.vd)) return c;
    const wrong = new Set();
    // Solo le varianti semplici: quelle col timbro, il foil speciale o la misura gigante hanno il loro prodotto
    // (mazzi dei Mondiali, carte giganti), che ha un numero diverso apposta.
    for (const v of c.vd) {
      if (SPECIAL_VARIANT.test(v)) continue;
      const tp = tpOf(v);
      const row = tp && catalog.p[tp];
      if (row && english(row[1]) && row[2] && numKey(row[2]) !== numKey(c.localId)) wrong.add(tp);
    }
    if (wrong.size === 0) return c;
    const list = byKey.get(`${numKey(c.localId)}|${fillName(c.name, c.localId).key}`) || [];
    if (list.length !== 1 || !list[0].plain) return c;
    const right = list[0];
    const next = relink(c, (v) => wrong.has(tpOf(v)) && !SPECIAL_VARIANT.test(v), { id: right.id, eur: right.eur }, rate);
    for (const from of wrong) changes.push({ id: c.id, from, to: right.id, before: c.tpp ?? null, after: next.tpp ?? null });
    return next;
  });
  return { cards: out, changes };
}

/** Varianti col timbro, il foil speciale o la misura gigante: hanno il loro prodotto TCGplayer. */
const SPECIAL_VARIANT = /\|(stamp|foil|size):/;

/** Il prodotto TCGplayer di una voce di variante ("tipo:prodotto|…|tp:123|t:…"), o null. */
const tpOf = (v) => Number(/\|tp:(\d+)/.exec(v)?.[1]) || null;

/**
 * Una versione della carta senza i suoi prodotti e prezzi: "normal:276329|stamp:pre-release|tp:84612|t:4c9" ->
 * "normal|stamp:pre-release". È il nome delle versioni nelle tabelle a mano (campo «variante»).
 */
export function variantTag(v) {
  const [head, ...rest] = String(v).split("|");
  return [head.split(":")[0], ...rest.filter((x) => !/^(tp|t):/.test(x))].join("|");
}

/** La voce di variante [v] col prodotto Cardmarket [cm] (null = nessuno). */
const withCm = (v, cm) => v.replace(/^([^:|]*):\d*!?/, `$1:${cm ?? ""}`);

/** Voci di variante della 1ª edizione ("stamp:1st-edition…"). */
const FIRST_EDITION_VARIANT = /\|stamp:1st-edition/;

/** La voce di variante [v] (senza prodotto TCGplayer) col prodotto [tp], prima dei suoi prezzi ("|t:…") come le altre. */
const withTp = (v, tp) => (v.includes("|t:") ? v.replace("|t:", `|tp:${tp}|t:`) : `${v}|tp:${tp}`);

/**
 * La carta [c] con le varianti scelte da [which] spostate sul prodotto TCGplayer [right] ({id, eur} col prezzo del catalogo in
 * euro, o null = nessun prodotto: collegamento tolto). I prezzi TCGplayer che quelle varianti avevano (erano del prodotto
 * sbagliato) diventano il prezzo del catalogo del prodotto giusto (uno per prodotto, in dollari come quelli di TCGdex, sotto la
 * versione della variante di TCGdex, normale o holo, come [sameFinish]; la reverse resta senza: il catalogo non dice di quale
 * versione è il prezzo), o si tolgono se il catalogo non ha il prezzo o non c'è il prodotto. Dove TCGdex non aveva prezzi,
 * nessun prezzo nuovo. Il blocco della carta si sostituisce se era del prodotto sbagliato (tutte le varianti col prodotto
 * cambiate, o uguale a uno dei loro blocchi e a nessuno delle versioni rimaste), tranne con [keepFor] (il prodotto spostato): è giusto per un'altra versione
 * della carta, quella senza prodotto (di solito la normale), quindi il blocco della carta, che è suo, resta, e le versioni
 * semplici senza prodotto (non timbrate, senza foil speciale né misura, non 1ª edizione) lo ricevono scritto: prima lo
 * prendevano dalla prima variante col prodotto (tcgplayerIdOf nell'app), che ora ne ha un altro (np-17: la holo cosmos passa
 * da 153317 «Torchic - 017 (Target Promo)», che è la normale, a 89953 «Torchic - 017 (EX Deck Tin)», e la normale resta su
 * 153317 per grafico, storico e gradate; tabella a mano, campo «bloccoCarta»: «resta», 18 dicembre 2026). Usata da
 * [galleryLinks] e [manualLinks].
 */
function relink(c, which, right, rate, { keepFor = null, priced = false } = {}) {
  // Il catalogo ha un prezzo solo per prodotto, di una versione che non dice: se le varianti da spostare coi prezzi sono di
  // due tipi (normale e holo sullo stesso prodotto), una delle due prenderebbe il prezzo dell'altra versione. Allora nessun
  // prezzo nuovo (meglio nessun prezzo TCGplayer che quello di un'altra versione).
  const pricedKinds = new Set(c.vd.filter((v, i) => tpOf(v) !== null && which(v, i) && c.vt?.[i] && CATALOG_KEY[v.split(":")[0]]).map((v) => v.split(":")[0]));
  const usd =
    right && pricedKinds.size <= 1 && typeof right.eur === "number" && right.eur > 0 ? Math.round(right.eur * rate * 100) / 100 : null;
  const blockOf = (type) => (usd !== null && CATALOG_KEY[type] ? { [CATALOG_KEY[type]]: [usd] } : null);
  const wrongBlocks = new Set();
  const kinds = new Set();
  const vt = [];
  const moved = new Set();
  const vd = c.vd.map((v, i) => {
    const tp = tpOf(v);
    const old = c.vt?.[i] ?? null;
    if (tp === null || !which(v, i)) {
      vt.push(old);
      return tp === null && keepFor && !SPECIAL_VARIANT.test(v) && !FIRST_EDITION_VARIANT.test(v) ? withTp(v, keepFor) : v;
    }
    moved.add(i);
    const type = v.split(":")[0];
    if (CATALOG_KEY[type]) kinds.add(type);
    if (old) wrongBlocks.add(JSON.stringify(old));
    // Solo dove TCGdex aveva i prezzi del prodotto sbagliato: dove non ne aveva, nessun prezzo nuovo (tranne [priced]: la
    // versione non ha altre fonti, tabella a mano, campo «prezzo»: «catalogo»).
    vt.push(old || priced ? blockOf(type) : null);
    return right ? v.replace(`|tp:${tp}`, `|tp:${right.id}`) : v.replace(`|tp:${tp}`, "");
  });
  const allWrong = c.vd.every((v, i) => tpOf(v) === null || SPECIAL_VARIANT.test(v) || moved.has(i));
  let tpp = c.tpp ?? null;
  // Il blocco della carta è anche di una versione rimasta al suo posto (la normale, quando si sposta solo la prerelease che
  // TCGdex aveva collegato al prodotto della normale): è giusto e resta.
  const stillUsed = tpp !== null && c.vd.some((v, i) => !moved.has(i) && tpOf(v) !== null && c.vt?.[i] && JSON.stringify(c.vt[i]) === JSON.stringify(tpp));
  if (tpp && !keepFor && !stillUsed && (allWrong || wrongBlocks.has(JSON.stringify(tpp)))) tpp = kinds.size === 1 ? blockOf([...kinds][0]) : null;
  const next = { ...c, vd, vt };
  if (tpp) next.tpp = tpp;
  else delete next.tpp;
  // Senza più nessun prezzo TCGplayer la carta torna tra quelle senza (cardLine la lascerebbe fuori dal file).
  if (!hasTcgPrices(next)) next.tp = false;
  return next;
}

/** La tabella a mano dei prodotti Cardmarket: qui solo «varianti» ([manualVariantProducts]), il resto lo usa cardmarket.js. */
const MANUAL_CARDMARKET_PATH = new URL("../dati/cardmarket-a-mano.json", import.meta.url);

/** La tabella a mano dei collegamenti TCGplayer sbagliati di TCGdex ([manualLinks]). */
export const MANUAL_TCGPLAYER_PATH = new URL("../dati/tcgplayer-a-mano.json", import.meta.url);

/**
 * Il catalogo TCGplayer del job (prezzi/v1/tcgplayer.json, [file] = TCGPLAYER_JSON) e, se manca o non si legge, la riga «!» per
 * il registro (revisione della 0.9.267, rilievo 21). Non scaricato o non letto: si va avanti senza, con la riga; scaricato ma
 * rovinato: `fatal`, il programma si ferma e resta il file di ieri. Senza il catalogo non girano galleryLinks, manualLinks, tcgplayerFill e
 * worldsFill, e quella notte le carte delle sottoserie e della tabella a mano tornano ai collegamenti sbagliati di TCGdex.
 * Prima succedeva in silenzio (il registro diceva solo «0 col prodotto TCGplayer della sottoserie, 0 corretti a mano»).
 */
export async function loadTcgplayer(file, read = (f) => fs.readFile(f, "utf8")) {
  const warn = (why) => ({
    tcgplayer: null,
    warning: `! catalogo TCGplayer ${why}: correzioni delle sottoserie (Trainer Gallery, Radiant Collection) e della tabella a mano (tcgplayer-a-mano.json) NON applicate, prezzi dal catalogo TCGplayer non scritti`,
  });
  // Scaricato ma rovinato: come prima del rilievo 21 il programma si ferma (fatal) e resta il cm-prezzi.json di ieri, con le
  // correzioni giuste, invece di pubblicarne uno coi collegamenti sbagliati di TCGdex («meglio non trovata che sbagliata»).
  const broken = (why) => ({
    tcgplayer: null,
    fatal: true,
    warning: `! catalogo TCGplayer scaricato ma ${why}: cm-prezzi.json NON pubblicato, resta quello di ieri (senza il catalogo le correzioni delle sottoserie e della tabella a mano non si farebbero)`,
  });
  if (!file) return warn("non scaricato");
  let text;
  try {
    text = await read(file);
  } catch (e) {
    return warn(`non letto (${String(e?.message ?? e).slice(0, 80)})`);
  }
  let catalog;
  try {
    catalog = JSON.parse(text);
  } catch (e) {
    return broken(`non leggibile (${String(e?.message ?? e).slice(0, 80)})`);
  }
  if (!catalog || typeof catalog !== "object" || !catalog.p || !catalog.g) return broken("vuoto o senza prodotti");
  return { tcgplayer: catalog, warning: null };
}

/**
 * Collegamenti TCGplayer di TCGdex sbagliati, corretti con la tabella a mano prezzi/dati/tcgplayer-a-mano.json ([table] =
 * il suo campo «carte»: id della carta -> [{da, a, bloccoCarta}], decisione dell'utente del 17 dicembre 2026). Ogni variante della carta
 * col prodotto «da» passa al prodotto «a» (null = nessun prodotto giusto su TCGplayer: collegamento e prezzi tolti), coi
 * prezzi come [galleryLinks] ([relink]; con «bloccoCarta»: «resta» il blocco dei prezzi della carta non si tocca e le versioni
 * semplici senza prodotto ricevono il prodotto «da»; con «prezzo»: «catalogo» la versione prende il prezzo del catalogo anche se
 * TCGdex non le dava nessun prezzo). Le righe con «da»: 0 sono di [missingLinks]. Con «variante» ([variantTag]: "normal|stamp:pre-release") si sposta solo quella
 * versione, e le altre col prodotto «da» restano: serve alle timbrate che TCGdex collega al prodotto della carta normale e alle
 * versioni scambiate tra loro (svp-173: le correzioni di una carta guardano tutte i prodotti di partenza). Una correzione il cui «da» la carta non ha più (TCGdex l'ha corretta, o la carta
 * non c'è) finisce in [stale], per il registro.
 * @returns {{cards: object[], changes: {id: string, from: number, to: number|null, before: object|null, after: object|null}[], stale: string[]}}
 */
export function manualLinks(cards, table, catalog) {
  const rate = Number(catalog?.usdEur);
  if (!table || typeof table !== "object") return { cards, changes: [], stale: [] };
  const usable = rate > 0 && catalog?.p;
  const fixKey = (id, f) => `${id}|${Number(f?.da)}|${f?.variante ?? ""}`;
  const changes = [];
  const seen = new Set();
  const out = cards.map((c) => {
    const fixes = c?.id && Array.isArray(table[c.id]) ? table[c.id] : null;
    if (!fixes || !Array.isArray(c.vd) || !usable) return c;
    let next = c;
    for (const fix of fixes) {
      const from = Number(fix?.da);
      // Sui prodotti di partenza della carta: una correzione non sposta quello che ne ha appena messo un'altra.
      const here = new Set(c.vd.flatMap((v, i) => (tpOf(v) === from && (!fix.variante || variantTag(v) === fix.variante) ? [i] : [])));
      if (!(from > 0) || here.size === 0) continue;
      seen.add(fixKey(c.id, fix));
      const to = fix.a === null || fix.a === undefined ? null : Number(fix.a);
      const right = to ? { id: to, eur: catalog.p[to]?.[3] ?? null } : null;
      const before = next.tpp ?? null;
      next = relink(next, (v, i) => here.has(i), right, rate, { keepFor: fix.bloccoCarta === "resta" ? from : null, priced: fix.prezzo === "catalogo" });
      changes.push({ id: c.id, from, to, before, after: next.tpp ?? null });
    }
    return next;
  });
  const stale = usable
    ? Object.entries(table).flatMap(([id, fixes]) => (Array.isArray(fixes) ? fixes : []).filter((f) => Number(f?.da) !== 0 && !seen.has(fixKey(id, f))).map((f) => `${id} ${f?.da}`))
    : [];
  return { cards: out, changes, stale };
}

/**
 * Versioni timbrate che TCGdex lascia senza nessun prodotto, col loro prodotto TCGplayer dalla tabella a mano ([table] = campo
 * «carte» di tcgplayer-a-mano.json, righe con «da»: 0, «variante» e «a»): la prerelease di Piloswine 46/100 valeva 0,71 €, come
 * la carta normale, e su TCGplayer «Piloswine - 46/100 (Prerelease)» ne vale 15,65 (28 dicembre 2026). La versione prende il
 * prodotto e il suo prezzo del catalogo (in dollari, come quelli di TCGdex); un prodotto senza prezzo nel catalogo non si collega.
 *
 * «semplici» = il prodotto della carta normale, da scrivere sulle versioni semplici quando nessuna ha il suo: senza, l'app
 * darebbe loro il primo prodotto della carta, che ora è quello della prerelease (tcgplayerIdOf: gradate e grafico).
 * Va chiamata dopo [tcgplayerFill], che riconosce il gruppo TCGplayer di un set dai prodotti delle sue carte.
 * @returns {{cards: object[], changes: {id: string, variante: string, to: number, usd: number}[], stale: string[], unpriced: string[]}}
 */
export function missingLinks(cards, table, catalog) {
  const rate = Number(catalog?.usdEur);
  const changes = [];
  const unpriced = [];
  if (!table || typeof table !== "object" || !(rate > 0) || !catalog?.p) return { cards, changes, stale: [], unpriced };
  const rowsOf = (l) => (Array.isArray(l) ? l : []).filter((f) => Number(f?.da) === 0 && f?.variante && Number(f?.a) > 0);
  const seen = new Set();
  const out = cards.map((c) => {
    const rows = c?.id ? rowsOf(table[c.id]) : [];
    if (rows.length === 0 || !Array.isArray(c.vd)) return c;
    let vd = [...c.vd];
    const vt = c.vd.map((_, i) => c.vt?.[i] ?? null);
    for (const fix of rows) {
      const i = c.vd.findIndex((v) => tpOf(v) === null && variantTag(v) === fix.variante);
      if (i < 0) continue;
      seen.add(`${c.id} ${fix.variante}`);
      const key = CATALOG_KEY[c.vd[i].split(":")[0]];
      const eur = catalog.p[fix.a]?.[3];
      if (!key || !(typeof eur === "number" && eur > 0)) {
        unpriced.push(`${c.id} ${fix.variante}`);
        continue;
      }
      const usd = Math.round(eur * rate * 100) / 100;
      vd[i] = withTp(vd[i], Number(fix.a));
      vt[i] = { [key]: [usd] };
      changes.push({ id: c.id, variante: fix.variante, to: Number(fix.a), usd });
      if (Number(fix.semplici) > 0) vd = vd.map((v) => (tpOf(v) === null && !SPECIAL_VARIANT.test(v) && !FIRST_EDITION_VARIANT.test(v) ? withTp(v, Number(fix.semplici)) : v));
    }
    return vt.some(Boolean) ? { ...c, vd, vt, tp: true } : c;
  });
  const stale = Object.entries(table).flatMap(([id, l]) => rowsOf(l).filter((f) => !seen.has(`${id} ${f.variante}`)).map((f) => `${id} ${f.variante}`));
  return { cards: out, changes, stale, unpriced };
}

/** Quante volte la tendenza può stare sopra la media a 30 giorni o il minimo in vendita perché il prodotto si usi. */
const TREND_MAX_GAP = 3;

/**
 * La tendenza di un prodotto Cardmarket è credibile per una versione rara (mazzi dei Mondiali, prerelease): c'è, e non sta oltre
 * [TREND_MAX_GAP] volte sopra la media a 30 giorni o il minimo in vendita. Con poche vendite una sola la sposta (Dragonair δ
 * prerelease: tendenza 901 €, media a 30 giorni 270 €, minimo 150 €). [row]: la riga del listino ufficiale.
 */
export function trustedTrend(row) {
  const trend = row?.trend;
  if (!(trend > 0)) return false;
  return [row.avg30, row.low].every((x) => !(x > 0) || trend <= TREND_MAX_GAP * x);
}

/**
 * Prodotti Cardmarket di una sola versione della carta, dalla tabella a mano cardmarket-a-mano.json ([table] = campo
 * «varianti»: id -> [{variante, da, a}]; «da» 0 = nessun prodotto, «a» null = si toglie e basta). Le correzioni di cardmarket.js ("fix") valgono per tutte
 * le versioni con quel prodotto, e qui il prodotto è giusto per la normale: la prerelease di Dark Houndoom ha su TCGdex il
 * prodotto della normale (17,40 €).
 *
 * Una versione timbrata col suo prodotto TCGplayer prezzato resta **senza** prodotto Cardmarket («a»: null), anche quando il suo
 * esiste (decisione del 28 dicembre 2026): ha poche vendite, la tendenza oscilla (Grumpig prerelease 237,60 €, media a 30 giorni
 * 118, minimo 34,90) e l'app la riporta alla Near Mint dividendola ancora. Il prodotto Cardmarket della versione si scrive solo
 * dove TCGplayer non ha un prezzo.
 */
export function manualVariantProducts(cards, table) {
  const changes = [];
  const seen = new Set();
  const key = (id, f) => `${id}|${f?.variante}|${f?.da}`;
  if (!table || typeof table !== "object") return { cards, changes, stale: [] };
  const out = cards.map((c) => {
    const fixes = c?.id && Array.isArray(table[c.id]) ? table[c.id] : null;
    if (!fixes || !Array.isArray(c.vd)) return c;
    const vd = c.vd.map((v) => {
      const fix = fixes.find((f) => f?.variante === variantTag(v) && Number(f.da) === (variantProduct(v) ?? 0));
      if (!fix || !(fix.a === null || Number(fix.a) > 0)) return v;
      seen.add(key(c.id, fix));
      const to = fix.a === null ? null : Number(fix.a);
      changes.push({ id: c.id, variante: fix.variante, from: variantProduct(v), to });
      return withCm(v, to);
    });
    return { ...c, vd };
  });
  const stale = Object.entries(table).flatMap(([id, l]) => (Array.isArray(l) ? l : []).filter((f) => !seen.has(key(id, f))).map((f) => `${id} ${f?.variante}`));
  return { cards: out, changes, stale };
}

/**
 * Versioni in cui TCGdex ha scritto i due prodotti al contrario: nel campo di Cardmarket un numero che esiste solo su
 * TCGplayer e nel campo di TCGplayer uno che esiste solo su Cardmarket, con lo stesso nome (Potion di My First Battle col
 * timbro Squirtle: 524029 «Potion (Squirtle)» è TCGplayer, 742019 «Potion» è Cardmarket).
 */
export function swappedIds(cards, catalog, singles) {
  const changes = [];
  if (!catalog?.p || !singles?.size) return { cards, changes };
  const out = cards.map((c) => {
    let hit = false;
    const vd = (c.vd || []).map((v) => {
      const cm = variantProduct(v);
      const tp = tpOf(v);
      if (!cm || !tp || singles.has(cm) || !catalog.p[cm] || catalog.p[tp] || !singles.has(tp)) return v;
      if (cmCardName(String(catalog.p[cm][0]).replace(/\(.*$/, "")) !== cmCardName(singles.get(tp).name)) return v;
      hit = true;
      changes.push({ id: c.id, cardmarket: tp, tcgplayer: cm });
      return withCm(v, tp).replace(`|tp:${tp}`, `|tp:${cm}`);
    });
    return hit ? { ...c, vd } : c;
  });
  return { cards: out, changes };
}

/** Versioni dello stesso anno che devono dire l'espansione Cardmarket dei mazzi dei Mondiali, e parte che deve essere d'accordo. */
const DECK_MIN_CARDS = 3;
const DECK_SHARE = 0.8;
/**
 * Le versioni dei mazzi dei Mondiali ("stamp:<giocatore>": carte col bordo e il retro diversi, non valide nei tornei) coi
 * prodotti di un'altra stampa. Verifica del 28 dicembre 2026: TCGdex ne collega una ventina, soprattutto di EX Team Rocket
 * Returns, ai prodotti della carta normale (Manectric ex di Jason Klaczynski: 212 € invece di 9 €) o a quelli del mazzo di un
 * altro giocatore, e tre versioni senza timbro ai prodotti di un mazzo.
 *
 * TCGplayer ha un prodotto per giocatore nel gruppo «World Championship Decks» ("Rocket's Admin. - 2006 (Hiroki Yano)"): una
 * versione col timbro di un giocatore passa al suo (stesso numero, nome e giocatore, l'unico; se non c'è resta com'è); una
 * versione senza nessun timbro non tiene un prodotto di quel gruppo. I prezzi TCGplayer seguono il prodotto ([relink]).
 * Cardmarket: il prodotto della carta normale (o un numero che Cardmarket non ha) si toglie se la versione ha il suo prodotto
 * TCGplayer con un prezzo, e vale quel prezzo: il prodotto Cardmarket del mazzo ha pochissime vendite e l'app lo riporta alla
 * Near Mint (Manectric ex 82,78 € contro 9,27 € di vendite; decisione del 28 dicembre 2026). Il prodotto Cardmarket del mazzo si
 * usa solo se TCGplayer non ha un prezzo, se la sua tendenza è credibile ([trustedTrend], [guide] = prodotto -> riga del listino)
 * e se si riconosce: l'espansione dei mazzi di quell'anno (quella dei prodotti delle altre versioni dello stesso anno) ha un solo
 * prodotto della stessa carta (idMetacard), e TCGplayer ha quella carta in un solo mazzo dell'anno. Se no resta com'è.
 */
export function worldsLinks(cards, catalog, singles = null, guide = null) {
  const changes = [];
  const rate = Number(catalog?.usdEur);
  if (!(rate > 0) || !catalog?.p || !catalog?.g) return { cards, changes };
  const groups = new Set(Object.entries(catalog.g).filter(([, g]) => g?.[0] === "World Championship Decks").map(([id]) => Number(id)));
  const numKey = (n) => cardNumber(String(n ?? "").split("/")[0]);
  const total = (n) => Number(/\/(\d+)$/.exec(String(n ?? ""))?.[1]) || null;
  const decks = new Map(); // prodotto -> { player, year }
  const byKey = new Map(); // "numero|nome" -> prodotti
  for (const [id, row] of Object.entries(catalog.p)) {
    const [name, group, number, eur] = row;
    if (!groups.has(Number(group)) || typeof name !== "string") continue;
    const m = /^(.*?)\s+-\s+(\d{4})\s+\(([^)]+)\)\s*$/.exec(name);
    decks.set(Number(id), m ? { player: playerKey(m[3]), year: m[2] } : { player: null, year: null });
    if (!m) continue;
    const f = fillName(m[1], number);
    if (f.other) continue;
    const k = `${numKey(number)}|${f.key}`;
    byKey.set(k, [...(byKey.get(k) ?? []), { id: Number(id), eur: typeof eur === "number" && eur > 0 ? eur : null, player: playerKey(m[3]), year: m[2], total: total(number) }]);
  }
  const players = new Set([...decks.values()].map((d) => d.player).filter(Boolean));
  const playerOf = (v) => [...v.matchAll(/\|stamp:([^|]+)/g)].map((m) => playerKey(m[1])).find((x) => players.has(x)) ?? null;
  const candidates = (c) => (byKey.get(`${numKey(c.localId)}|${fillName(c.name, c.localId).key}`) ?? []).filter((x) => !c.of || !x.total || x.total === c.of);
  const rightOf = (c, player) => {
    const list = candidates(c).filter((x) => x.player === player);
    return list.length === 1 ? list[0] : null;
  };
  const rootsOf = (c) => [c.cm, c.cm2].filter((x) => x > 0);
  // Espansione Cardmarket dei mazzi di ogni anno, e prodotti già di qualche versione.
  const byYear = new Map();
  const used = new Set();
  for (const c of cards) {
    for (const v of c.vd || []) {
      const p = variantProduct(v);
      if (!p) continue;
      used.add(p);
      const player = playerOf(v);
      const right = player && singles?.has(p) && !rootsOf(c).includes(p) ? rightOf(c, player) : null;
      if (!right) continue;
      const m = byYear.get(right.year) ?? new Map();
      byYear.set(right.year, m.set(singles.get(p).idExpansion, (m.get(singles.get(p).idExpansion) ?? 0) + 1));
    }
  }
  const yearExpansion = (year) => {
    const m = byYear.get(year) ?? new Map();
    const n = [...m.values()].reduce((a, b) => a + b, 0);
    const [exp, top] = [...m].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    return top >= DECK_MIN_CARDS && top >= DECK_SHARE * n ? exp : null;
  };
  const deckProduct = (c, right) => {
    const exp = singles ? yearExpansion(right.year) : null;
    const meta = singles?.get(rootsOf(c)[0])?.idMetacard;
    if (exp === null || !meta || candidates(c).filter((x) => x.year === right.year).length !== 1) return null;
    const list = [...singles].filter(([, p]) => p.idExpansion === exp && p.idMetacard === meta);
    return list.length === 1 && !used.has(list[0][0]) && trustedTrend(guide?.get(list[0][0])) ? list[0][0] : null;
  };
  const out = cards.map((c) => {
    if (!c?.name || !c.localId || !Array.isArray(c.vd)) return c;
    let next = c;
    c.vd.forEach((v, i) => {
      const tp = tpOf(v);
      const cm = variantProduct(v);
      const player = playerOf(v);
      if (!player) {
        if (!tp || !decks.has(tp) || v.includes("|stamp:")) return;
        next = relink(next, (_, j) => j === i, null, rate);
        changes.push({ id: c.id, variante: variantTag(v), from: tp, to: null, cmFrom: cm, cmTo: cm });
        return;
      }
      const right = rightOf(c, player);
      // Senza il suo prodotto su TCGplayer il collegamento resta com'è: senza, l'app userebbe per i gradati e il grafico quello
      // della carta normale (tcgplayerIdOf), più lontano ancora. Una versione senza prodotto non ne riceve uno: sarebbe il
      // primo della carta, e lo prenderebbero le versioni semplici che non ne hanno (ex7-84).
      const wrongTp = tp !== null && right !== null && decks.get(tp)?.player !== player;
      const foreignCm = cm !== null && right !== null && (rootsOf(c).includes(cm) || (!!singles?.size && !singles.has(cm)));
      const deck = foreignCm && !(right.eur > 0) ? deckProduct(c, right) : null;
      const wrongCm = foreignCm && (right.eur > 0 || deck !== null);
      if (!wrongTp && !wrongCm) return;
      if (wrongTp) next = relink(next, (_, j) => j === i, right, rate);
      const vd = [...next.vd];
      const cmTo = wrongCm ? deck : cm;
      if (wrongCm) vd[i] = withCm(vd[i], cmTo);
      next = { ...next, vd };
      changes.push({ id: c.id, variante: variantTag(v), from: tp, to: wrongTp ? right.id : tp, cmFrom: cm, cmTo });
    });
    return next;
  });
  return { cards: out, changes };
}

/**
 * Il file dei prezzi.
 * @param {object[]} cards carte TCGdex compatte del catalogo inglese (tcgdex-scan.js)
 * @param {{priceGuides: object[], createdAt?: string}} guide listino Cardmarket
 * @param {object[]} [jaCards] carte compatte del catalogo giapponese
 */
export function buildCmPrices(cards, guide, jaCards = [], { today = Math.floor(Date.now() / 86_400_000), tcgplayer = null, own = null, manual = null, asia = null, singles = null, asiaManual = null, manualVariants = null, previousJa = null } = {}) {
  cards = applyOwnProducts(cards, own);
  // Versioni coi due prodotti (Cardmarket e TCGplayer) scritti al contrario.
  const swapped = swappedIds(cards, tcgplayer, singles);
  cards = swapped.cards;
  // Collegamenti TCGplayer delle sottoserie con le lettere (Trainer Gallery, Radiant Collection) al prodotto giusto.
  const gallery = tcgplayer ? galleryLinks(cards, tcgplayer) : { cards, changes: [] };
  cards = gallery.cards;
  // Gli altri collegamenti TCGplayer sbagliati di TCGdex, dalla tabella a mano (tcgplayer-a-mano.json).
  const handFixed = tcgplayer ? manualLinks(cards, manual, tcgplayer) : { cards, changes: [], stale: [] };
  cards = handFixed.cards;
  // Versioni dei mazzi dei Mondiali collegate alla carta normale o al mazzo di un altro giocatore.
  const worldsFixed = tcgplayer ? worldsLinks(cards, tcgplayer, singles, new Map((guide.priceGuides || []).map((g) => [Number(g.idProduct), g]))) : { cards, changes: [] };
  cards = worldsFixed.cards;
  // Prodotti Cardmarket di una versione sola, dalla tabella a mano (cardmarket-a-mano.json, «varianti»).
  const variantFixed = manualVariantProducts(cards, manualVariants);
  cards = variantFixed.cards;
  // Prodotti Cardmarket sbagliati delle carte giapponesi (asia-prodotti.js).
  const jaFixed = correctJaProducts(jaCards, { asia, singles, manual: asiaManual, previous: previousJa });
  jaCards = jaFixed.cards;
  // Carte inglesi senza nessuna fonte: prezzi dal catalogo TCGplayer, scritti come quelli di TCGdex (tcgplayerFill).
  const filled = tcgplayer ? tcgplayerFill(cards, tcgplayer) : new Map();
  if (filled.size > 0) cards = cards.map((c) => (filled.has(c.id) ? { ...c, tp: true, tpp: filled.get(c.id).block } : c));
  // Carte di una finitura sola coi prezzi TCGplayer dell'altra (sameFinish).
  let finishes = 0;
  cards = cards.map((c) => {
    const x = sameFinish(c);
    if (x !== c) finishes++;
    return x;
  });
  // Versioni dei mazzi dei Mondiali senza prezzi: quelli di TCGplayer (worldsFill).
  const worlds = tcgplayer ? worldsFill(cards, tcgplayer) : new Map();
  if (worlds.size > 0) {
    cards = cards.map((c) => {
      const m = worlds.get(c.id);
      if (!m) return c;
      const vt = (c.vd || []).map((_, i) => m.get(i) ?? c.vt?.[i] ?? null);
      return { ...c, vt };
    });
  }
  // Versioni timbrate senza nessun prodotto, col loro di TCGplayer (tabella a mano, righe con «da»: 0).
  const linked = missingLinks(cards, manual, tcgplayer);
  cards = linked.cards;
  // Reverse dalla regola B (reverse-catalogo.js): lettera "b" sulle carte dei set dell'elenco per cui la regola dice reverse,
  // "u" su quelle senza i dati per decidere.
  const reverseB = ruleBCards(cards);
  const ruleLetter = (c) => (reverseB.ids.has(c.id) ? "b" : reverseB.unknown.has(c.id) ? "u" : "");
  if (reverseB.ids.size + reverseB.unknown.size > 0) {
    cards = cards.map((c) => (ruleLetter(c) ? { ...c, fl: `${typeof c.fl === "string" ? c.fl : ""}${ruleLetter(c)}` } : c));
  }
  const used = new Set();
  let skipped = 0;
  // Tabella dei prezzi TCGplayer: ogni blocco diverso una volta sola (carta e varianti dello stesso prodotto hanno lo stesso).
  const t = [];
  const blockIndex = new Map();
  const ref = (block) => {
    const text = tcgBlock(block);
    let i = blockIndex.get(text);
    if (i === undefined) {
      i = t.length;
      t.push(text);
      blockIndex.set(text, i);
    }
    return i;
  };
  // Lettura più vecchia tra le carte senza nessuna fonte di prezzo (vedi "ck" in cima).
  let oldest = Infinity;
  let noSource = 0;
  /** Le righe di [list]: senza prezzi TCGplayer in [plain] (le leggono anche le app vecchie), con i prezzi in [withTcg]. */
  function lines(list, variants) {
    const plain = {};
    const withTcg = {};
    for (const card of list) {
      const line = cardLine(card, { variants, ref });
      if (line === null) {
        skipped++;
        continue;
      }
      if (noPriceSource(card)) {
        noSource++;
        oldest = Math.min(oldest, Number(card.ck) || 0);
      }
      // Carta giapponese: le varianti (e i loro prezzi TCGplayer) non si scrivono, conta solo il blocco della carta.
      (line.includes("|t:") ? withTcg : plain)[card.id] = line;
      for (const x of [card.cm, card.cm2]) if (x) used.add(Number(x));
      if (variants) for (const v of card.vd) {
        const p = variantProduct(v);
        if (p) used.add(p);
      }
    }
    return [plain, withTcg];
  }
  const [c, ct] = lines(cards, true);
  const [j, jt] = lines(jaCards, false);
  // Una carta giapponese con lo stesso id di una inglese è un'altra carta (la numerazione dei set giapponesi è un'altra: Neo
  // Destiny 100-113): niente prodotto né varianti dell'inglese, vale la sua riga come per le altre.
  const p = {};
  for (const row of guide.priceGuides || []) {
    const id = Number(row.idProduct);
    if (!used.has(id)) continue;
    if (!FIELDS.some((f) => typeof row[f] === "number")) continue;
    const values = FIELDS.map((f) => (typeof row[f] === "number" && row[f] > 0 ? row[f] : 0));
    while (values.length > 0 && values[values.length - 1] === 0) values.pop();
    p[id] = values;
  }
  return {
    out: {
      v: 1, updated: new Date().toISOString(), guide: guide.createdAt ?? null, ck: Number.isFinite(oldest) ? oldest : today,
      // Con almeno una carta dei set della regola B valutata; quelle senza dati hanno la lettera "u".
      ...(reverseB.evaluated > 0 ? { rb: reverseB.evaluated } : {}),
      c, j, p, ct, jt, t,
    },
    stats: {
      noSource,
      cards: Object.keys(c).length + Object.keys(ct).length,
      ja: Object.keys(j).length + Object.keys(jt).length,
      tcg: Object.keys(ct).length,
      jaTcg: Object.keys(jt).length,
      blocks: t.length,
      filled: filled.size,
      gallery: new Set(gallery.changes.map((x) => x.id)).size,
      manual: handFixed.changes.length + linked.changes.length,
      worldsLinks: worldsFixed.changes.length,
      variants: variantFixed.changes.length + swapped.changes.length,
      jaFixed: jaFixed.changes.length,
      worlds: [...worlds.values()].reduce((n, m) => n + m.size, 0),
      finishes,
      skipped,
      products: used.size,
      priced: Object.keys(p).length,
    },
    // Reverse dalla regola B (reverse-catalogo.js), per il registro.
    reverseB: { cards: reverseB.ids.size, evaluated: reverseB.evaluated, missing: reverseB.missing, sets: RULE_B_SETS.size },
    // Correzioni della tabella a mano che TCGdex non ha più da correggere (per il registro).
    manualStale: [...handFixed.stale, ...linked.stale],
    // Righe con «da»: 0 il cui prodotto oggi non ha un prezzo nel catalogo TCGplayer: la versione resta come la dà TCGdex.
    manualUnpriced: linked.unpriced,
    variantStale: variantFixed.stale,
    // Le correzioni una per una, e le righe del registro delle carte giapponesi.
    changes: { worlds: worldsFixed.changes, variants: variantFixed.changes, swapped: swapped.changes, gallery: gallery.changes, manual: handFixed.changes, linked: linked.changes, ja: jaFixed.changes },
    jaLog: jaFixed.log,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cacheFile, outFile = "cm-prezzi.json", jaFile, guideFile] = process.argv.slice(2);
  const cards = Object.values(JSON.parse(await fs.readFile(cacheFile, "utf8")));
  const jaCards = jaFile ? Object.values(JSON.parse(await fs.readFile(jaFile, "utf8").catch(() => "{}"))) : [];
  const guide = guideFile
    ? JSON.parse(await fs.readFile(guideFile, "utf8"))
    : await readGuide(6);
  // Catalogo TCGplayer del job (tcgplayer-all.js), se c'è: dà un prezzo alle carte che TCGdex lascia senza fonte.
  const { tcgplayer, warning: tcgplayerWarning, fatal: tcgplayerBroken } = await loadTcgplayer(process.env.TCGPLAYER_JSON);
  if (tcgplayerWarning) console.log(tcgplayerWarning);
  if (tcgplayerBroken) process.exit(1);
  // Correzioni Cardmarket del job (cardmarket.js), se ci sono: i prodotti giusti della sola carta ("own").
  const own = process.env.CARDMARKET_JSON ? JSON.parse(await fs.readFile(process.env.CARDMARKET_JSON, "utf8").catch(() => "{}"))?.own ?? null : null;
  // Collegamenti TCGplayer sbagliati di TCGdex scritti a mano (sempre nel repo del job). Un file scritto male non ferma
  // il giro: si va avanti senza la tabella, con una riga «!» nel registro.
  let manual = null;
  try {
    manual = JSON.parse(await fs.readFile(MANUAL_TCGPLAYER_PATH, "utf8").catch(() => "{}"))?.carte ?? null;
  } catch (e) {
    console.log(`! tcgplayer-a-mano.json non leggibile (${e.message}): collegamenti TCGplayer a mano non applicati`);
  }
  // Prodotti Cardmarket di una versione sola (cardmarket-a-mano.json, «varianti»).
  let manualVariants = null;
  try {
    manualVariants = JSON.parse(await fs.readFile(MANUAL_CARDMARKET_PATH, "utf8").catch(() => "{}"))?.varianti ?? null;
  } catch (e) {
    console.log(`! cardmarket-a-mano.json non leggibile (${e.message}): prodotti Cardmarket delle versioni a mano non applicati`);
  }
  // Per i prodotti sbagliati delle carte giapponesi e dei mazzi dei Mondiali: il catalogo asiatico pubblicato (ASIA_JSON: un file
  // sul disco) e il catalogo ufficiale dei prodotti Cardmarket. Senza uno dei due le carte giapponesi tengono i prodotti
  // pubblicati ieri (previousJaProducts), con una riga «!»: mai quelli sbagliati di TCGdex.
  const missing = [];
  const load = async (what, read) => {
    try {
      return await read();
    } catch (e) {
      missing.push(`${what} (${String(e?.message ?? e).slice(0, 80)})`);
      return null;
    }
  };
  const published = async (path) => {
    const res = await fetchRetry(`${DATI}/${path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  const asia = await load("catalogo asiatico", async () => {
    const x = process.env.ASIA_JSON ? JSON.parse(await fs.readFile(process.env.ASIA_JSON, "utf8")) : await published("carte/v1/asia.json");
    if (!x?.sets || !x?.cards) throw new Error("senza carte");
    return x;
  });
  const singles = await load("catalogo dei prodotti Cardmarket", async () => {
    const x = await readSingles();
    if (x.size === 0) throw new Error("vuoto");
    return x;
  });
  let previousJa = null;
  if (missing.length > 0) {
    try {
      previousJa = previousJaProducts(await published("prezzi/v1/cm-prezzi.json"));
      if (previousJa.size === 0) throw new Error("senza carte giapponesi");
      console.log(`! non letto: ${missing.join(", ")}: le carte giapponesi tengono i prodotti Cardmarket pubblicati ieri`);
    } catch (e) {
      // Nemmeno il file di ieri: come per il catalogo TCGplayer rovinato, meglio il file di ieri che i prodotti sbagliati.
      console.log(`! non letto: ${missing.join(", ")}, e nemmeno il cm-prezzi.json di ieri (${String(e?.message ?? e).slice(0, 80)}): cm-prezzi.json NON pubblicato, resta quello di ieri`);
      process.exit(1);
    }
  }
  const { manual: asiaManual, warning: asiaWarning } = await loadManualAsia();
  if (asiaWarning) console.log(asiaWarning);
  const { out, stats, reverseB, manualStale, manualUnpriced, variantStale, changes, jaLog } = buildCmPrices(cards, guide, jaCards, { tcgplayer, own, manual, asia, singles, asiaManual, manualVariants, previousJa });
  for (const x of changes.ja) if (x.rule !== "set di un'altra edizione" && x.rule !== "prodotto pubblicato ieri") console.log(`${x.id} (ja): ${x.from ?? "nessuno"} -> ${x.to} "${singles?.get(x.to)?.name ?? ""}" (${x.rule})`);
  for (const x of changes.worlds) console.log(`${x.id} ${x.variante}: TCGplayer ${x.from ?? "nessuno"} -> ${x.to ?? "nessuno"}${x.cmFrom !== x.cmTo ? `, Cardmarket ${x.cmFrom} -> ${x.cmTo ?? "nessuno"}` : ""} (mazzi dei Mondiali)`);
  for (const x of changes.linked) console.log(`${x.id} ${x.variante}: TCGplayer nessuno -> ${x.to} (${x.usd} $, versione timbrata)`);
  console.log(jaLog.join("\n"));
  const text = JSON.stringify(out);
  await fs.writeFile(outFile, text);
  console.log(
    `prezzi Cardmarket: ${stats.cards} carte inglesi e ${stats.ja} giapponesi (${stats.skipped} escluse), ` +
      `${stats.tcg} inglesi e ${stats.jaTcg} giapponesi con i prezzi TCGplayer (${stats.blocks} blocchi), ` +
      `${stats.filled} col prezzo dal catalogo TCGplayer, ${stats.gallery} col prodotto TCGplayer della sottoserie (Trainer Gallery, Radiant Collection), ${stats.manual} collegamenti TCGplayer corretti a mano (tcgplayer-a-mano.json), ${stats.worldsLinks} versioni dei mazzi dei Mondiali col prodotto di un'altra stampa, ${stats.variants} prodotti Cardmarket di una versione sola, ${stats.jaFixed} prodotti giapponesi corretti, ${stats.worlds} versioni dei mazzi dei Mondiali, ${stats.finishes} con la finitura di TCGdex, ${stats.noSource} senza fonte di prezzo (lette da ${Math.floor(Date.now() / 86_400_000) - out.ck} giorni al più), ` +
      `${stats.priced} prodotti nel listino su ${stats.products}, ` +
      `${(text.length / 1e6).toFixed(1)} MB, listino del ${out.guide}`,
  );
  if (manualStale.length > 0) {
    console.log(`! tcgplayer-a-mano.json: ${manualStale.length} correzioni che TCGdex non ha più da fare (da togliere dalla tabella): ${manualStale.join(", ")}`);
  }
  if (manualUnpriced.length > 0) {
    console.log(`! tcgplayer-a-mano.json: ${manualUnpriced.length} versioni timbrate senza prezzo oggi nel catalogo TCGplayer, lasciate come le dà TCGdex: ${manualUnpriced.join(", ")}`);
  }
  if (variantStale.length > 0) {
    console.log(`! cardmarket-a-mano.json: ${variantStale.length} «varianti» che TCGdex non ha più da correggere (da togliere dalla tabella): ${variantStale.join(", ")}`);
  }
  console.log(
    `reverse dalla regola B: ${reverseB.cards} carte su ${reverseB.evaluated} in ${reverseB.sets} set (${reverseB.missing} senza dati)` +
      (out.rb === undefined ? " — rb non scritto: l'app resta alla reverse dai prezzi" : reverseB.missing > 0 ? ` — per le ${reverseB.missing} senza dati (lettera u) l'app resta alla reverse dai prezzi` : ""),
  );
}
