// Stampe dei giochi CardTrader nei titoli eBay (10 novembre 2026). In One Piece, Dragon Ball, Lorcana e Yu-Gi-Oh! più stampe
// hanno lo stesso nome e lo stesso numero (carta base, Alternate Art, Manga, SP, Serial, Pre-Release, premi dei tornei; in
// Yu-Gi-Oh! le rarità e le ristampe): la ricerca eBay è la stessa per tutte e prima avevano tutte lo stesso prezzo ("Shanks
// OP01-120 Limited Serial Numbered", 15.899 € su CardTrader, aveva 7,99 € su 37 inserzioni: quelle della carta base).
//
// Regola: ogni stampa ha i suoi contrassegni, letti dalla versione CardTrader (campo `v`) e dalla rarità (`r`) con la stessa
// tabella con cui si leggono i titoli ([MARKERS], con le parole italiane in cui eBay traduce i titoli: "Arte Alternativa",
// "Serializzato", "Tappetino"). Un titolo vale per una stampa solo se dice gli stessi contrassegni: la stampa speciale accetta
// solo i titoli con le sue parole, la carta base scarta i titoli che ne hanno. Meglio nessun prezzo che quello di un'altra
// stampa: una versione che la tabella non sa leggere ("Dash Pack", "Dragon Ball Pattern") non prende nessun titolo.

import { norm, compact } from "../../supabase/functions/variant-photo/rules.js";
import { hasWord, words as nameWords } from "./somiglianza.js";

/**
 * Numero come lo scrive chi vende: senza le lettere che CardTrader aggiunge per la stampa ("OP07-051a" Alternate Art,
 * "RP01-096sec" Secret Rare, "E-128g" Gold, "P-037-foil"). Con le lettere la ricerca eBay non trovava nulla.
 */
export const baseNumber = (num) => {
  const n = String(num ?? "").trim();
  return /^(?:[A-Z0-9]+-)?[0-9]+/i.exec(n)?.[0] ?? n;
};

/** Parole separate da uno spazio: senza accenti, minuscole, senza punteggiatura ("Pre-Release" = "pre release"). */
const words = (s) => norm(s).replace(/[^a-z0-9']+/g, " ").trim();

/**
 * Contrassegni di stampa: [chiave, tipo, come è scritto nella versione CardTrader, parole in più dei titoli eBay].
 * Tipi: h = dice una stampa diversa (deve coincidere); s = parola generica di premio o promo (la carta base la scarta, le
 * stampe che hanno solo quella ne vogliono almeno una); r = rarità e colori, solo nei giochi dove la stessa carta esce in più
 * rarità con lo stesso numero (Yu-Gi-Oh!); x = ristampa; o = solo nei titoli, cose che nessun catalogo ha (firmate, "V.2").
 * L'ordine conta: ogni contrassegno toglie le sue parole dal testo ("super pre release" prima di "pre release" e "super rare").
 */
const MARKERS = [
  ["altro", "o", null, "\\bv ?[2-9]\\b|\\bversion [2-9]\\b|\\bsigned\\b|\\bfirmat[oa]\\b|\\bautograf\\w+|\\bmiscut\\b"],
  ["reprint", "x", "\\breprint\\b", "\\bristampa\\b"],
  ["serial", "h", "\\bserial\\w*|\\bnumbered\\b", "\\bnumerat[aoie]\\b"],
  ["manga", "h", "\\bmanga\\b", "\\bcomic\\b|\\bfumett\\w+"],
  ["superpre", "h", "\\bsuper pre ?release\\b", null],
  ["pre", "h", "\\bpre ?release\\b", "\\bpre ?rilascio\\b"],
  // "Super Alternate Art" di Dragon Ball Fusion World (28 dicembre 2026): un'altra stampa, molto più cara dell'Alternate Art (Son Goku
  // FB05-119a 6.031 € contro 66 €; senza questo contrassegno prendeva i titoli dell'altra, 53,72 €). "superalt" lo scrive cleanTitle.
  ["superalt", "h", "\\bsuper alt(ernate|ernative)? art(work)?\\b", "\\bsuperalt\\b"],
  ["alt", "h", "\\balt(ernate|ernative)? art(work)?\\b|\\bparallel\\b", "\\balternativ[ae] art\\b|\\barte alternativa\\b|\\baa\\b|\\bparallel[aoe]\\b|\\b(sec|sr|uc|r|c|l) p\\b"],
  ["sp", "h", "\\bspecial (leader )?rare\\b|\\bspr?\\b", "\\bslr\\b|\\brara speciale\\b|\\bspecial card\\b"],
  ["fullart", "h", "\\bfull art\\b", "\\bfa\\b"],
  ["extended", "h", "\\bextended art\\b", "\\barte estesa\\b"],
  ["textured", "h", "\\btextured\\b", "\\btextur\\w+"],
  ["jolly", "h", "\\bjolly roger\\b", null],
  ["pirate", "h", "\\bpirate foil\\b", "\\bfoil pirata\\b"],
  ["trare", "h", "\\btreasure rare\\b", "\\btr\\b|\\brara tesoro\\b"],
  ["tcup", "h", "\\btreasure cup\\b", "\\bcoppa del tesoro\\b"],
  ["anniv", "h", "\\banniversary\\b", "\\banniversari[oa]\\b|\\banniv\\b|\\banv\\b"],
  ["champ", "h", "\\bchampionships?\\b|\\bcs (20)?2\\d\\b", "\\bcampionat[oi]\\b"],
  ["finals", "h", "\\bfinals?\\b", "\\bfinal[ei]\\b"],
  ["finalist", "h", "\\bfinalist\\b", "\\bfinalist[ai]\\b"],
  ["winner", "h", "\\bwinner\\b", "\\bvincitor[ei]\\b|\\bvincitrice\\b"],
  ["judge", "h", "\\bjudge\\b", "\\bgiudice\\b"],
  ["flagship", "h", "\\bflagship\\b", "\\bammiraglia\\b"],
  ["playmat", "h", "\\bplaymat\\b", "\\btappetino\\b"],
  ["limitedpack", "h", "\\blimited pack\\b", "\\bconfezione limitata\\b|\\bpacchetto limitato\\b"],
  ["gold", "h", "\\bgold(en)?\\b", "\\boro\\b|\\bdorat[oa]\\b"],
  ["silver", "h", "\\bsilver\\b", "\\bargent[oa]\\b|\\bargentat[oa]\\b"],
  ["rainbow", "h", "\\brainbow\\b", "\\barcobaleno\\b"],
  ["wanted", "h", "\\bwanted\\b", null],
  // Colori: "Red Manga Panel Alternate Art" (5.500 €) non è la "Manga Panel Alternate Art" (800 €); in Yu-Gi-Oh! le rare colorate.
  ["blue", "h", "\\bblue\\b", "\\bblu\\b"],
  ["green", "h", "\\bgreen\\b", "\\bverde\\b"],
  ["purple", "h", "\\bpurple\\b", "\\bviola\\b"],
  ["red", "h", "\\bred\\b", "\\bross[oa]\\b"],
  ["bronze", "h", "\\bbronze\\b", "\\bbronzo\\b"],
  ["promo", "s", "\\bpromo\\w*", null],
  ["prize", "s", "\\bprize\\b", "\\bpremi[oa]\\b"],
  ["event", "s", "\\bevent\\b", "\\bevent[oi]\\b"],
  ["tournament", "s", "\\btournaments?\\b", "\\btorne[oi]\\b"],
  ["store", "s", "\\b(store|shop)\\b", "\\bnegozio\\b"],
  ["regional", "s", "\\bregionals?\\b", "\\bregional[ei]\\b"],
  ["stamp", "s", "\\bstamp(ed)?\\b", "\\btimbr\\w+"],
  ["top", "s", "\\btop (\\d+|player|prize|cut)\\b", null],
  ["qcr", "r", "\\bquarter century( secret)?( rare)?\\b", "\\bqcs?r\\b|\\bquarto di secolo\\b"],
  ["platinum", "r", "\\bplatinum( secret)?( rare)?\\b", "\\b(rara )?(segreta )?platino\\b"],
  ["prismatic", "r", "\\bprismatic\\b", "\\bprismatic[ao]\\b|\\bpser\\b"],
  ["starlight", "r", "\\bstarlight( rare)?\\b", "\\bstlr\\b"],
  ["ghost", "r", "\\bghost( rare)?\\b", "\\bfantasma\\b"],
  ["collectors", "r", "\\bcollector'?s?( rare)+", "\\bcollector'?s? rar[ae]\\b"],
  ["ultimate", "r", "\\bultimate( rare)?\\b", "\\b(rara )?ultimate( rara)?\\b|\\butr\\b"],
  ["starfoil", "r", "\\bstarfoil( rare)?\\b", null],
  ["shatterfoil", "r", "\\bshatterfoil( rare)?\\b", null],
  ["mosaic", "r", "\\bmosaic( rare)?\\b", "\\bmosaico\\b"],
  ["duelterminal", "r", "\\bduel terminal\\b", null],
  ["secret", "r", "\\bsecret( rare)?\\b", "\\b(rara )?segret[ao]( rara)?\\b|\\bsecret rara\\b|\\bscr\\b|\\bsec\\b"],
  ["ultra", "r", "\\bultra( rare)?\\b", "\\b(rara )?ultra( rara)?\\b|\\bur\\b"],
  ["super", "r", "\\bsuper( rare)?\\b", "\\b(rara )?super( rara)?\\b|\\bsr\\b"],
  ["common", "r", "\\bcommon\\b", "\\bcomun[ei]\\b"],
  ["rare", "r", "\\brare\\b", "\\brar[ae]\\b"],
].map(([key, kind, cat, extra]) => ({
  key,
  kind,
  cat: cat ? new RegExp(cat, "g") : null,
  // Nei titoli valgono le parole del catalogo e quelle in più: così un titolo scritto come il catalogo ha gli stessi contrassegni.
  title: new RegExp([cat, extra].filter(Boolean).join("|"), "g"),
}));

/** Parole della versione che non dicono una stampa: rarità (dove non distinguono), foil, correzioni del testo. */
const NOISE = new Set([
  "rare", "common", "uncommon", "secret", "super", "ultra", "special", "leader", "don", "foil", "non", "holo", "holographic",
  "card", "cards", "version", "ver", "vol", "volume", "pack", "set", "edition", "the", "for", "and", "with", "next", "errata",
  "misprint", "missing", "fixed", "text", "incorrect", "symbol", "pen", "artist", "name", "pre", "art", "asia", "asian", "japan",
  "release", "token",
]);

/** Parole di [NOISE] che però distinguono una stampa dalla gemella: la carta errata costa anche 20 volte quella corretta. */
const TELLING = new Set(["errata", "misprint"]);
/** Parole che i venditori scrivono in ogni titolo: non provano che sia quella stampa. */
const COMMON = new Set(["booster", "box", "deck", "starter", "one", "piece", "dragon", "ball", "game", "english", "japanese", "limited", "full", "alternate", "wrong", "gift", "collection", "tin", "mini", "premium"]);
/** Parole generiche che non dicono quale promo o premio è ("promo" lo scrivono per ogni premio). */
const VAGUE_S = new Set(["promo", "prize"]);
/** Contrassegni dei premi di torneo: senza un prezzo si suppone che valgano molto più di una promo da busta. */
const PRIZE_H = new Set(["champ", "finals", "finalist", "winner", "serial", "judge"]);
const PRIZE_S = new Set(["regional", "top", "tournament"]);
/** Oltre quante volte due stampe che i titoli non distinguono hanno prezzi "di carte diverse". */
const APART = 4;
/** Da quante offerte la stima CardTrader fa da riferimento da sola: con una o due è il prezzo chiesto da un venditore. */
const SURE_OFFERS = 3;
/** Sotto questa cifra la tendenza Cardmarket è un segnaposto. */
const MIN_TREND = 0.05;
/**
 * Tendenza Cardmarket della carta, come la legge l'app (PriceFixes.cmTrendOf): la normale; per le carte che esistono solo foil
 * Cardmarket la scrive nel secondo numero di `cmt`.
 */
const trendOf = (c) => [c.cmt?.[0], c.fb === 1 ? 0 : c.cmt?.[1]].find((x) => x >= MIN_TREND) ?? null;
/**
 * Il prezzo di riferimento di una carta del catalogo, null senza: la stima CardTrader da [SURE_OFFERS] offerte, altrimenti la
 * tendenza Cardmarket, altrimenti le poche offerte. Con una sola offerta a 90,55 € Broly BT6-060 (tendenza 7,50 €) sembrava la
 * stampa cara del suo numero e restava senza titoli.
 */
const refPrice = (c) => (c.en?.[1] >= SURE_OFFERS ? c.en[0] : null) || trendOf(c) || c.en?.[0] || c.en1?.[0] || c.jp?.[0] || null;

/** Entro quante volte un prezzo eBay "va d'accordo" con un altro prezzo della carta. */
const AGREE = 2;
/** Campo delle offerte CardTrader di una lingua del secchio eBay. */
const OFFER_FIELD = { ja: "jp" };
/**
 * I prezzi della carta [c] con cui si controllano quelli eBay: `o` offerte per lingua ([prezzo, quante]), `t` tendenza Cardmarket, `r`
 * riferimento ([refPrice]), `top` = 1 se costa più di tutte le altre carte con cui i titoli la confondono ([others], tutte con un
 * prezzo), `over` = per una carta senza prezzi suoi, o con solo una o due offerte, la cifra oltre la quale nessuna delle altre
 * spiega un prezzo. `low` = la
 * tendenza anche quando è un segnaposto da centesimi, che l'app legge comunque; `m` = le vendite TCGplayer (dollari, quasi euro).
 */
export function priceRefs(c, others = []) {
  const o = {};
  for (const l of ["en", "ja", "it", "fr", "de", "es"]) {
    const e = c[OFFER_FIELD[l] ?? l];
    if (e?.[0] > 0) o[l] = [e[0], e[1] ?? 0];
  }
  const r = refPrice(c);
  const refs = others.map(refPrice);
  const known = refs.length > 0 && refs.every((x) => x != null);
  const top = r != null && known && refs.every((x) => x < r);
  // Una o due offerte e nessuna vendita: il prezzo chiesto da un venditore, che da solo non smentisce le inserzioni eBay.
  const onlyAsked = !(trendOf(c) || c.tm?.some((x) => x > 0) || Object.values(o).some(([, n]) => n >= SURE_OFFERS) || c.en1?.[1] >= SURE_OFFERS);
  const over = onlyAsked && known ? APART * Math.max(...refs) : null;
  const low = c.cmt?.[0] || (c.fb === 1 ? 0 : c.cmt?.[1]) || null;
  return { o, t: trendOf(c), low, r, ...(c.tm?.[0] > 0 ? { m: c.tm[0] } : {}), ...(top ? { top: 1 } : {}), ...(over ? { over } : {}) };
}

/** Da quante inserzioni un prezzo eBay oltre [AGREE] volte il riferimento vale per la più cara delle gemelle (EbayPrices.alone: 2). */
const TOP_LISTINGS = 2;

/**
 * Il prezzo eBay [price] ([listings] inserzioni) del secchio in lingua [lang] è della carta di [ref] ([priceRefs]) e non di una gemella:
 *  - sta entro [AGREE] volte dalle offerte di quella lingua (senza, da quelle delle altre lingue) o inglesi, dalla tendenza o dalle vendite
 *    TCGplayer del suo prodotto;
 *  - oppure le fonti della carta non sono d'accordo tra loro (una o due offerte lontane dalla tendenza o dalle vendite) e sta in mezzo: Cell BT9-113,
 *    un'offerta a 75,64 €, eBay 21,85 €, tendenza 6,11 €. Togliendolo decideva la tendenza da sola;
 *  - oppure la carta è la più cara delle gemelle: la stima è quella delle inserzioni più economiche, quindi un prezzo più alto del suo
 *    non può venire da loro (Son Goku TB3-035: 138,79 € su 5 inserzioni, tendenza 52,10 €, le altre due stampe sotto i 5 €);
 *  - oppure la carta non ha altri prezzi, o solo una o due offerte, e questo è più di [APART] volte quello della gemella più cara: non
 *    può essere suo (Beerus FB12-123sa Super Alternate Art, 254,50 € con l'Alternate Art a 60,54 €; Hoipoi Capsule BT30-041
 *    Pre-Release, 1,70 € su 14 inserzioni con la normale a 0,18 €: senza valeva l'unica offerta, 20,27 €, e TCGplayer ne ha da 3,46 $).
 */
export function agrees([price, listings = 0], lang, ref) {
  if (!ref) return false;
  const near = (x) => x > 0 && price <= AGREE * x && price * AGREE >= x;
  const own = ref.o[lang] ?? ref.o.en;
  const offers = own ? [ref.o[lang], ref.o.en].filter(Boolean) : Object.values(ref.o);
  if (near(ref.t) || near(ref.m) || offers.some(([x]) => near(x))) return true;
  if (own && own[1] < SURE_OFFERS) {
    const all = [own[0], ref.low, ref.m].filter((x) => x > 0);
    if (price >= Math.min(...all) && price <= Math.max(...all)) return true;
  }
  if (ref.over > 0 && price > ref.over) return true;
  return ref.top === 1 && listings >= TOP_LISTINGS && price >= ref.r && price <= APART * ref.r;
}

/** Contrassegni di [text] (già a parole): { h, s, x, o, rest }. [side] 0 = versione del catalogo, 1 = titolo eBay. */
function scan(text, side, rarity) {
  let t = ` ${text} `;
  const h = new Set();
  const s = new Set();
  const r = new Set();
  let x = false;
  let o = false;
  for (const m of MARKERS) {
    if (m.kind === "r" && !rarity) continue;
    const re = side ? m.title : m.cat;
    if (!re) continue;
    re.lastIndex = 0;
    if (!re.test(t)) continue;
    re.lastIndex = 0;
    t = t.replace(re, " ").replace(/\s+/g, " ");
    if (m.kind === "h") h.add(m.key);
    else if (m.kind === "s") s.add(m.key);
    else if (m.kind === "r") r.add(m.key);
    else if (m.kind === "x") x = true;
    else o = true;
  }
  // La rarità di CardTrader dice "Alternate Art" anche per la "Super Alternate Art": è una stampa sola.
  if (h.has("superalt")) h.delete("alt");
  // "Rare" da sola è la rarità Rara; accanto a un altro contrassegno ("Gold Rare", "Rara Segreta") è solo una parola.
  if (r.has("rare") && (r.size > 1 || h.size > 0)) r.delete("rare");
  return { h, s, r, x, o, rest: t.trim() };
}

/** Numeri scritti in un testo a parole, senza zeri davanti ("vol 05" = 5, "3rd" = 3, "25 26" = 25 e 26). */
const numbersOf = (text) => new Set((text.match(/\d+/g) ?? []).map((n) => String(Number(n))));

/** Contrassegni di una carta del catalogo: versione e rarità CardTrader. */
function catalogSig(c, rarity) {
  // "©2020" è la ristampa recente di un set vecchio (Yu-Gi-Oh!), "©1996" la stampa originale; il testo tra virgolette è
  // quello corretto o sbagliato delle carte errata.
  const v = String(c.v ?? "").replace(/"[^"]*"/g, " ").replace(/©\s*(\d{4})/g, (_, y) => (Number(y) >= 2020 ? " reprint " : " "));
  const text = words(`${v} | ${c.r ?? ""}`);
  const f = scan(text, 0, rarity);
  const left = f.rest.split(" ").filter((w) => /^[a-z']{3,}$/.test(w) && !NOISE.has(w));
  // Parole che la tabella non conosce senza un contrassegno che dica la stampa ("Dash Pack", "Shonen Jump Promo": "promo"
  // da solo lo dicono i titoli di ogni promo): una stampa che non si sa riconoscere nei titoli. Così anche un numero con la
  // lettera della stampa senza parole ("ST02-003p" senza versione).
  const lettered = baseNumber(c.num) !== String(c.num ?? "").trim() && !String(c.v ?? "").trim();
  const unknown = f.h.size === 0 && f.r.size === 0 && (left.length > 0 || (lettered && f.s.size === 0 && !f.x));
  // Parole della versione che la distinguono da una gemella con gli stessi contrassegni ("Pirate Crew Alternate Art", "Collector
  // Booster Holo", "Pre-Errata Card"), senza quelle che ogni titolo può avere.
  const own = f.rest.split(" ").filter((w) => /^[a-z']{3,}$/.test(w) && (TELLING.has(w) || (!NOISE.has(w) && !COMMON.has(w))));
  return { h: [...f.h].sort(), s: [...f.s].sort(), r: [...f.r].sort(), x: f.x, unknown, nums: [...numbersOf(words(v))], own: [...new Set(own)] };
}

/** Il nome di un set come sta nei titoli: senza il codice davanti ("OP-01: Romance Dawn") e le parentesi, anche accorciato. */
function setPhrases(name) {
  const w = words(String(name ?? "").replace(/^[^:]{1,14}:\s*/, "").replace(/\([^)]*\)/g, " ")).split(" ").filter(Boolean);
  const out = [];
  for (let n = w.length; n >= 2; n--) out.push(w.slice(0, n).join(" "));
  return out;
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Regole dei titoli per le carte di [cards] ({id, n, num, v, r, s}) che dividono nome e numero con altre stampe: Map id ->
 * regola ({u} = nessun titolo; altrimenti h/s contrassegni, x ristampa, r rarità da leggere, e parole generiche esclusive, n
 * numeri che il titolo deve avere, strip nomi dei set da non leggere come contrassegni, b la regola larga, ref i prezzi della carta con cui si controlla). Le carte con una stampa sola non ci
 * sono: per loro valgono tutti i titoli. [rarity]: nel gioco la stessa carta esce in più rarità con lo stesso numero.
 */
export function printRules(cards, sets = [], { rarity = false } = {}) {
  const setName = new Map(sets.map((s) => [s.id, s.name ?? ""]));
  const groups = new Map();
  for (const c of cards) {
    const k = `${compact(c.n)}|${baseNumber(c.num).toLowerCase()}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const out = new Map();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const sig = g.map((c) => catalogSig(c, rarity));
    // Rarità uguale per tutte le stampe del numero: non distingue nulla, e i titoli che non la dicono valgono lo stesso.
    const known = sig.filter((s) => !s.unknown);
    const readRarity = rarity && known.some((s) => !same(s.r, known[0].r));
    for (const s of sig) s.hard = readRarity ? [...s.h, ...s.r].sort() : s.h;
    // I nomi dei set delle stampe normali non sono contrassegni ("Manga Booster 01", "25th Anniversary Rarity Collection").
    const strip = [...new Set(g.flatMap((c, i) => (!sig[i].unknown && !sig[i].h.length && !sig[i].s.length ? setPhrases(setName.get(c.s)) : [])))]
      .sort((a, b) => b.length - a.length);
    g.forEach((c, i) => {
      const s = sig[i];
      const twins = sig.filter((o) => !o.unknown && same(o.hard, s.hard) && same(o.s, s.s));
      // Tra l'originale e la sua ristampa i titoli non dicono quasi mai quale: vanno alla ristampa (le inserzioni più
      // economiche sono le sue), l'originale resta senza ("Sangan RP01-036" del 2008 a 106 €, la ristampa 2024 a 10 €).
      const lost = s.unknown || (!s.x && twins.some((o) => o.x));
      if (lost && rarity) {
        out.set(c.id, { u: 1 });
        return;
      }
      const pr = {};
      if (s.hard.length) pr.h = s.hard.join("+");
      if (s.s.length) pr.s = s.s.join("+");
      if (s.x) pr.x = 1;
      if (readRarity) pr.r = 1;
      // Stessi contrassegni forti e parole generiche diverse ("Ultra Rare" e "Ultra Rare | OTS Stamp"): contano anche quelle.
      if (s.hard.length && sig.some((o) => !o.unknown && same(o.hard, s.hard) && !same(o.s, s.s))) pr.e = 1;
      // Stessi contrassegni e numeri diversi ("Championship 2023" e "Championship 25-26"): il titolo deve dire i suoi.
      const alike = twins.filter((o) => o.x === s.x);
      if (alike.length > 1) {
        const need = s.nums.filter((n) => !alike.every((o) => o.nums.includes(n)));
        if (need.length) pr.n = need;
      }
      if (strip.length) pr.strip = strip;
      if (rarity) {
        out.set(c.id, pr);
        return;
      }
      // `b`: la regola larga, senza quello che aggiunge [distinguish]. Vale solo per i prezzi che le altre fonti confermano
      // (bucketPrices e dropWrongPrints di ebay-prezzi.js).
      const wide = { ...pr };
      const ref = priceRefs(c, g.filter((o) => o !== c));
      if (lost) out.set(c.id, { u: 1, b: wide, ref });
      else if (!distinguish(pr, c, s, g, sig)) out.set(c.id, { u: 1, nr: 1, b: wide, ref });
      else out.set(c.id, pr.nr ? { ...pr, b: wide, ref } : pr);
    });
  }
  return out;
}

/**
 * One Piece, Dragon Ball e Lorcana (28 dicembre 2026): le stampe che hanno gli stessi contrassegni di un'altra e prendevano gli
 * stessi titoli, quindi lo stesso prezzo ("Pirate Crew Alternate Art" a 26,69 € con le inserzioni dell'Alternate Art, 4.209 € su
 * Cardmarket). Aggiunge a [pr] quello che il titolo deve dire (`w` parole, `n` numeri, `sq` parole generiche precise) o non deve dire
 * (`nw`, `ns`); false = la stampa non si riconosce nei titoli e non ne prende nessuno. `nr`: regola nuova, le voci di prima si
 * rifanno (CRITERIO_STAMPE di ebay-prezzi.js).
 *  1. gemelle con gli stessi contrassegni: un titolo con le parole della versione di una non è delle altre;
 *  2. gemelle con prezzi lontani più di [APART] volte: i titoli che non dicono quale vanno alla più economica (la stima è quella delle
 *     inserzioni più economiche); le più care vogliono le parole della loro versione e, se non ne hanno, non prendono nessun titolo
 *     (Special Rare BT7-118: 24, 105 e 613 €, tutte a 16,90 €);
 *  3. promo col solo "promo" nella versione, quando con lo stesso numero c'è una promo o un premio molto più caro: "promo" lo
 *     scrivono tutti (Chopper OP01-015 Promotion Pack Vol. 6 a 270,72 € con le inserzioni dei Regional, 4,31 € su Cardmarket),
 *     quindi il titolo deve dire il numero o le parole della sua busta e niente degli altri premi.
 */
function distinguish(pr, c, s, g, sig) {
  const mine = refPrice(c);
  const others = g.map((o, i) => ({ s: sig[i], ref: refPrice(o), c: o })).filter((o) => o.c !== c);
  const twins = others.filter((o) => !o.s.unknown && o.s.x === s.x && same(o.s.hard, s.hard) && (!s.hard.length ? same(o.s.s, s.s) : true));
  const notMine = [...new Set(twins.flatMap((o) => o.s.own.filter((w) => !s.own.includes(w))))];
  if (notMine.length) pr.nw = notMine;
  // Parole generiche che ha solo una gemella ("Store Treasure Cup 2026" e "Treasure Cup 2026").
  const twinS = [...new Set(twins.flatMap((o) => o.s.s))].filter((k) => !VAGUE_S.has(k) && !s.s.includes(k));
  if (s.hard.length && twinS.length) pr.ns = twinS;
  const precise = s.s.filter((k) => !VAGUE_S.has(k));
  const cheapest = Math.min(...twins.map((o) => o.ref).filter((x) => x != null), Infinity);
  const dearer = mine != null && mine > APART * cheapest;
  // Una gemella di cui non si sa il prezzo può essere molto più economica: anche lì, se la versione ha parole sue, servono.
  if (dearer || (mine != null && s.own.length && twins.some((o) => o.ref == null))) {
    // Le parole che solo questa stampa ha: servono tutte nel titolo.
    const own = s.own.filter((w) => !twins.some((o) => (o.ref == null || mine > APART * o.ref) && o.s.own.includes(w)));
    if (own.length) {
      pr.w = own;
      pr.nr = 1;
    }
    if (dearer && !pr.w && !pr.n && !(s.hard.length && precise.some((k) => !twins.every((o) => o.s.s.includes(k))))) return false;
  }
  if (!s.hard.length && s.s.length) {
    const awards = others.filter((o) => o.s.s.length || o.s.h.some((h) => PRIZE_H.has(h)));
    const dear = awards.some((o) => (o.ref != null ? mine == null || o.ref > APART * mine : o.s.h.some((h) => PRIZE_H.has(h)) || o.s.s.some((k) => PRIZE_S.has(k))));
    if (dear) {
      const words = s.own.filter((w) => !others.every((o) => o.s.own.includes(w)));
      if (!s.nums.length && !words.length && !precise.length) return false;
      if (s.nums.length) pr.n = s.nums;
      if (words.length) pr.w = words;
      if (precise.length) pr.sq = precise;
      const alien = [...new Set(awards.flatMap((o) => o.s.s))].filter((k) => !VAGUE_S.has(k) && !s.s.includes(k));
      if (alien.length) pr.ns = alien;
      pr.nr = 1;
    }
  }
  // Premi di anni diversi con contrassegni quasi uguali ("Championship 2023 | Top Player Pack" e "Gold Text Championship 2024 |
  // Event Pack"): l'anno e le parole precise del suo premio.
  if (s.h.includes("champ") && !pr.n) {
    const rivals = others.filter((o) => o.s.h.includes("champ"));
    const need = s.nums.filter((n) => rivals.some((o) => o.s.nums.length && !o.s.nums.includes(n)));
    if (need.length) {
      pr.n = need;
      if (precise.length && rivals.some((o) => !precise.every((k) => o.s.s.includes(k)))) pr.sq = precise;
      pr.nr = 1;
    }
  }
  if (s.h.includes("superalt")) pr.nr = 1;
  return true;
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Il titolo senza il numero, i nomi dei set normali e le parole del nome della carta ("Judge", "Gold Frieza" non sono stampe). */
function cleanTitle(title, p, strip = []) {
  // La stellina dopo la rarità è la stampa parallela nei titoli dei venditori giapponesi ("SR*", "R☆", "UC★").
  // Due stelline sono la "Super Alternate Art" di Fusion World ("SCR★★ FB05-119").
  const starred = String(title)
    .replace(/\b(scr|sec|sr|uc|r|c|l) ?[☆★*]{2}(?![☆★*])/gi, "$1 superalt ")
    .replace(/\b(scr|sec|sr|uc|r|c|l)[☆★*](?![☆★*])/gi, "$1 parallel ");
  // "Super Alternate Art" prima di togliere le parole del nome ("Super Saiyan Blue Gogeta" toglierebbe anche questo "super"); il
  // gioco si chiama "Dragon Ball Super" e lì "super" non dice la stampa.
  let t = ` ${words(starred)} `
    .replace(/ (dragon ball|dragonball|db) super(?= )/g, " ")
    .replace(/ (super (alt|alternate|alternative|alternativ[ae]) art(work|e)?|super arte alternativa|arte super alternativa|arte alternativa super|super aa|super parallel)(?= )/g, " superalt");
  // Il set delle Super Alternate Art si chiama "Manga Booster": lì "manga" non è l'illustrazione manga. Solo accanto a loro: la carta
  // normale di quel set costa molto più di quella del set originale e i suoi titoli non devono finire all'altra.
  if (/ superalt /.test(t)) t = t.replace(/ manga booster(?= )/g, " ");
  const cut = (phrase) => {
    if (phrase) t = t.replace(new RegExp(`(?<= )${esc(phrase)}(?= )`, "g"), " ").replace(/\s+/g, " ");
  };
  cut(words(p.number));
  for (const s of strip) cut(s);
  for (const w of words(p.name).split(" ")) if (w.length >= 2) cut(w);
  return t.trim();
}

/** Il titolo [title] è della stampa del prodotto [p] (regola `p.pr` di [printRules]); senza regola valgono tutti i titoli. */
export function printOk(title, p) {
  const pr = p.pr;
  if (!pr) return true;
  if (pr.u) return false;
  const t = cleanTitle(title, p, pr.strip);
  const f = scan(t, 1, pr.r === 1);
  if (f.o || (f.x && !pr.x)) return false;
  const hard = new Set([...f.h, ...f.r]);
  const H = pr.h ? pr.h.split("+") : [];
  const S = pr.s ? pr.s.split("+") : [];
  if (hard.size !== H.length || !H.every((k) => hard.has(k))) return false;
  if (!H.length || pr.e) {
    if (S.length ? !S.some((k) => f.s.has(k)) : f.s.size > 0) return false;
  }
  if (pr.n) {
    const nums = numbersOf(t);
    if (!pr.n.every((n) => nums.has(n))) return false;
  }
  // Regole di [distinguish]: parole della sua versione, parole e premi delle altre stampe.
  if (pr.w || pr.nw) {
    const tw = nameWords(title);
    const tc = tw.join("");
    if (pr.w && !pr.w.every((w) => hasWord(tw, tc, w))) return false;
    if (pr.nw && pr.nw.some((w) => tw.includes(w) && !nameWords(p.name).includes(w))) return false;
  }
  if (pr.sq && !pr.sq.every((k) => f.s.has(k))) return false;
  if (pr.ns && pr.ns.some((k) => f.s.has(k))) return false;
  return true;
}

// ---- Lorcana: lo stesso personaggio con lo stesso numero in due set (28 dicembre 2026)

/** Rarità scritte nei titoli, anche come le traduce eBay.it, per le stampe "Enchanted", "Epic" e "Iconic" (campo `v`). */
const LORCANA_RARITY = { enchanted: /\b(enchanted|incantat[oa]|enchantee?|verzaubert|encantad[oa])\b/, epic: /\b(epic|epic[oa]|epique|episch)\b/, iconic: /\b(iconic|iconic[oa]|iconique|ikonisch)\b/ };
/** Sotto questo prezzo due carte lontane tra loro sono comuni da centesimi: confonderle non cambia nulla. */
const HOMONYM_MIN_EUR = 3;
/** Oltre quante volte due carte omonime hanno prezzi diversi: qui la prova (sottotitolo, set, rarità) nei titoli c'è quasi sempre. */
const HOMONYM_APART = 2;
const mainName = (n) => compact(String(n ?? "").split(/\s+-\s+/)[0]);
/** Il totale con le lettere di una promo ("37/P3" -> "p3"), dal numero o dalla versione. */
const promoTotal = (c) => `${c.num} ${c.v ?? ""}`.match(/\d+\s*\/\s*([A-Z]{1,3}\d*)\b/i)?.[1]?.toLowerCase() ?? null;

/**
 * Le carte che nei titoli si confondono con un'altra: il riconoscimento guarda solo il nome prima del trattino (il resto eBay.it lo
 * traduce) e il numero, quindi "Aladdin 211" era sia l'Enchanted di The First Chapter (123 €) sia l'Epic di Winterspell (4 €, mostrata
 * a 356,90 € in giapponese). Map id -> { t: parole del sottotitolo, set, r: rarità, p: totale della promo, no: gli stessi dati delle
 * altre } solo dove i prezzi sono lontani più di [HOMONYM_APART] volte (o non si sanno): dove si somigliano la regola di prima va bene.
 */
export function homonymRules(cards, sets = []) {
  const setName = new Map(sets.map((s) => [s.id, words(s.name ?? "")]));
  const groups = new Map();
  for (const c of cards) {
    const k = `${mainName(c.n)}|${baseNumber(c.num).replace(/^0+(?=\d)/, "")}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const out = new Map();
  for (const g of groups.values()) {
    if (new Set(g.map((c) => compact(c.n))).size < 2) continue;
    const refs = g.map(refPrice);
    const known = refs.filter((x) => x != null);
    const max = Math.max(0, ...known);
    if (known.length === g.length && (max < HOMONYM_MIN_EUR || max <= HOMONYM_APART * Math.min(...known))) continue;
    const info = g.map((c) => ({
      n: compact(c.n),
      t: nameWords(String(c.n).split(/\s+-\s+/).slice(1).join(" ")).filter((w) => w.length >= 4),
      set: setName.get(c.s) || null,
      r: Object.keys(LORCANA_RARITY).find((k) => new RegExp(`\\b${k}\\b`, "i").test(`${c.v ?? ""} ${c.r ?? ""}`)) ?? null,
      p: promoTotal(c),
    }));
    g.forEach((c, i) => {
      const me = info[i];
      const no = info.filter((o) => o.n !== me.n);
      const taken = new Set(no.flatMap((o) => o.t));
      const mine = new Set(me.t);
      out.set(c.id, {
        t: me.t.filter((w) => !taken.has(w)), set: me.set, r: me.r, p: me.p, ref: priceRefs(c, g.filter((o) => o !== c)),
        no: no.map((o) => ({ t: o.t.filter((w) => !mine.has(w)), set: o.set !== me.set ? o.set : null, r: o.r !== me.r ? o.r ?? "" : null, p: o.p !== me.p ? o.p ?? "" : null })),
      });
    });
  }
  return out;
}

/** Il titolo dice il sottotitolo [t]: almeno metà delle sue parole. */
const saysTitle = (tw, tc, t) => t.length > 0 && t.filter((w) => hasWord(tw, tc, w)).length >= Math.ceil(t.length / 2);

/** Il titolo è della carta di [h] ([homonymRules]) e non dell'altra con lo stesso personaggio e numero: deve dire qualcosa di suo. */
export function homonymOk(title, h, number) {
  if (!h) return true;
  const t = ` ${words(title)} `;
  const tw = nameWords(title);
  const tc = tw.join("");
  const n = baseNumber(number).replace(/^0+(?=\d)/, "");
  const total = String(title).toLowerCase().match(new RegExp(`(?:^|[^0-9])0*${n}\\s*/\\s*([a-z]{1,3}\\d*|\\d{3})(?![a-z0-9])`))?.[1] ?? null;
  const promo = total && /^[a-z]/.test(total) ? total : null;
  // Prima quello che lo esclude: la rarità, il totale o il set dell'altra carta.
  const rarity = Object.keys(LORCANA_RARITY).find((k) => LORCANA_RARITY[k].test(t)) ?? null;
  if (rarity && rarity !== h.r) return false;
  if (total && promo !== h.p) return false;
  const inSet = (set) => set && t.includes(` ${set} `);
  const own = saysTitle(tw, tc, h.t);
  if (!own && h.no.some((o) => saysTitle(tw, tc, o.t) || inSet(o.set))) return false;
  // La rarità e il totale provano solo se nessuna delle altre ha gli stessi (null in `no` = uguale; "" = non ne ha).
  return own || inSet(h.set) || (rarity != null && h.no.every((o) => o.r !== null)) || (total != null && h.no.every((o) => o.p !== null));
}
