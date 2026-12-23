// Carte per i giochi sui prezzi dell'app ("Più o meno", "Indovina il prezzo") e sfida della settimana uguale per tutti.
//
//   node prezzi/src/giochi.js <tcgdex-carte.json> <cartella con i cataloghi del job> <giochi.json>
// Nella cartella: onepiece.json, lorcana.json, dragonball.json, yugioh.json, sealed.json e i sigillati degli altri giochi
// (mancanti = saltati). File pubblicato in giochi/v1/giochi.json:
//   { v, day, listino, g: { pk|op|lc|db|yg|sl: [[id, nome, set, numero, foto, centesimi], ...] },
//     d: { giorno dal 1970: [domande] }, w: { settimana: [domande] },
//     dg: { giorno: { pk|op|lc|db|yg: [domande] } }, wg: { settimana: { gioco: [domande] } } }
// - g: per ogni gioco un campione di carte con un prezzo affidabile, lo stesso numero per fascia di prezzo (da 1 € a oltre
//   300 €), che cambia ogni notte. **Il prezzo è il valore del listino unico pubblicato** (dal 17 dicembre 2026, decisione
//   dell'utente: le sfide usano i valori del job così come sono, e il valore del job è il listino; prima qui c'era un calcolo
//   a sé, tendenza Cardmarket ÷ parte dell'epoca e stime CardTrader): il Near Mint della variante con cui si apre la scheda,
//   in inglese (carte Pokémon e dei giochi CardTrader, sigillati occidentali) o nella lingua del sigillato asiatico, lo
//   stesso numero che l'app mostra. Il listino della notte esce dopo la parte "cardmarket" che fa girare questo programma:
//   si usa quello pubblicato (di solito della notte prima), e il registro lo dice. Fuori le righe con «1 offerta», «2 offerte»,
//   «1 fonte» o indicative (listino-valori.js, UNSURE_LABELS). Restano le scelte delle carte di prima: Pokémon di TCGdex con
//   la foto; altri giochi con almeno 3 offerte CardTrader in inglese e la foto; sigillati con la foto non di un'inserzione.
//   Senza il listino (manifesto che non si legge o più vecchio di 3 giorni) il programma si ferma e non scrive nulla.
// - d, w: le domande della sfida del giorno e di quella della settimana (più difficile) con tutti i giochi ("modalità
//   estrema"); dg, wg: le stesse sfide con un gioco solo, a scelta di chi gioca. Si scelgono una volta sola e poi
//   restano ferme con i prezzi di quel giorno: tutti giocano le stesse domande con le stesse risposte.
//     { t: "hl", a: carta, b: carta }  "b vale di più o di meno di a?"
//     { t: "gp", c: carta, o: [quattro prezzi in centesimi] }  "quanto vale c?" (uno dei quattro è il suo)

import fs from "node:fs/promises";
import path from "node:path";
import { fetchRetry } from "./rete.js";
import { openListino, openingCents } from "./listino-valori.js";
import { DATI } from "./dati.js";

const TCGDEX_CARDS = "https://api.tcgdex.net/v2/en/cards";
const TCGDEX_SETS = "https://api.tcgdex.net/v2/en/sets";
const PUBLISHED = `${DATI}/giochi/v1/giochi.json`;
/** Il listino che leggono le app (LISTINO_CARTELLA di job-notte.sh): lo stesso valore delle schede. */
const LISTINO = `${DATI}/${process.env.LISTINO_CARTELLA || "listino/v1"}`;

/** Fasce di prezzo in centesimi: da ogni fascia lo stesso numero di carte, così non escono solo carte da 1 €. */
export const BANDS = [100, 300, 1000, 3000, 10000, 30000, Infinity];

/** Carte per fascia in ogni gioco, e da che prezzo (centesimi) una carta entra. */
const GAMES = {
  pk: { perBand: 150, min: 100 },
  op: { perBand: 70, min: 100 },
  lc: { perBand: 70, min: 100 },
  db: { perBand: 70, min: 100 },
  yg: { perBand: 70, min: 100 },
  sl: { perBand: 60, min: 1000 },
};

/**
 * Le due sfide uguali per tutti. Del giorno: 10 domande, coppie dove il più caro vale da 1,3 a 4 volte l'altro e prezzi
 * tra cui scegliere lontani da 1,6 a 2,2 volte. Della settimana, più difficile: 15 domande con anche i sigillati, coppie
 * vicine (da 1,1 a 1,5 volte) e prezzi vicini (da 1,25 a 1,45 volte). [games]: domande per gioco; [min]: da che prezzo
 * (centesimi) una carta entra, così sono carte che si riconoscono.
 */
export const CHALLENGES = {
  d: { games: { pk: 4, yg: 2, op: 2, lc: 1, db: 1 }, min: 500, ratio: [1.3, 4], step: [1.6, 2.2] },
  w: { games: { pk: 5, yg: 3, op: 2, lc: 2, db: 2, sl: 1 }, min: 1000, ratio: [1.1, 1.5], step: [1.25, 1.45] },
};

/**
 * Le stesse sfide con un gioco solo (0.9.176, richiesto dall'utente: "scegliere se giocare con un solo tcg ... oppure la
 * modalità estrema (tutti i tcg)"): chi sceglie un gioco ha le sue domande, tutte di quel gioco, con le stesse regole di
 * difficoltà e lo stesso numero di domande; nell'app valgono meno punti di quelle con tutti i giochi.
 */
export const SINGLE_GAMES = ["pk", "op", "lc", "db", "yg"];
export const singleRules = (kind, game) => {
  const rules = CHALLENGES[kind];
  return { ...rules, games: { [game]: Object.values(rules.games).reduce((a, b) => a + b, 0) } };
};

/** Numeri a caso ripetibili dal seme (mulberry32): stesso giorno = stesso campione. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const epochDay = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);

/** Settimana da lunedì, come Gamification.weekIndex nell'app (il 1/1/1970 era giovedì). */
export const weekIndex = (day) => Math.floor((epochDay(day) + 3) / 7);

function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const bandOf = (cents) => BANDS.findIndex((b) => cents < b);

/** Lo stesso numero di carte per fascia di prezzo ([perBand]), a caso; le fasce povere danno quelle che hanno. */
export function sample(cards, perBand, rand) {
  const bands = BANDS.map(() => []);
  for (const c of cards) bands[bandOf(c[5])].push(c);
  return bands.flatMap((b) => shuffle(b, rand).slice(0, perBand));
}

/**
 * Carte Pokémon: quelle di TCGdex col nome e la foto, col valore Near Mint inglese del listino ([listino] = il file
 * "pokemon-en" letto da listino-valori.js) da 1 € in su e sicuro (openingCents).
 */
export function pokemonCards({ cards = {}, images = [], sets = [], listino }) {
  const img = new Map(images.filter((c) => c.image).map((c) => [c.id, c.image]));
  const setName = new Map(sets.map((s) => [s.id, s.name]));
  const out = [];
  for (const c of Object.values(cards)) {
    const i = img.get(c.id);
    if (!i || !c.name) continue;
    const p = openingCents(listino, c.id, 100);
    if (p === null) continue;
    out.push([c.id, c.name, setName.get(c.set) ?? "", decodeURIComponent(String(c.localId ?? "")), i, p]);
  }
  return out;
}

const ODD = /errata|misprint|wrong text|sample|error card/i;

/** Oltre questo valore (centesimi) una carta dei giochi CardTrader resta fuori: prezzi da collezionisti, non si riconoscono. */
const CT_MAX = 2000000;

/**
 * Carte di un gioco CardTrader con la foto e almeno 3 offerte CardTrader in inglese, col valore Near Mint inglese del listino
 * ([listino] = il file "<gioco>-en") da 1 € a 20.000 €.
 */
export function ctCards(data, prefix, listino) {
  const setName = new Map((data?.sets ?? []).map((s) => [s.id, s.name]));
  const out = [];
  for (const c of data?.cards ?? []) {
    const [, n] = c.en ?? [];
    if (!(n >= 3) || !c.img || !c.n) continue;
    const set = [setName.get(c.s), c.v && c.v !== c.r ? c.v : null].filter(Boolean).join(" · ");
    // Carte con errori di stampa e campioni (CardTrader: "Pre-Errata Cards", "wrong text", foto con "SAMPLE"): fuori, non si riconoscono.
    if (ODD.test(set)) continue;
    const p = openingCents(listino, `${prefix}:${c.id}`, 100);
    if (p === null || p > CT_MAX) continue;
    out.push([`${prefix}:${c.id}`, c.n, set, c.num ?? "", `ct:${c.img}`, p]);
  }
  return out;
}

/**
 * Sigillati (di tutti i giochi) con una foto che non sia di un'inserzione, col valore del listino da 10 € in su: [catalogs] =
 * [catalogo, file del listino per lingua] con [file](lingua) = il file "sealed-<gioco>-<lingua>" letto (null = non c'è).
 * Lingua: quella del prodotto asiatico ("l" del catalogo), l'inglese per gli occidentali (valgono in ogni lingua occidentale).
 */
export function sealedCards(catalogs) {
  const out = [];
  for (const [data, file] of catalogs) {
    for (const p of data?.p ?? []) {
      if (!p.img || !p.n || p.t === "object" || p.ia || p.img.includes("ebayimg")) continue;
      const v = openingCents(file(p.l || "en"), `sl:${p.id}`, 1000);
      if (v === null) continue;
      const img = p.img.startsWith("tp:") || p.img.startsWith("http") ? p.img : `ct:${p.img}`;
      out.push([`sl:${p.id}`, p.n, "", "", img, v]);
    }
  }
  return out;
}

/**
 * I quattro prezzi tra cui scegliere per una carta da [price] centesimi: il suo e tre sbagliati, ognuno il precedente per
 * un fattore tra [lo] e [hi], col giusto in una posizione a caso. Gli sbagliati sono tondi quanto il giusto (se il giusto è
 * "150,00 €" e gli altri "71,43 €" si capisce subito). Stessa regola in PriceGames.kt.
 */
export function priceOptions(price, rand, [lo, hi] = CHALLENGES.d.step) {
  const k = Math.floor(rand() * 4);
  const f = lo + rand() * (hi - lo);
  const step = price % 100 === 0 ? 100 : price % 10 === 0 ? 10 : 1;
  const out = [];
  for (let i = 0; i < 4; i++) {
    if (i === k) { out.push(price); continue; }
    let v = Math.max(step, Math.round((price * f ** (i - k)) / step) * step);
    while (out.includes(v) || v === price) v += step;
    out.push(v);
  }
  return out;
}

/**
 * Le domande di una sfida ([rules] = una voce di [CHALLENGES]): per ogni gioco metà "più o meno" e metà "indovina il
 * prezzo", mescolate.
 */
export function challengeRounds(pool, rand, rules) {
  const rounds = [];
  let kind = 0;
  const [lo, hi] = rules.ratio;
  for (const [game, n] of Object.entries(rules.games)) {
    const cards = shuffle((pool[game] ?? []).filter((c) => c[5] >= rules.min), rand);
    const used = new Set();
    const take = (ok = () => true) => {
      const c = cards.find((x) => !used.has(x[0]) && ok(x));
      if (c) used.add(c[0]);
      return c;
    };
    for (let i = 0; i < n; i++) {
      if (kind++ % 2 === 0) {
        const a = take();
        const b = a && take((x) => { const r = Math.max(x[5], a[5]) / Math.min(x[5], a[5]); return r >= lo && r <= hi; });
        if (a && b) rounds.push({ t: "hl", a, b });
      } else {
        const c = take();
        if (c) rounds.push({ t: "gp", c, o: priceOptions(c[5], rand, rules.step) });
      }
    }
  }
  return shuffle(rounds, rand);
}

/**
 * Il file dei giochi del giorno [day]. Le sfide di ieri, oggi e domani ("d": giorno dal 1970 -> domande) e delle loro
 * settimane ("w": settimana -> domande): chi è in un altro fuso o apre l'app prima del giro della notte trova comunque la
 * sua. Una sfida già nel file pubblicato ([previous]) resta com'è, con i prezzi del giorno in cui è nata.
 */
export function buildGames({ day, pokemon = [], ct = {}, sealed = [], previous = null, listino = null }) {
  const today = epochDay(day);
  const all = { pk: pokemon, ...ct, sl: sealed };
  const g = {};
  const rand = seeded(today);
  for (const [game, { perBand, min }] of Object.entries(GAMES)) {
    const cards = (all[game] ?? []).filter((c) => c[5] >= min);
    if (cards.length) g[game] = sample(cards, perBand, rand);
  }
  const d = {}, w = {}, dg = {}, wg = {};
  // Le sfide di un gioco solo: quelle già pubblicate restano, le altre nascono ora (un gioco senza carte resta fuori).
  const single = (kind, period, before) => {
    const out = {};
    SINGLE_GAMES.forEach((game, i) => {
      const rounds = before?.[game]?.length
        ? before[game]
        : challengeRounds(all, seeded(period * 15485863 + (i + 1) * 1009 + (kind === "d" ? 3 : 4)), singleRules(kind, game));
      if (rounds.length) out[game] = rounds;
    });
    return out;
  };
  for (const n of [today - 1, today, today + 1]) {
    d[n] = previous?.d?.[n]?.length ? previous.d[n] : challengeRounds(all, seeded(n * 7919 + 1), CHALLENGES.d);
    dg[n] = single("d", n, previous?.dg?.[n]);
    const k = Math.floor((n + 3) / 7);
    w[k] ??= previous?.w?.[k]?.length ? previous.w[k] : challengeRounds(all, seeded(k * 104729 + 2), CHALLENGES.w);
    wg[k] ??= single("w", k, previous?.wg?.[k]);
  }
  // Di che giorno è il listino da cui vengono i prezzi del campione (solo informazione: l'app non lo legge).
  return { v: 1, day, ...(listino ? { listino } : {}), g, d, w, dg, wg };
}

const readJson = (f) => fs.readFile(f, "utf8").then(JSON.parse).catch(() => null);
async function getJson(url) {
  const r = await fetchRetry(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/** Il file pubblicato: null se non c'è ancora (404); un errore se non si riesce a sapere (la sfida non va rifatta a metà settimana). */
async function published() {
  const r = await fetchRetry(`${PUBLISHED}?t=${Date.now()}`);
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new Error(`giochi.json pubblicato: HTTP ${r.status}`);
  return r.json();
}

/** I file del listino dei giochi CardTrader e dei sigillati, coi cataloghi della cartella del job. */
const CT_FILES = [["onepiece.json", "op", "onepiece"], ["lorcana.json", "lc", "lorcana"], ["dragonball.json", "db", "dragonball"], ["yugioh.json", "yg", "yugioh"]];
const SEALED_FILES = [["sealed.json", "pokemon"], ["onepiece-sealed.json", "onepiece"], ["lorcana-sealed.json", "lorcana"], ["dragonball-sealed.json", "dragonball"], ["yugioh-sealed.json", "yugioh"]];

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cardsFile, dir, out] = process.argv.slice(2);
  const day = process.env.GIOCHI_GIORNO || new Date().toISOString().slice(0, 10);
  const [images, sets, listino, previous] = await Promise.all([getJson(TCGDEX_CARDS), getJson(TCGDEX_SETS), openListino(LISTINO, day), published()]);
  const missing = [];
  const fileOf = async (name) => {
    const f = await listino.file(name);
    if (!f) missing.push(`${name} ${listino.why(name) ?? "non nel manifesto"}`);
    return f;
  };
  const pokemon = pokemonCards({ cards: (await readJson(cardsFile)) ?? {}, images, sets, listino: await fileOf("pokemon-en") });
  const ct = {};
  for (const [file, prefix, game] of CT_FILES) {
    const data = await readJson(path.join(dir, file));
    ct[prefix] = data ? ctCards(data, prefix, await fileOf(`${game}-en`)) : [];
  }
  const catalogs = [];
  for (const [file, game] of SEALED_FILES) {
    const data = await readJson(path.join(dir, file));
    if (!data) continue;
    const files = {};
    for (const lang of new Set((data.p ?? []).map((p) => p.l || "en"))) files[lang] = await fileOf(`sealed-${game}-${lang}`);
    catalogs.push([data, (lang) => files[lang] ?? null]);
  }
  const sealed = sealedCards(catalogs);
  const games = buildGames({ day, pokemon, ct, sealed, previous, listino: listino.day });
  if (!games.g.pk?.length) throw new Error("nessuna carta Pokémon: file non scritto");
  await fs.writeFile(out, JSON.stringify(games));
  const fresh = (now, before) => Object.keys(now).filter((k) => !before?.[k]?.length).length;
  const from = `prezzi dal listino del ${listino.day}${listino.age > 0 ? ` (pubblicato, quello di stanotte esce dopo)` : ""}, regole ${listino.rules}${missing.length ? `; non nel listino: ${missing.join(", ")}` : ""}`;
  console.log(`Giochi: ${Object.entries(games.g).map(([k, v]) => `${k} ${v.length}`).join(", ")} (candidate: pk ${pokemon.length}, ${Object.entries(ct).map(([k, v]) => `${k} ${v.length}`).join(", ")}, sl ${sealed.length}); sfide del giorno nuove ${fresh(games.d, previous?.d)}, della settimana nuove ${fresh(games.w, previous?.w)}; per gioco: ${Object.entries(games.dg).map(([k, v]) => `${k} ${Object.keys(v).join("/")}`).join(", ")}; ${from}`);
}
