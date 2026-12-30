// Correzioni dei prodotti Cardmarket di TCGdex.
//
// TCGdex collega ogni carta a un prodotto Cardmarket (thirdParty.cardmarket) e ne riporta i prezzi.
// A volte il collegamento è sbagliato: Mewtwo XY101 delle promo XY risulta la promo giapponese
// "Mew 20th Anniversary Festa" (5.550 €), Pikachu XY95 il Pikachu-EX XY84 (oltre 1.800 €).
// Qui ogni collegamento si controlla con il catalogo ufficiale di Cardmarket (nome e attacchi del
// prodotto, espansione) e con i numeri di collezione di CardTrader; per quelli sbagliati si cerca
// il prodotto giusto e se ne prendono i prezzi dal listino ufficiale (price guide) di Cardmarket.
//
//   CARDTRADER_TOKEN=... node src/cardmarket.js <cache-carte-tcgdex.json> <output.json>
//
// Output: { v, updated, fix: {idCarta: {prodottoSbagliato: prodottoGiusto | 0}}, g: {prodotto: {campo: prezzo}} }
//   0 = prodotto giusto non trovato con certezza: l'app non mostra il prezzo sbagliato.
//   Chiave 0 = carta che TCGdex non collega a nessun prodotto (promo Wizards, Nintendo, BW; Victini-EX di
//   Plasma Storm...): il prodotto trovato con il numero di CardTrader o con nome e attacchi.
//   g = prezzi Cardmarket dei prodotti giusti (stessi campi di TCGdex: trend, avg30, avg, low, *-holo...).
import fs from "node:fs/promises";
import { norm, normNumber, blueprintNumber, matchExpansion } from "./matching.js";
import { fetchRetry } from "./rete.js";
import { readGuide } from "./listino.js";

const PRODUCTS = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json";

/**
 * "Mewtwo [Psy Bolt | Zen Blade]" -> { name: "mewtwo", moves: ["psybolt", "zenblade"] }.
 * Le parentesi che non sono attacchi ("Nidoran [M]", "Kyogre & Groudon LEGEND [Top]") non contano, tranne la
 * lettera degli Unown e la sigla dei Pokémon SP, che fanno parte del nome (vedi cardName).
 */
export function parseProductName(full) {
  const s = String(full || "");
  const groups = [...s.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim());
  const last = groups.length > 0 ? groups[groups.length - 1] : "";
  const isMoves = last.includes("|") || (last.length > 1 && !/^(top|bottom)$/i.test(last));
  const moves = isMoves && groups.length > 0 ? last.split("|").map(norm).filter(Boolean) : [];
  return { name: cardName(s), moves };
}

/**
 * Nome confrontabile: come norm, senza parentesi, con "Mega X" = "M X", senza i simboli delta e Prism
 * Star e senza il livello delle carte Diamante e Perla ("Gliscor LV.42" su Cardmarket, "Gliscor" su
 * TCGdex). Le Gold Star si scrivono in tre modi, tutti = "X Star" (27 dicembre 2026): "Rayquaza ☆",
 * "Espeon ★" e "Pikachu Star" su TCGdex, "Rayquaza Gold Star" e "Gyarados Gold Star δ Delta Species"
 * su Cardmarket. La parola resta nel nome, così la Gold Star non è mai la carta normale omonima.
 * Lo stesso (28 dicembre 2026) per la sigla dei Pokémon SP di Platino, "Rayquaza [C] Lv.73 [Trash Burst | Twister]" su
 * Cardmarket e "Rayquaza C" su TCGdex (solo se dopo c'è la parentesi degli attacchi), e per la lettera degli Unown, "Unown [H]
 * Lv.13 [...]" e "Unown H" ("Unown [H]" nei set Neo).
 */
export function cardName(s) {
  return norm(
    String(s || "")
      .replace(/^Unown (?:\[([A-Z!?])\]|([!?])$)/, (_, a, b) => `Unown ${UNOWN_SIGNS[a || b] || a}`)
      .replace(SP_TAG, " $1 ")
      .replace(/\s*\[[^\]]*\]/g, "")
      .replace(/\s*\([^)]*\)\s*$/, "")
      .replace(/\bMega\b/gi, "M")
      .replace(/[◇δ]/g, "")
      .replace(/\bDelta Species\b/gi, "")
      .replace(/[☆★]/g, " Star ")
      .replace(/\bGold Star\b/gi, "Star")
      .replace(/^Basic (\w+ Energy)$/i, "$1")
      .replace(/\s*\bLV\.?\s*(\d+|X)\b/gi, ""),
  );
}

/** Punti esclamativo e interrogativo degli Unown: norm toglie i segni, e le due carte avrebbero lo stesso nome. */
const UNOWN_SIGNS = { "!": "esclamativo", "?": "interrogativo" };

/** Sigla dei Pokémon SP nel nome di un prodotto, prima degli attacchi. */
const SP_TAG = /\s*\[(GL|FB|G|C|4)\](?=.*\[)/;

/**
 * Espansione Cardmarket della Collezione Unown di EX Forze Segrete (set "exu"): TCGdex chiama tutte le carte "Unown" o "Unown
 * (H)", quindi lì la lettera del prodotto non si confronta e decide il numero di CardTrader.
 */
const UNOWN_COLLECTION = 1548;

/**
 * Set che TCGdex non collega a nessun prodotto -> la loro espansione Cardmarket, controllata sul catalogo del 27 dicembre 2026:
 * la Volta Cromatica di Destino Sfuggente e i due mazzi del kit XY Suicune e Pikachu Libre. Vale solo finché l'espansione non
 * si ricava dalle carte.
 */
const HOME_BY_HAND = { sma: 2514, "tk-xy-su": 1707, "tk-xy-p": 1707 };

/** true se la carta è una Gold Star ("Rayquaza ☆", "Espeon ★", "Pikachu Star", "Gyarados ☆ δ"); mai Omastar, VSTAR, "Team Star Grunt". */
export function isGoldStar(name) {
  return /[☆★]|\sStar\s*δ?\s*$/.test(String(name || ""));
}

/**
 * Numero di una carta da confrontare tra TCGdex e CardTrader: come normNumber, senza gli zeri dopo le lettere
 * ("H08" di TCGdex = "H8" di CardTrader, "TG02" = "TG2"). Verifica dei prezzi del 17 novembre 2026: le holo «H» di Aquapolis e
 * Skyridge da H01 a H09 restavano col prodotto della gemella non holo (TCGdex le ha scambiate; da H10 in su il numero si
 * scrive uguale e la correzione le trovava): Entei H8 valeva 25 € con TCGplayer a 580 €, 16 carte su 18 sotto un terzo.
 */
export function cardNumber(s) {
  return normNumber(s).replace(/^([a-z]+)0+(?=\d)/, "$1");
}

/** Anni tra due prodotti omonimi perché quello nuovo sia di una versione speciale (vedi olderCopy in findFixes). */
const OLDER_COPY_YEARS = 5;

/** Attacchi e abilità della carta, da confrontare con quelli del prodotto. */
function movesOf(card) {
  return new Set([...(card.attacks || []), ...(card.abilities || [])].map(norm));
}

/** true se nome e attacchi del prodotto sono quelli della carta. */
function sameCard(card, product) {
  if (cardName(card.name) !== product.name) return false;
  const moves = movesOf(card);
  if (product.moves.length === 0 || moves.size === 0) return true;
  return product.moves.some((m) => moves.has(m));
}

/** Come sameCard, ma con la prova degli attacchi: stesso nome e almeno un attacco in comune. */
function hasNameAndMove(card, product) {
  const moves = movesOf(card);
  return cardName(card.name) === product.name && product.moves.some((m) => moves.has(m));
}

/** Anno in cui il prodotto è stato aggiunto a Cardmarket; null per quelli di sempre ("0000-00-00"). */
function yearAdded(product) {
  return /^\d{4}/.test(product.added) && !product.added.startsWith("0000") ? Number(product.added.slice(0, 4)) : null;
}

/** Anni tra il prodotto [first] e il più nuovo [then]: Infinity se il primo c'è da sempre, 0 se non è chiaro. */
function yearsAfter(first, then) {
  const a = yearAdded(first);
  const b = yearAdded(then);
  if (b === null) return 0;
  return a === null ? Infinity : b - a;
}

/**
 * true se i due nomi sono chiaramente di carte diverse ("Mewtwo" e "Mew", "Charmander" e "Bulbasaur"),
 * non solo scritti in modo diverso ("Prof. Oak's Research" e "Professor Oak's Research").
 */
export function otherCard(a, b) {
  const x = cardName(a);
  const y = cardName(b);
  if (x === y || (x.includes(y) && y.length >= 4) || (y.includes(x) && x.length >= 4)) return false;
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  return i < 4;
}

/**
 * Controlla tutte le carte. Una carta si corregge solo con una prova: il prodotto giusto trovato
 * (stesso nome e attacchi nell'espansione del set, o stesso numero su CardTrader), oppure un
 * prodotto di una carta chiaramente diversa (allora 0: niente prezzo, invece di uno sbagliato).
 * Un attacco scritto in modo diverso, senza un prodotto migliore, non basta.
 * @param {object[]} cards carte TCGdex compatte (vedi tcgdex-scan.js)
 * @param {object[]} products catalogo Cardmarket: {idProduct, name, idExpansion}
 * @param {Map<number, {exp: number, number: string}>} ctByProduct prodotto -> blueprint CardTrader (espansione e numero)
 * @param {object} [altro] setNames: set TCGdex -> nome inglese; ctExpNames: espansione CardTrader -> nome; ctNoNumber: prodotto
 *   -> espansione CardTrader, per i blueprint a cui CardTrader non dà un numero (dicono solo che il prodotto è del set);
 *   ctManyNumbers: prodotto -> numeri, per quelli che CardTrader collega a più carte della stessa espansione (il numero non dice
 *   di chi è il prodotto); manual: la tabella a mano (vedi loadManual)
 * @returns {{fix: Record<string, Record<string, number>>, stats: object, log: string[]}}
 */
export function findFixes(cards, products, ctByProduct = new Map(), { setNames = {}, ctExpNames = new Map(), ctNoNumber = new Map(), ctManyNumbers = new Map(), manual = null } = {}) {
  const ctExpList = [...ctExpNames].map(([id, name]) => ({ id, name }));
  const byId = new Map();
  for (const p of products) {
    const parsed = parseProductName(p.name);
    if (p.idExpansion === UNOWN_COLLECTION && parsed.name.startsWith("unown")) parsed.name = "unown";
    byId.set(Number(p.idProduct), { ...parsed, full: p.name, exp: p.idExpansion, id: Number(p.idProduct), added: String(p.dateAdded || "") });
  }
  // Prodotti per espansione Cardmarket e per nome: per cercare quello giusto.
  const byExpName = new Map();
  for (const p of byId.values()) {
    const k = `${p.exp}|${p.name}`;
    if (!byExpName.has(k)) byExpName.set(k, []);
    byExpName.get(k).push(p);
  }
  // Blueprint CardTrader per espansione e numero.
  const ctByNumber = new Map();
  for (const [cm, bp] of ctByProduct) {
    const k = `${bp.exp}|${cardNumber(bp.number)}`;
    if (!ctByNumber.has(k)) ctByNumber.set(k, new Set());
    ctByNumber.get(k).add(cm);
  }

  const bySet = new Map();
  for (const c of cards) {
    if (!bySet.has(c.set)) bySet.set(c.set, []);
    bySet.get(c.set).push(c);
  }

  const fix = {};
  // Prodotto giusto della sola carta (principale e varianti senza timbro né foil speciale), quando il prodotto sbagliato
  // resta giusto per una sua versione speciale: carta -> {prodotto: prodotto della carta}. Lo applica cm-prezzi.js alle righe.
  const own = {};
  const log = [];
  const stats = { cards: 0, links: 0, wrong: 0, fixed: 0, unknown: 0, missing: 0, added: 0, own: 0, notMine: 0, replaced: 0, stars: 0, starsOk: 0, print: 0, gym: 0, tags: 0, homeByHand: 0, manual: 0 };
  const byHand = handTable(manual, byId);
  for (const [set, list] of bySet) {
    // Espansioni Cardmarket "di casa" del set: quelle dei prodotti principali che corrispondono alla carta.
    const votes = new Map();
    let valid = 0;
    for (const c of list) {
      const p = byId.get(c.cm);
      if (p && sameCard(c, p)) {
        votes.set(p.exp, (votes.get(p.exp) || 0) + 1);
        valid++;
      }
    }
    const home = new Set([...votes].filter(([, n]) => n >= Math.max(2, valid * 0.1)).map(([e]) => e));
    // Quella con più carte del set.
    let mainExp = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    const handHome = home.size === 0 ? HOME_BY_HAND[set] : undefined;
    if (handHome) {
      home.add(handHome);
      mainExp = handHome;
    }
    // Come [home], contando anche i prodotti delle varianti: per i set a cui TCGdex non dà prodotti principali (Gym Heroes,
    // Gym Challenge: solo quello della 1ª edizione). Serve solo per cercare il prodotto giusto di un prodotto condiviso.
    const homeVotes = new Map(votes);
    let homeValid = valid;
    for (const c of list) {
      for (const id of (c.variants || []).filter((x) => Number.isFinite(x) && x > 0 && x !== c.cm)) {
        const p = byId.get(id);
        if (p && sameCard(c, p)) {
          homeVotes.set(p.exp, (homeVotes.get(p.exp) || 0) + 1);
          homeValid++;
        }
      }
    }
    const homeAll = new Set([...homeVotes].filter(([, n]) => n >= Math.max(2, homeValid * 0.1)).map(([e]) => e));
    // Espansioni CardTrader del set: quelle dei blueprint dei suoi prodotti di casa.
    // Solo quelle di una parte vera delle carte (almeno il 10%): un prodotto nuovo della prerelease, che CardTrader mette
    // nell'espansione delle promo, non fa diventare quella un'espansione del set (riverifica del 19 novembre 2026).
    const ctVotes = new Map();
    let ctLinked = 0;
    for (const c of list) {
      const p = byId.get(c.cm);
      if (p && home.has(p.exp) && ctByProduct.has(c.cm)) {
        const e = ctByProduct.get(c.cm).exp;
        ctVotes.set(e, (ctVotes.get(e) || 0) + 1);
        ctLinked++;
      }
    }
    const ctExps = new Set([...ctVotes].filter(([, n]) => n >= Math.max(1, ctLinked * 0.1)).map(([e]) => e));
    // Set senza prodotti (promo Wizards, Nintendo...): l'espansione CardTrader con il nome del set.
    if (ctExps.size === 0 && setNames[set]) {
      const e = matchExpansion(ctExpList, setNames[set]);
      if (e) ctExps.add(e.id);
    }

    // Prodotto principale (quello di TCGdex) -> carta del set: una variante di un'altra carta non può avere quel prodotto.
    const mainOf = new Map();
    for (const c of list) if (Number.isFinite(c.cm) && c.cm > 0 && !mainOf.has(c.cm)) mainOf.set(c.cm, c.id);
    // Prodotto -> carte del set che lo usano (principale o variante).
    const users = new Map();
    for (const c of list) {
      for (const id of links(c)) {
        if (!users.has(id)) users.set(id, new Set());
        users.get(id).add(c.id);
      }
    }

    for (const c of list) {
      stats.cards++;
      const handled = byHand.fix(c);
      if (links(c).length === 0) {
        if (handled.has(0)) continue;
        // Nessun prodotto su TCGdex: si cerca come per quelli sbagliati, con la stessa prudenza.
        stats.missing++;
        const right = findRight(c, 0);
        if (right) {
          (fix[c.id] ||= {})[0] = right;
          stats.added++;
          const r = byId.get(right);
          if (handHome) stats.homeByHand++;
          else if (foundByTag(c, r)) stats.tags++;
          log.push(`${c.id} ${c.name} (${c.localId}): senza prodotto${handHome ? " (espansione a mano)" : foundByTag(c, r) ? " (sigla nel nome)" : ""} -> ${right} "${r.full}" esp. ${r.exp}`);
        }
        continue;
      }
      for (const id of links(c)) {
        stats.links++;
        if (handled.has(id) || byHand.keeps(c, id)) continue;
        const verdict = check(c, id, id === c.cm);
        if (!verdict) continue;
        stats.wrong++;
        (fix[c.id] ||= {})[id] = verdict.right;
        if (verdict.right) stats.fixed++;
        else stats.unknown++;
        if (verdict.gym) stats.gym++;
        else if (verdict.right && foundByTag(c, byId.get(verdict.right))) stats.tags++;
        if (verdict.byNumber) {
          stats.notMine++;
          if (verdict.right) stats.replaced++;
        }
        const p = byId.get(id);
        const r = byId.get(verdict.right);
        log.push(`${c.id} ${c.name} (${c.localId}): ${id} "${p.full}" esp. ${p.exp}, ${verdict.reason} -> ${r ? `${r.id} "${r.full}" esp. ${r.exp}` : "nessuno"}`);
      }
    }

    /** null se il prodotto va bene, altrimenti {reason, right}. */
    function check(c, id, main) {
      const p = byId.get(id);
      if (!p) return null; // non è una carta singola del catalogo: non si giudica
      const same = sameCard(c, p);
      // Un prodotto usato da 3 o più carte del set è di una sola (riverifica dei prezzi del 19 novembre 2026): per TCGdex la
      // 1ª edizione di «Erika's Bellsprout», «Erika's Dratini»... di Gym Heroes ha il prodotto della carta allenatore «Erika»
      // (65,50 € con TCGplayer a 2-4 €), e il controllo dei nomi non lo vedeva perché «Erika» sta dentro «Erika's Bellsprout».
      // Solo con un nome diverso: un attacco scritto in modo diverso, senza un prodotto migliore, non basta (le Magcargo di Skyridge).
      const owner = !same && cardName(c.name) !== p.name ? sharedOwner(id, p) : null;
      if (owner && owner !== c.id) {
        const right = (main ? null : ownProduct(c, id)) ?? findRight(c, id, homeAll);
        return { reason: `prodotto di ${owner}, usato da ${users.get(id).size} carte del set`, right: right || 0 };
      }
      // Le varianti con timbro (prerelease, Pokémon Day...) stanno in altre espansioni di Cardmarket:
      // per loro contano solo nome e attacchi, e il prodotto giusto non si cerca.
      if (!main) {
        // Il prodotto principale di un'altra carta dello stesso set (verifica dei prezzi del 17 novembre 2026): per TCGdex la
        // 1ª edizione delle rare non holo di Jungle e Team Rocket ha il prodotto della gemella holo, stesso nome e stessi
        // attacchi (Snorlax 27/64: prezzo di partenza 43,76 €, la tendenza dello Snorlax holo, invece dei suoi 14,57 €), e
        // la reverse di 8 carte di Supreme Victors quello di un'altra carta (Milotic 70/147 reverse 149 €, la carta 4 €).
        // La variante è della carta: vale il prodotto della carta (quello corretto, se TCGdex l'aveva sbagliato).
        const mainOwner = mainOf.get(id);
        if (mainOwner && mainOwner !== c.id && id !== c.cm2) {
          return { reason: `prodotto principale di ${mainOwner}`, right: ownProduct(c, id) || 0 };
        }
        // Gym Heroes e Gym Challenge (28 dicembre 2026): TCGdex non dà a queste carte un prodotto principale, solo quello della
        // 1ª edizione, e agli otto allenatori comuni dà quello della holo omonima (Brock 98 il prodotto di Brock 15: 45,67 €
        // invece di circa 6), lo stesso a Lt. Surge's Electabuzz 27 e Blaine's Growlithe 62. Due prove di CardTrader: il numero
        // del prodotto è di un'altra carta, e al numero di questa c'è un solo prodotto col suo nome.
        if (!(c.cm > 0)) {
          const other = numberOwner(c, id);
          const mine = other ? ctFor(c).filter((x) => x !== id) : [];
          if (mine.length === 1) return { reason: `variante col prodotto di ${other} per CardTrader (numero ${ctByProduct.get(id).number})`, right: mine[0], byNumber: true, gym: true };
        }
        return !same && otherCard(c.name, p.full) ? { reason: "carta diversa", right: 0 } : null;
      }
      // Il prodotto di una versione speciale aggiunto a Cardmarket anni dopo (riverifica del 19 novembre 2026): Milotic 70/147
      // di Supreme Victors ha su TCGdex il prodotto «Milotic Lv.49» del 10 aprile 2026 (97,25 €, quello della prerelease),
      // mentre la carta è il prodotto omonimo di sempre (1,21 €, TCGplayer 4,38 €).
      // Il prodotto resta alle versioni speciali: si corregge solo per la carta (own), non in "fix", che vale per tutte.
      const older = olderCopy(c, id, p);
      if (older) {
        (own[c.id] ||= {})[id] = older;
        stats.own++;
        const q = byId.get(older);
        log.push(`${c.id} ${c.name} (${c.localId}): ${id} "${p.full}" esp. ${p.exp}, aggiunto a Cardmarket il ${p.added.slice(0, 10)}, di una versione speciale -> ${older} "${q.full}" per la carta`);
        return null;
      }
      const right = findRight(c, id);
      // Il prodotto è di un'altra carta del set, e lo dice il numero di CardTrader (27 dicembre 2026, dall'utente: Rayquaza ☆
      // 107/107 aveva il prodotto di Rayquaza 22/107, Pikachu Star 104/110 quello di Pikachu 78/110, Crobat cristallo 147/144
      // di Skyridge quello del Crobat comune 6/144). Si guarda prima del prodotto giusto: anche quando quello si trova solo
      // con nome e attacchi (CardTrader non lo collega) la carta non tiene il prodotto dell'altra. Se non si trova, meglio
      // nessun prezzo che quello di un'altra carta.
      const other = numberOwner(c, id);
      if (other) {
        const mine = right && !takenByOther(c, right) ? right : bestOfNamesakes(c, id) ?? byNumberAndName(c, id) ?? byNeighbours(c, id);
        return { reason: `prodotto di ${other} per CardTrader (numero ${ctByProduct.get(id).number})`, right: mine || 0, byNumber: true };
      }
      if (!same) {
        if (right) return { reason: "nome o attacchi diversi", right };
        // CardTrader non dice il numero del prodotto, ma nome e attacchi sono di un'altra carta del set (Pikachu EX XY84 per
        // Pikachu XY202) e il prodotto della carta si riconosce tra gli omonimi.
        const best = list.some((x) => x.id !== c.id && hasNameAndMove(x, p)) ? bestOfNamesakes(c, id) : null;
        if (best) return { reason: "nome o attacchi diversi", right: best };
        return otherCard(c.name, p.full) ? { reason: "carta diversa", right: 0 } : null;
      }
      if (!right) return null;
      if (home.size > 0 && !home.has(p.exp)) return { reason: "altra espansione", right };
      // Stessa carta nella stessa espansione ma numero diverso su CardTrader: es. due Mewtwo delle promo XY.
      const bp = ctByProduct.get(id);
      if (bp && !ctNumbers(id).includes(cardNumber(c.localId)) && ctFor(c).includes(right)) {
        return { reason: `numero ${bp.number} su CardTrader`, right };
      }
      // CardTrader dà alla carta un altro prodotto col suo numero, e di questo, che è anche di un'omonima, non dice il numero.
      if (!bp && ctFor(c).includes(right) && list.some((x) => x.cm === id && sameCard(x, p) && !samePrint(cardNumber(x.localId), cardNumber(c.localId)))) {
        return { reason: "prodotto condiviso con un'omonima", right };
      }
      // Il prodotto di un'altra stampa della stessa carta (28 dicembre 2026): Salamence 19/97 di EX Dragon 157,93 € con TCGplayer a
      // 3,69 €, Slowpoke & Psyduck GX 218 76,58 € con TCGplayer a 409,54 €, Fuecoco 029 di Scintille Folgoranti 9 € invece di
      // 0,11. CardTrader ha un altro prodotto col numero della carta, e quello di oggi lo mette in un'espansione fuori dal set o
      // non lo conosce affatto; in questo caso serve anche un attacco uguale (le energie no: Metal Energy 122 di HeartGold).
      // Il prodotto resta alle versioni speciali della carta: si corregge solo per lei (own), come olderCopy.
      // Mai il prodotto più nuovo di un'altra sua versione: CardTrader può non conoscere ancora quello di oggi (Pikachu 225 delle
      // promo SV: 838393 è del premio ai vincitori dei Mondiali 2025, la carta resta al suo 832224).
      const ctExp = ctExpOf(id);
      if (ctFor(c).includes(right) && !newerVersion(c, byId.get(right), p) && (ctExp === undefined ? hasNameAndMove(c, p) : ctExps.size > 0 && !ctExps.has(ctExp))) {
        (own[c.id] ||= {})[id] = right;
        stats.own++;
        stats.print++;
        const q = byId.get(right);
        const where = ctExp === undefined ? "sconosciuto a CardTrader" : `per CardTrader in un'altra espansione (${ctExpNames.get(ctExp) ?? ctExp})`;
        log.push(`${c.id} ${c.name} (${c.localId}): ${id} "${p.full}" esp. ${p.exp}, di un'altra stampa, ${where} -> ${right} "${q.full}" per la carta (stampa giusta)`);
      }
      return null;
    }

    /** I numeri che CardTrader dà al prodotto nella sua espansione: di solito uno. */
    function ctNumbers(id) {
      const bp = ctByProduct.get(id);
      return (ctManyNumbers.get(id) ?? (bp ? [bp.number] : [])).map(cardNumber);
    }

    /**
     * L'altra carta del set a cui CardTrader dà il prodotto [id] col suo numero, se il prodotto è davvero suo; null se non c'è o
     * è [c]. "43a" e "43" sono la stessa carta in due stampe: non contano. Un prodotto che CardTrader collega a più numeri
     * dell'espansione non è di nessuno: ne resterebbe solo l'ultimo letto, e una carta giusta perderebbe il suo.
     */
    function numberOwner(c, id) {
      const bp = ctByProduct.get(id);
      if (!bp || !ctExps.has(bp.exp) || ctManyNumbers.has(id)) return null;
      const number = cardNumber(bp.number);
      if (samePrint(number, cardNumber(c.localId))) return null;
      return list.find((x) => x.id !== c.id && cardNumber(x.localId) === number && isOwner(x, id, number))?.id ?? null;
    }

    /**
     * true se il prodotto [id] è della carta [x], che su CardTrader ha il numero [number]: lo usa già, oppure ne ha il nome e
     * almeno un attacco e CardTrader numera altrove il prodotto che usa. Il nome da solo non basta (allenatori, energie): se
     * CardTrader mette sullo stesso numero il prodotto normale e quello della full art, la full art perderebbe il suo. Se [x]
     * non ha un prodotto, o CardTrader non lo numera, il numero di [id] può essere un errore: non si toglie niente a nessuno.
     */
    function isOwner(x, id, number) {
      if (links(x).includes(id)) return true;
      if (!hasNameAndMove(x, byId.get(id))) return false;
      const mine = ctByProduct.get(x.cm);
      return !!mine && !(ctExps.has(mine.exp) && cardNumber(mine.number) === number);
    }

    /** true se il prodotto [id], trovato per [c] solo con nome e attacchi, è già il prodotto giusto di un'altra carta del set. */
    function takenByOther(c, id) {
      if (ctFor(c).includes(id)) return false;
      const p = byId.get(id);
      return (
        numberOwner(c, id) !== null ||
        list.some((x) => x.id !== c.id && links(x).includes(id) && sameCard(x, p) && !samePrint(cardNumber(x.localId), cardNumber(c.localId)))
      );
    }

    /** Espansione CardTrader del prodotto, anche quando CardTrader non gli dà un numero. */
    function ctExpOf(id) {
      return ctByProduct.get(id)?.exp ?? ctNoNumber.get(id);
    }

    /** false se CardTrader dà al prodotto [id] un numero che non è quello della carta. */
    function maybeMine(c, id) {
      const bp = ctByProduct.get(id);
      return !bp || ctNumbers(id).some((n) => samePrint(n, cardNumber(c.localId)));
    }

    /**
     * Il prodotto della carta tra più omonimi con gli stessi attacchi nelle espansioni di casa, quando quello che ha è di
     * un'altra: findRight non sceglie. Fuori quelli che CardTrader numera diversamente e quelli di altre carte; poi, finché sono
     * più d'uno: quelli dell'espansione Cardmarket con più carte del set (Pikachu XY202 nelle promo XY, non quello delle promo
     * giapponesi XY-P), quelli che CardTrader ha nel set, quello che c'era anni prima degli altri (Crobat 147 di Skyridge:
     * 275405, non 362906 aggiunto nel 2018). null se ne resta più d'uno.
     */
    function bestOfNamesakes(c, wrong) {
      let cand = [];
      for (const e of home) {
        for (const p of byExpName.get(`${e}|${cardName(c.name)}`) || []) {
          if (p.id !== wrong && hasNameAndMove(c, p) && maybeMine(c, p.id) && !takenByOther(c, p.id)) cand.push(p);
        }
      }
      for (const better of [(p) => p.exp === mainExp, (p) => ctExps.has(ctExpOf(p.id))]) {
        if (cand.length > 1 && cand.some(better)) cand = cand.filter(better);
      }
      if (cand.length > 1) cand = cand.filter((p) => cand.every((q) => q === p || yearsAfter(p, q) >= OLDER_COPY_YEARS));
      return cand.length === 1 ? cand[0].id : null;
    }

    /**
     * Il prodotto di una carta senza attacchi (energie) che ha quello di un'altra: l'unico col suo nome nell'espansione
     * Cardmarket delle carte col numero prima e dopo, e che CardTrader ha nel set. Le energie base 164-172 di Sole e Luna stanno
     * tutte in un'espansione a parte, ma TCGdex dà alla 168 e alla 171 il prodotto delle segrete 162 e 163.
     */
    function byNeighbours(c, wrong) {
      if (movesOf(c).size > 0) return null;
      const n = cardNumber(c.localId);
      if (!/^\d+$/.test(n)) return null;
      const near = [Number(n) - 1, Number(n) + 1].map((k) => {
        const x = list.find((y) => cardNumber(y.localId) === String(k));
        const p = x && byId.get(x.cm);
        return p && sameCard(x, p) ? p.exp : null;
      });
      if (near[0] === null || near[0] !== near[1]) return null;
      const cand = (byExpName.get(`${near[0]}|${cardName(c.name)}`) || []).filter(
        (p) => p.id !== wrong && !users.has(p.id) && ctExps.has(ctExpOf(p.id)) && maybeMine(c, p.id),
      );
      return cand.length === 1 ? cand[0].id : null;
    }

    /** L'unico prodotto CardTrader col numero e il nome della carta, anche se gli attacchi di TCGdex sono scritti diversi. */
    function byNumberAndName(c, wrong) {
      const out = new Set();
      for (const e of ctExps) {
        for (const cm of ctByNumber.get(`${e}|${cardNumber(c.localId)}`) || []) {
          if (cm !== wrong && byId.has(cm) && byId.get(cm).name === cardName(c.name)) out.add(cm);
        }
      }
      return out.size === 1 ? [...out][0] : null;
    }

    /** Prodotti dei blueprint CardTrader con il numero della carta, nelle espansioni del set. */
    function ctFor(c) {
      const out = new Set();
      for (const e of ctExps) for (const cm of ctByNumber.get(`${e}|${cardNumber(c.localId)}`) || []) out.add(cm);
      return [...out].filter((cm) => byId.has(cm) && sameCard(c, byId.get(cm)));
    }

    /**
     * La carta a cui appartiene un prodotto usato da 3 o più carte del set: quella che CardTrader collega col numero o, se
     * CardTrader non lo dice, una carta del set con lo stesso nome (e attacchi) del prodotto (Gym Heroes ne ha due «Erika»,
     * la holo 16 e la 100: il prodotto è di una delle due, comunque non di «Erika's Bellsprout»). null se non si sa.
     */
    function sharedOwner(id, p) {
      const who = users.get(id);
      if (!who || who.size < 3) return null;
      const bp = ctByProduct.get(id);
      if (bp && ctExps.has(bp.exp)) {
        const byNumber = list.filter((x) => cardNumber(x.localId) === cardNumber(bp.number));
        if (byNumber.length === 1) return byNumber[0].id;
      }
      return list.find((x) => sameCard(x, p))?.id ?? null;
    }

    /**
     * Il prodotto della carta per una sua variante col prodotto sbagliato [wrong]: quello principale (corretto, se TCGdex
     * l'aveva sbagliato), purché sia della carta e non di un'altra stampa: mai uno che CardTrader collega a un'espansione
     * fuori dal set (promo, prerelease). null se non c'è.
     */
    function ownProduct(c, wrong) {
      const mine = own[c.id]?.[c.cm] ?? (fix[c.id] && c.cm in fix[c.id] ? fix[c.id][c.cm] : c.cm);
      if (!(mine > 0) || mine === wrong || !byId.has(mine) || !sameCard(c, byId.get(mine))) return null;
      const bp = ctByProduct.get(mine);
      if (bp && ctExps.size > 0 && !ctExps.has(bp.exp)) return null;
      return mine;
    }

    /**
     * Prodotto principale [p] aggiunto a Cardmarket anni dopo un altro con lo stesso nome e gli stessi attacchi nella stessa
     * espansione, per una carta che ha versioni con timbro o foil speciali: è il prodotto di una di quelle (prerelease,
     * League...), e la carta è quello di prima. Solo se CardTrader non collega già [p] al numero della carta.
     */
    function olderCopy(c, id, p) {
      if (yearAdded(p) === null) return null;
      const special = (c.vd || []).some((v) => /\|(stamp|foil):/.test(v) && !/\|stamp:1st-edition/.test(v));
      if (!special) return null;
      // Stesso nome e stessi attacchi del prodotto della carta (il nome della carta non sempre è uguale: «Garchomp C»
      // contro «Garchomp [C] Lv.62»), e attacchi della carta.
      const moves = (c.attacks || []).concat(c.abilities || []).map(norm);
      if (p.moves.length === 0 || !p.moves.some((m) => moves.includes(m))) return null;
      const before = (byExpName.get(`${p.exp}|${p.name}`) || []).filter((q) => {
        return q.id !== id && q.moves.join("|") === p.moves.join("|") && yearsAfter(q, p) >= OLDER_COPY_YEARS;
      });
      if (before.length !== 1) return null;
      const ct = ctFor(c);
      if (ct.includes(id)) return null;
      return before[0].id;
    }

    /** Il prodotto giusto: per numero su CardTrader, o l'unico con nome e attacchi uguali nel set. */
    function findRight(c, wrong, exps = home) {
      const byNumber = ctFor(c).filter((id) => id !== wrong);
      if (byNumber.length === 1) return byNumber[0];
      if (byNumber.length > 1) return null;
      const cand = [];
      for (const e of exps) for (const p of byExpName.get(`${e}|${cardName(c.name)}`) || []) if (p.id !== wrong && sameCard(c, p)) cand.push(p);
      // Solo se gli attacchi la distinguono: senza (allenatori, energie) non si può sapere quale sia.
      if (cand.length === 1 && cand[0].moves.length > 0 && (c.attacks || []).length + (c.abilities || []).length > 0) return cand[0].id;
      return null;
    }
  }
  log.push(...byHand.stale());

  /**
   * La tabella a mano per findFixes: fix(c) applica alla carta le sue righe di «carte» e dà i prodotti sistemati (0 = carta senza prodotto), keeps(c, id)
   * dice se il prodotto è confermato, stale() le righe «!» di quelle che non servono più o non si possono usare.
   */
  function handTable(table, known) {
    const rows = (part) => Object.entries(table?.[part] ?? {}).flatMap(([card, list]) => (Array.isArray(list) ? list : [list]).map((x) => ({ card, ...x })));
    const fixes = rows("carte").map((x) => ({ card: x.card, from: Number(x.da) || 0, to: Number(x.a) }));
    const kept = rows("conferma").map((x) => ({ card: x.card, id: Number(x.prodotto) }));
    const used = new Set();
    return {
      fix(c) {
        const mine = fixes.filter((x) => x.card === c.id && known.has(x.to) && (x.from ? links(c).includes(x.from) : links(c).length === 0));
        for (const x of mine) {
          used.add(x);
          (fix[c.id] ||= {})[x.from] = x.to;
          stats.manual++;
          log.push(`${c.id} ${c.name} (${c.localId}): ${x.from ? `${x.from} "${known.get(x.from)?.full ?? "non è nel catalogo"}"` : "senza prodotto"} -> ${x.to} "${known.get(x.to).full}" (a mano)`);
        }
        return new Set(mine.map((x) => x.from));
      },
      keeps(c, id) {
        const row = kept.find((x) => x.card === c.id && x.id === id);
        if (row) used.add(row);
        return !!row;
      },
      stale: () => [
        ...fixes.filter((x) => !used.has(x)).map((x) => `! cardmarket-a-mano.json: ${x.card} ${x.from} -> ${x.to} non applicata (${known.has(x.to) ? "TCGdex non dà più quel prodotto: si può togliere" : "il prodotto giusto non è nel catalogo Cardmarket"})`),
        ...kept.filter((x) => !used.has(x)).map((x) => `! cardmarket-a-mano.json: conferma ${x.card} ${x.id} non usata (TCGdex non dà più quel prodotto: si può togliere)`),
      ],
    };
  }

  // Ogni Gold Star in una riga, anche quelle a posto: il registro dice col nome Cardmarket che prodotto ha ognuna.
  const show = (id) => (byId.has(id) ? `${id} "${byId.get(id).full}"` : id ? `${id} (non è nel catalogo)` : "nessuno");
  for (const c of cards) {
    if (!isGoldStar(c.name)) continue;
    const now = own[c.id]?.[c.cm] ?? fix[c.id]?.[c.cm || 0] ?? c.cm;
    const ok = byId.has(now) && sameCard(c, byId.get(now));
    stats.stars++;
    if (ok) stats.starsOk++;
    log.push(`${ok ? "" : "! "}Gold Star ${c.id} ${c.name} (${c.localId}): ${show(c.cm)} -> ${show(now)}${now && now === c.cm ? " (invariato)" : ""}`);
  }
  return { fix, own, stats, log };
}

/** Le righe di conteggio in fondo al registro, da guardare la mattina dopo. */
export function countLines(stats) {
  return [
    `Gold Star: ${stats.starsOk} su ${stats.stars} col loro prodotto`,
    `prodotti di un'altra carta tolti (per CardTrader): ${stats.notMine}, sostituiti: ${stats.replaced}`,
    `stampa giusta: ${stats.print}`,
    `varianti Gym: ${stats.gym}`,
    `sigle SP e Unown: ${stats.tags}`,
    `espansione a mano: ${stats.homeByHand}`,
    `a mano: ${stats.manual}`,
  ];
}

/**
 * true se il prodotto della carta si riconosce per la sigla di un Pokémon SP o la lettera di un Unown, che TCGdex scrive senza
 * parentesi quadre; non gli Unown dei set Neo ("Unown [A]") e di EX Forze Segrete, che si trovavano già.
 */
function foundByTag(card, product) {
  const tag = SP_TAG.test(product.full) || /^Unown \[[A-Z!?]\]/.test(product.full);
  return tag && product.name !== "unown" && !String(card.name).includes("[");
}

/** La tabella a mano dei prodotti Cardmarket: «carte» (carta -> prodotto giusto) e «conferma» (carta -> prodotto da non togliere). */
export const MANUAL_PATH = new URL("../dati/cardmarket-a-mano.json", import.meta.url);

/** Legge la tabella a mano. Se manca o è scritta male il job va avanti senza, con una riga «!» per il registro. */
export async function loadManual(file = MANUAL_PATH, read = (f) => fs.readFile(f, "utf8")) {
  const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const okRows = (x, ok) => x === undefined || (isObject(x) && Object.values(x).every((l) => Array.isArray(l) && l.every((y) => isObject(y) && ok(y))));
  try {
    const table = JSON.parse(await read(file));
    if (!isObject(table) || !okRows(table.carte, (y) => Number(y.da) >= 0 && Number(y.a) > 0) || !okRows(table.conferma, (y) => Number(y.prodotto) > 0)) {
      throw new Error("righe scritte male");
    }
    return { manual: table, warning: null };
  } catch (e) {
    return { manual: null, warning: `! cardmarket-a-mano.json non letta (${String(e?.message ?? e).slice(0, 80)}): prodotti a mano non applicati` };
  }
}

/** "43a" e "43": la stessa carta in due stampe. */
function samePrint(a, b) {
  const digits = (x) => x.replace(/(\d)[a-z]+$/, "$1");
  return digits(a) === digits(b);
}

/** true se TCGdex dà già il prodotto [right] a un'altra versione della carta, ed è arrivato su Cardmarket dopo il prodotto [p]. */
function newerVersion(c, right, p) {
  return links(c).includes(right.id) && right.added > p.added;
}

/** Prodotti Cardmarket di una carta: quello principale e quelli delle varianti. */
function links(c) {
  return [...new Set([c.cm, ...(c.variants || [])].filter((x) => Number.isFinite(x) && x > 0))];
}

/** Prezzi del listino Cardmarket per i prodotti giusti, con i nomi dei campi di TCGdex. */
export function pricesFor(guide, ids) {
  const want = new Set(ids);
  const g = {};
  for (const row of guide.priceGuides || []) {
    if (!want.has(Number(row.idProduct))) continue;
    const out = {};
    for (const [k, v] of Object.entries(row)) if (k !== "idProduct" && k !== "idCategory" && typeof v === "number") out[k] = v;
    g[row.idProduct] = out;
  }
  return g;
}

async function json(url) {
  const res = await fetchRetry(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/**
 * Blueprint CardTrader di tutte le espansioni Pokémon: prodotto Cardmarket -> {exp, number};
 * [expNames]: espansione -> nome (per i set che TCGdex non collega a nessun prodotto); [noNumber]: prodotto -> espansione dei
 * blueprint senza numero; [manyNumbers]: prodotto -> numeri, se nella stessa espansione è collegato a più carte ("43" e "43a"
 * sono una carta sola).
 */
export async function ctProducts(ct, expNames = new Map(), noNumber = new Map(), manyNumbers = new Map()) {
  const out = new Map();
  const gameId = await ct.pokemonGameId();
  for (const e of await ct.expansions(gameId)) {
    expNames.set(e.id, e.name);
    let bps = [];
    try {
      bps = await ct.blueprints(e.id);
    } catch {
      continue;
    }
    const numbers = new Map();
    for (const bp of bps) {
      const number = blueprintNumber(bp);
      if (!number) {
        for (const id of bp.card_market_ids || []) noNumber.set(Number(id), e.id);
        continue;
      }
      for (const id of (bp.card_market_ids || []).map(Number)) {
        out.set(id, { exp: e.id, number });
        const all = numbers.get(id) || [];
        if (!all.some((n) => cardNumber(n) === cardNumber(number))) numbers.set(id, [...all, number]);
      }
    }
    for (const [id, all] of numbers) {
      if (all.some((n) => !samePrint(cardNumber(n), cardNumber(all[0])))) manyNumbers.set(id, all);
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cacheFile, outFile = "cardmarket.json"] = process.argv.slice(2);
  const cards = Object.values(JSON.parse(await fs.readFile(cacheFile, "utf8")));
  const [products, guide] = [(await json(PRODUCTS)).products, await readGuide(6)];
  let ctMap = new Map();
  const ctExpNames = new Map();
  const ctNoNumber = new Map();
  const ctManyNumbers = new Map();
  if (process.env.CARDTRADER_TOKEN) {
    const { CardTrader } = await import("./cardtrader.js");
    ctMap = await ctProducts(new CardTrader({ token: process.env.CARDTRADER_TOKEN, cacheDir: process.env.CT_CACHE || null }), ctExpNames, ctNoNumber, ctManyNumbers);
  }
  // Nomi inglesi dei set TCGdex: per trovare l'espansione CardTrader dei set senza prodotti.
  let setNames = {};
  try {
    setNames = Object.fromEntries((await json("https://api.tcgdex.net/v2/en/sets")).map((s) => [s.id, s.name]));
  } catch (err) {
    console.log(`nomi dei set TCGdex non letti: ${err.message}`);
  }
  const { manual, warning } = await loadManual();
  const { fix, own, stats, log } = findFixes(cards, products, ctMap, { setNames, ctExpNames, ctNoNumber, ctManyNumbers, manual });
  const ids = Object.values(fix).flatMap((m) => Object.values(m)).filter((x) => x > 0);
  // "own" lo legge cm-prezzi.js (le app lo ignorano): i prezzi dei suoi prodotti arrivano col file dei prezzi.
  const out = { v: 1, updated: new Date().toISOString(), fix, own, g: pricesFor(guide, ids) };
  await fs.writeFile(outFile, JSON.stringify(out));
  console.log(log.join("\n"));
  if (warning) console.log(warning);
  // In una riga sola, che job-notte.sh riporta con le righe «!» in stato/cardmarket.json (ne tiene quaranta in tutto).
  console.log(`conteggi: ${countLines(stats).join("; ")}`);
  console.log(
    `carte ${stats.cards}, collegamenti ${stats.links}, sbagliati ${stats.wrong}: corretti ${stats.fixed}, senza prodotto giusto ${stats.unknown}; ` +
      `senza prodotto su TCGdex ${stats.missing}, trovati ${stats.added}; prodotto di una versione speciale ${stats.own}; ` +
      `blueprint CardTrader ${ctMap.size} (${ctNoNumber.size} senza numero, ${ctManyNumbers.size} su più numeri), listino del ${guide.createdAt}`,
  );
}
