// Prodotti Cardmarket sbagliati delle carte asiatiche (verifica del 28 dicembre 2026, lo stesso errore delle Gold Star per
// un'altra strada). Per una carta giapponese l'app usa il prodotto che dà TCGdex (file cm-prezzi.json, righe "j") prima di
// quello che CardTrader collega alla stessa carta (asia.json), e TCGdex a volte sbaglia: tutto il set M6a col prodotto di
// un'altra edizione, carte vicine scambiate, carte di un set col prodotto di una promo omonima.
//
//   - correctJaProducts: le carte del catalogo giapponese di TCGdex, prima di scriverle nel file dei prezzi (cm-prezzi.js);
//   - correctAsia: le righe del catalogo asiatico asia.json (asia.js il lunedì, asia-vuoti.js ogni notte): prodotti che
//     CardTrader ha scambiato tra carte dello stesso set e nomi sbagliati della tabella a mano.
//
// Regola di fondo: meglio nessun cambio che un prodotto sbagliato. Ogni regola vuole la prova del catalogo ufficiale dei
// prodotti Cardmarket (nome ed espansione), mai dei prezzi; quello che resta diverso senza una prova si scrive nel registro.
import fs from "node:fs/promises";
import { fetchRetry } from "./rete.js";

const CM_SINGLES = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json";

/** La tabella a mano delle carte asiatiche: «prodotti» e «nomi». */
export const MANUAL_ASIA_PATH = new URL("../dati/asia-a-mano.json", import.meta.url);

/** Carte di un set che servono per riconoscerne l'espansione Cardmarket, e parte del set che deve starci. */
const MIN_SET_CARDS = 20;
const SET_SHARE = 0.8;

/** Nome di una carta per il confronto con Cardmarket: "Karen's Umbreon [Paralyzing Glare | Gouge]" -> "karen s umbreon". */
export function cmCardName(s) {
  return String(s ?? "")
    .replace(/\[.*$/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Il catalogo ufficiale Cardmarket delle carte Pokémon: prodotto -> { name, idExpansion, idMetacard }. */
export function singlesMap(products) {
  return new Map((products || []).map((p) => [Number(p.idProduct), { name: p.name, idExpansion: p.idExpansion, idMetacard: p.idMetacard }]));
}

/** Lo stesso, scaricato. */
export async function readSingles() {
  const res = await fetchRetry(CM_SINGLES);
  if (!res.ok) throw new Error(`${CM_SINGLES}: HTTP ${res.status}`);
  return singlesMap((await res.json()).products);
}

/** Legge la tabella a mano; se manca o è scritta male si va avanti senza, con una riga «!» per il registro. */
export async function loadManualAsia(file = MANUAL_ASIA_PATH, read = (f) => fs.readFile(f, "utf8")) {
  const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  try {
    const t = JSON.parse(await read(file));
    const okProducts = isObject(t?.prodotti) && Object.values(t.prodotti).every((l) => Array.isArray(l) && l.every((x) => Number(x?.da) >= 0 && Number(x?.a) > 0));
    const okNames = isObject(t?.nomi) && Object.values(t.nomi).every((m) => isObject(m) && Object.values(m).every((x) => x?.da && x?.a));
    if (!okProducts || !okNames) throw new Error("righe scritte male");
    return { manual: t, warning: null };
  } catch (e) {
    return { manual: null, warning: `! asia-a-mano.json non letta (${String(e?.message ?? e).slice(0, 80)}): carte asiatiche a mano non corrette` };
  }
}

/**
 * Prodotti scambiati tra carte della stessa espansione CardTrader (CSV2C: Skeledirge ex 021 col prodotto di Paldean Tauros
 * 022 e viceversa; quattro carte in giro tra 057 e 060). Solo quando le carte sbagliate si scambiano i prodotti tra loro in
 * un giro chiuso: ognuna ha un prodotto col nome di un'altra e il suo, unico, ce l'ha una di loro. I nomi diversi per
 * traduzione ("Lightning Energy" e "Basic Lightning Energy") non chiudono nessun giro e restano come sono.
 * [rows]: righe di asia.json, col prodotto nella colonna 5. @returns {{num: string, name: string, from: number, to: number}[]}
 */
export function swappedRows(rows, singles) {
  const bad = rows.filter((r) => singles.has(r[5]) && cmCardName(singles.get(r[5]).name) !== cmCardName(r[1]));
  const holders = new Map();
  for (const r of bad) {
    const n = cmCardName(singles.get(r[5]).name);
    holders.set(n, [...(holders.get(n) ?? []), r]);
  }
  const wanted = new Map();
  for (const r of bad) wanted.set(cmCardName(r[1]), (wanted.get(cmCardName(r[1])) ?? 0) + 1);
  // Chi ha il prodotto di questa carta: uno solo, e nessun'altra carta sbagliata con lo stesso nome.
  const next = (r) => {
    const h = holders.get(cmCardName(r[1])) ?? [];
    return h.length === 1 && wanted.get(cmCardName(r[1])) === 1 ? h[0] : null;
  };
  const out = [];
  for (const r of bad) {
    const seen = new Set();
    let x = r;
    while (x && !seen.has(x)) {
      seen.add(x);
      x = next(x);
    }
    if (x === r) out.push({ num: r[0], name: r[1], from: r[5], to: next(r)[5] });
  }
  return out;
}

/**
 * Corregge nel catalogo asiatico [data] (asia.json) i prodotti scambiati ([swappedRows]) e i nomi della tabella a mano.
 * Va chiamata prima di cardmarketPrices, che scrive tendenza e media del prodotto. Restituisce le righe del registro.
 */
export function correctAsia(data, singles, manual = null) {
  const log = [];
  if (singles?.size) {
    for (const [code, rows] of Object.entries(data.cards ?? {})) {
      const changes = swappedRows(rows, singles);
      for (const x of changes) {
        const r = rows.find((y) => y[0] === x.num);
        r[5] = x.to;
        // Tendenza e media erano del prodotto sbagliato: le riscrive cardmarketPrices.
        if (r.length > 6) r[6] = null;
        if (r.length > 7) r[7] = null;
        log.push(`prodotto scambiato su CardTrader: ${code} ${x.num} ${x.name}: ${x.from} "${singles.get(x.from).name}" -> ${x.to} "${singles.get(x.to).name}"`);
      }
    }
  }
  for (const [code, names] of Object.entries(manual?.nomi ?? {})) {
    for (const [num, fix] of Object.entries(names)) {
      const r = (data.cards?.[code] ?? []).find((x) => x[0] === num);
      const sets = Object.entries(data.sets ?? {}).filter(([, c]) => c === code).map(([k]) => k.split("@")[0]);
      let done = false;
      if (r?.[1] === fix.da) {
        r[1] = fix.a;
        done = true;
      }
      const short = num.replace(/^0+(?=\d)/, "").toLowerCase();
      for (const id of sets) {
        if (data.en?.[id]?.[short] !== fix.da) continue;
        data.en[id][short] = fix.a;
        done = true;
      }
      // Già corretto da un giro prima (asia-vuoti.js parte dal file pubblicato): niente da dire.
      if (done) log.push(`nome a mano: ${code} ${num} ${fix.da} -> ${fix.a}`);
      else if (r && r[1] !== fix.a) log.push(`! asia-a-mano.json: nome di ${code} ${num} non corretto (ora è "${r[1]}": la riga si può togliere)`);
    }
  }
  return log;
}

/** I prodotti Cardmarket delle carte giapponesi di un cm-prezzi.json già pubblicato (righe "j" e "jt"): id -> prodotti, come in cardLine. */
export function previousJaProducts(file) {
  const out = new Map();
  for (const [id, line] of Object.entries({ ...file?.j, ...file?.jt })) {
    const ids = String(line).split(";")[0].split("|")[0].split(",").map(Number).filter((x) => x > 0);
    if (ids.length > 0) out.set(id, ids);
  }
  return out;
}

/** La riga di asia.json di una carta giapponese di TCGdex: stesso set e stesso numero, o null. */
function asiaRow(index, asia, id, set, localId) {
  const code = asia?.sets?.[`${set}@ja`] ?? asia?.sets?.[set];
  if (!code) return null;
  if (!index.has(code)) index.set(code, new Map((asia.cards?.[code] ?? []).map((r) => [String(r[0]), r])));
  const num = String(localId ?? "") || String(id).slice(String(set).length + 1);
  return index.get(code).get(num) ?? null;
}

/**
 * I prodotti Cardmarket sbagliati di TCGdex delle carte giapponesi, corretti con quello che CardTrader collega alla stessa
 * carta (set e numero, asia.json). Le regole, tutte sul catalogo ufficiale Cardmarket ([singles]):
 *
 *  1. **set di un'altra edizione**: le carte di un set hanno su TCGdex i prodotti di un'espansione Cardmarket e su
 *     CardTrader (espansione giapponese) quelli di un'altra, per quasi tutto il set e con gli stessi nomi: vale quella di
 *     CardTrader. M6a «30th Celebration»: 173 carte con l'espansione 6603 invece della 6602.
 *  2. **prodotto fuori dal set**: quasi tutte le carte del set stanno in un'espansione, questa no, e il prodotto di CardTrader
 *     sì, col nome della carta. SV9a: Yanma, Misty's Psyduck e Rotom col prodotto delle promo SV-P (5212 invece di 6037).
 *  3. **carte scambiate**: il prodotto di TCGdex ha il nome di un'altra carta e quello di CardTrader il nome di questa. Il nome
 *     lo deve dire anche TCGdex: il nome giapponese della carta, che nelle altre carte (dove TCGdex e CardTrader concordano)
 *     è sempre lo stesso nome inglese ("コクーン" = Kakuna). Così non si segue CardTrader quando a sbagliare è lui (SV9-008).
 *
 * Quelle che restano diverse (due stampe omonime della stessa carta, SV1a-027 e 028) tengono il prodotto di TCGdex. La
 * tabella a mano ([manual].prodotti) vale per ultima, sul prodotto che dà TCGdex.
 *
 * Senza asia o senza singles le regole non si possono applicare: con [previous] ([previousJaProducts]) le carte tengono il
 * prodotto pubblicato ieri, già corretto. Una carta che ieri non ne aveva prende quello di TCGdex.
 * @returns {{cards: object[], changes: {id: string, from: number|null, to: number, rule: string}[], log: string[]}}
 */
export function correctJaProducts(cards, { asia = null, singles = null, manual = null, previous = null } = {}) {
  const changes = [];
  const log = [];
  const name = (id) => cmCardName(singles?.get(id)?.name);
  const exp = (id) => singles?.get(id)?.idExpansion ?? null;
  const to = new Map();
  if (asia && singles?.size) {
    const index = new Map();
    const rows = new Map();
    const names = new Map(); // nome giapponese -> nomi inglesi, dalle carte in cui le due fonti concordano
    const sets = new Map(); // set -> { n: carte col prodotto, by: espansione -> carte, pairs: "E1>E2" -> carte }
    for (const c of cards) {
      if (!(c.cm > 0)) continue;
      const s = sets.get(c.set) ?? { n: 0, by: new Map(), both: 0, pairs: new Map() };
      sets.set(c.set, s);
      s.n++;
      s.by.set(exp(c.cm), (s.by.get(exp(c.cm)) ?? 0) + 1);
      const r = asiaRow(index, asia, c.id, c.set, c.localId);
      if (!r || !(r[5] > 0)) continue;
      rows.set(c.id, r);
      s.both++;
      if (r[5] === c.cm) {
        if (c.name && name(c.cm) && name(c.cm) === cmCardName(r[1])) {
          if (!names.has(c.name)) names.set(c.name, new Set());
          names.get(c.name).add(name(c.cm));
        }
      } else if (exp(c.cm) !== exp(r[5]) && name(c.cm) && name(c.cm) === name(r[5])) {
        const k = `${exp(c.cm)}>${exp(r[5])}`;
        s.pairs.set(k, (s.pairs.get(k) ?? 0) + 1);
      }
    }
    const kept = [];
    for (const c of cards) {
      const r = rows.get(c.id);
      if (!r || r[5] === c.cm || !singles.has(c.cm) || !singles.has(r[5])) continue;
      const s = sets.get(c.set);
      const right = r[5];
      const own = cmCardName(r[1]);
      const known = names.get(c.name);
      const pair = s.pairs.get(`${exp(c.cm)}>${exp(right)}`) ?? 0;
      const [home, inHome] = [...s.by].sort((a, b) => b[1] - a[1])[0];
      let rule = null;
      if (pair >= MIN_SET_CARDS && pair >= SET_SHARE * s.both && name(c.cm) === name(right)) rule = "set di un'altra edizione";
      else if (
        home !== null && inHome >= MIN_SET_CARDS && inHome >= SET_SHARE * s.n &&
        exp(c.cm) !== home && exp(right) === home && name(right) === own && (!known || known.has(own))
      ) rule = "prodotto fuori dal set";
      else if (name(c.cm) !== own && name(right) === own && known?.has(own) && !known.has(name(c.cm))) rule = "carta scambiata";
      if (rule) to.set(c.id, { right, rule });
      else kept.push(`${c.id} (TCGdex ${c.cm}, CardTrader ${right})`);
    }
    // Quelle della tabella a mano sono decise lì.
    const open = kept.filter((x) => !manual?.prodotti?.[x.split(" ")[0]]);
    if (open.length > 0) log.push(`prodotti giapponesi diversi tra TCGdex e CardTrader senza una prova, lasciati a TCGdex: ${open.join(", ")}`);
  }
  const useYesterday = previous?.size > 0 && !(asia && singles?.size);
  const table = manual?.prodotti ?? {};
  const seen = new Set();
  const out = cards.map((c) => {
    const hand = (table[c.id] ?? []).find((x) => Number(x.da) === (c.cm || 0));
    if (hand) seen.add(c.id);
    if (!hand && useYesterday && previous.has(c.id)) {
      const ids = previous.get(c.id);
      const cm = ids.at(-1);
      if (cm === c.cm) return c;
      changes.push({ id: c.id, from: c.cm ?? null, to: cm, rule: "prodotto pubblicato ieri" });
      const { cm2: _, ...rest } = c;
      return { ...rest, cm, ...(ids.length > 1 ? { cm2: ids[0] } : {}) };
    }
    const fix = hand ? { right: Number(hand.a), rule: "a mano" } : to.get(c.id);
    if (!fix || fix.right === c.cm) return c;
    changes.push({ id: c.id, from: c.cm ?? null, to: fix.right, rule: fix.rule });
    const next = { ...c, cm: fix.right };
    delete next.cm2;
    return next;
  });
  if (cards.length > 0) {
    const stale = Object.keys(table).filter((id) => !seen.has(id));
    if (stale.length > 0) log.push(`! asia-a-mano.json: ${stale.length} prodotti che TCGdex non ha più da correggere (da togliere dalla tabella): ${stale.join(", ")}`);
  }
  const count = new Map();
  for (const x of changes) count.set(x.rule, (count.get(x.rule) ?? 0) + 1);
  log.push(`prodotti Cardmarket giapponesi corretti: ${changes.length}${changes.length ? ` (${[...count].map(([r, n]) => `${r} ${n}`).join(", ")})` : ""}`);
  return { cards: out, changes, log };
}
