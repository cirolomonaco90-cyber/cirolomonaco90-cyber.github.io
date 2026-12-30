// Catalogo «Topps» (22 novembre 2026, richiesto dall'utente: "Voglio inserire anche le Topps nell'app ... tutte nella categoria
// Topps"). Per ora le Topps Pokémon 1999-2004: l'elenco delle carte è prezzi/dati/topps-pokemon.json (scripts/topps-elenco.py,
// dalla guida di Elite Fourum), i prezzi e le foto vengono dalle inserzioni eBay (Browse API ufficiale): nessun mercato delle
// carte che usiamo (CardTrader, Cardmarket, TCGplayer) ha le Topps.
//
// Ogni notte (parte "cardmarket" del job, dopo i prezzi eBay degli altri prodotti) si cercano a rotazione al massimo
// TOPPS_EBAY_MAX carte: una ricerca per carta (set + numero) su eBay USA per i set usciti in inglese, che dice i prezzi delle
// carte inglesi, e per i set usciti anche in altre lingue (campo "l" dell'elenco: Series 1, Series 2 europea, Johto Series 3)
// una su eBay.it per quelle lingue, scritte nel titolo. Le lingue dei set vengono dall'elenco (fonti di catalogo,
// scripts/topps-elenco.py), mai dalle inserzioni: un prezzo in una lingua che il set non ha resta fuori dal catalogo.
// I titoli si dividono per versione (normale, foil argento, foil arcobaleno; nei Chrome Standard, Spectra, Sparkle, Tekno),
// lingua e voto delle gradate.
// Le risposte restano nello stato pubblicato (prezzi/v1/topps-ebay.json) fino alla ricerca dopo, come per i prezzi eBay.
// Il catalogo esce nello stesso formato dei giochi CardTrader (onepiece.js): l'app lo legge con lo stesso codice.
//
//   EBAY_APP_ID=... EBAY_CERT_ID=... node prezzi/src/topps.js <topps-pokemon.json> <topps-ebay.json> <topps.json> [ricerche]
import fs from "node:fs/promises";
import { Ebay, isBundle } from "./ebay.js";
import { round2 } from "./stats.js";
import { nameLike } from "./somiglianza.js";
import { gradeOf, priceOf, itemKey, NOT_A_CARD, WORN, isWorn, OUTLIER_TIMES } from "./topps-regole.js";
import { quotaWindow, usedInWindow, addCalls, dailyBudget, remainingQuota, quotaLine, isQuotaError } from "./ebay-quota.js";

export { gradeOf, priceOf, NOT_A_CARD, WORN, OUTLIER_TIMES };

const DAY_MS = 86_400_000;
/** Ricerche a notte (ognuna è una carta su un mercato): ~1.240 carte inglesi e ~270 dei set europei, un giro intero in 5 notti. */
const MAX_SEARCHES = 300;
/** Chiamate lasciate libere agli altri lavori della quota eBay (ebay-quota.js): girano dopo i prezzi eBay della notte. */
const TOPPS_RESERVE = 1200;
/** Ogni carta si ricerca dopo questi giorni (le Topps cambiano prezzo piano; quelle senza inserzioni più di rado). */
export const REFRESH_DAYS = 14;
const EMPTY_REFRESH_DAYS = 30;
/**
 * Dollari per un euro (cambio BCE, campo "usdEur" del catalogo TCGplayer, come Valuation.usdPerEur nell'app): un prezzo in
 * dollari vale prezzo / questo in euro. Di riserva quando il catalogo non si legge.
 */
const USD_PER_EUR_FALLBACK = 1.1;

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2019']/g, "");

// ---------------------------------------------------------------------------------------------------------------------
// Set e sezioni nel titolo

/** Parole della «Authentic Film Card»: "film card", "authentic film", "film cel" (il fotogramma), "film frame". */
const FILM_WORDS = /\bfilm\s?-?\s?(cards?|cels?|cells?|frames?)\b|\bauthentic film\b/;

/** Parole delle sezioni delle carte speciali: una carta base non le ha, una speciale le ha. */
const SECTION_WORDS = {
  "Die-Cut": /\bdie\s?-?\s?cut|\bdiecut|\bevolution\b|\bevo\s?\d/,
  Sticker: /\bstickers?\b|\bstick-?ons?\b|\badesiv/,
  "Pop-Up": /\bpop\s?-?\s?ups?\b/,
  Clear: /\bclear\b|\bacetate\b|\btrasparent/,
  Foilgram: /\bfoil\s?-?\s?grams?\b/,
  "Tin Topper": /\btin\b|\btopper\b|\bjumbo\b/,
  Oversized: /\boversized?\b|\bjumbo\b|\bbig\b/,
  "First Appearance": /\bfirst appearance\b/,
  Puzzle: /\bpuzzle\b/,
  // «Authentic Film Card» di Movie 2000 (topps-elenco.py, FILM_CARD): un fotogramma vero del film. "film" da solo no (i
  // venditori chiamano così anche le carte normali dei film: "Pokemon the Movie 2000 film").
  "Film Card": FILM_WORDS,
};
/**
 * Codici delle carte delle altre sezioni ("TV2", "HV6", "PC3", "E6/12", "EV1"...): con uno di questi non è una carta base.
 * Le carte "E" del primo film solo attaccate al numero ("E6", "E-6") o con "of 12" / "/12" ("E 6 of 12"): la «e» italiana
 * seguita da un numero ("serie 2 e 3", "Pikachu e 25 altre", "spedizione 1 e 2 giorni") non è un codice (rilievo 23 della
 * revisione della 0.9.267: su eBay.it scartava la carta base, soprattutto della Series 2 europea). Lo stesso per "or" (Orange
 * Islands "OR1"-"OR19"): "OR5" e "OR-5" sono sempre il codice, "or 5" staccato dopo un numero è l'inglese «oppure»
 * ("condition 9 or 10", "#25 or 26").
 */
const OTHER_CODES = /\b(tv|hv|ep|pc|ev|evo|snap)\s?-?\s?\d{1,2}\b|\bor(\s?-\s?)?\d{1,2}\b|(?<!\d\s?)\bor\s\d{1,2}\b|\be(\s?-\s?)?\d{1,2}\b|\be\s\d{1,2}\s?(of|\/)\s?12\b|\bstage\s?[23]\b/;




const LANGS = [
  ["it", /\b(ita|italian\w*|italiano|italiana)\b/],
  ["de", /\b(ger|german|deutsch|tedesc\w)\b/],
  ["fr", /\b(fra|french|francais|frances\w)\b/],
  ["es", /\b(esp|spanish|espanol|spagnol\w)\b/],
  ["pt", /\b(portugues\w*|portuguese|portoghes\w|brasileir\w|brazilian)\b/],
  ["en", /\b(eng|english|inglese|englisch)\b/],
];

/** Lingua scritta nel titolo, null se non la dice. */
function titleLang(title) {
  const t = norm(title);
  return LANGS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/**
 * Il set nel titolo: per ogni set le parole che servono e quelle che dicono un altro set. [market] "IT" = ricerca su eBay.it per
 * le lingue europee: lì una Johto è per forza la Johto Series 3 (la Series 1 è uscita solo negli Stati Uniti e League Champions
 * solo in inglese, secondo l'elenco), anche se il venditore non scrive "serie 3".
 */
export function setOk(title, code, market = "US") {
  const t = norm(title).replace(/\bt\.\s?v\./g, "tv");
  if (!/\btopps\b/.test(t)) return false;
  const chrome = /\bchrome\b/.test(t);
  const movie = /\bmovie\b|\bfilm\b|\bmewtwo strikes back\b/.test(t);
  const johto = /\bjohto\b/.test(t);
  const adv = /\badvanced?\b/.test(t);
  const challenge = /\bchallenge\b/.test(t);
  const s3 = /\bseries?\s?(3|three|iii)\b/.test(t);
  switch (code) {
    // La Series 2 europea (EU2) ha le carte 77-151 delle Series 2 e 3 americane, che sono solo inglesi: le dividono il mercato
    // (eBay.it per EU2) e la lingua scritta nel titolo.
    case "TV1": case "TV2": case "TV3": case "EU2":
      return !chrome && !movie && !johto && !adv;
    // Le carte "E1 of 12"... "Stage 3" esistono solo nel primo film: spesso in vendita senza la parola "movie".
    case "MOV1": return (movie || /\be\s?\d{1,2}\s?(\/|of)\s?12\b/.test(t)) && !chrome && !/\b2000\b/.test(t);
    case "MOV2": return movie && !chrome && /\b2000\b/.test(t);
    case "CHR1": case "CHR2": return chrome && !movie && !johto;
    case "JOH1": case "JOH2": return johto && !s3;
    case "JOH3": return johto && (s3 || (market === "IT" && !/\bleague\b|\bchampions?\b/.test(t)));
    case "ADV": return adv && !challenge;
    case "ADVC": return adv && challenge;
    default: return false;
  }
}

/**
 * La checklist di ogni set (carta "CL" di topps-elenco.py, e la numero 90 di Advanced Challenge): il titolo dice "checklist" e
 * [setOk] il set; in più la serie, perché ogni serie ha la sua checklist e i venditori spesso scrivono solo "Topps Pokemon
 * checklist". [want] = la serie che il titolo deve dire (una sola); [may] = le serie che può dire (nessuna = nessuna serie);
 * [or] = parole che bastano al posto della serie (Johto League Champions, che alcuni chiamano Johto Series 2); [not] = parole
 * di un altro set; [need] = parole del set che il titolo deve avere (il primo film: la checklist ha lo stesso nome in tutti e
 * due i film, quindi "Topps Pokemon Movie Checklist" senza "first"/"mewtwo"/"1999" non è di nessuno). Johto Series 1 vuole la
 * serie scritta: "Topps Johto checklist" può essere anche League Champions (Stati Uniti, 2001). Un set che non è qui non ha
 * checklist (i Chrome).
 */
const CHECKLIST_RULES = {
  TV1: { want: 1 }, TV2: { want: 2 }, TV3: { want: 3 },
  EU2: { want: 2 },
  MOV1: { may: [], need: /\bfirst\b|\bmewtwo\b|\b1999\b/, not: /\bpower of one\b|\blugia\b|\b2000\b/ }, MOV2: { may: [] },
  JOH1: { want: 1, not: /\bleague\b|\bchampions?\b/ },
  JOH2: { want: 2, or: /\bleague\b|\bchampions?\b/, may: [2] },
  JOH3: { may: [3] },
  ADV: { may: [] }, ADVC: { may: [] },
};
const SERIES_WORDS = { one: 1, i: 1, uno: 1, un: 1, two: 2, ii: 2, due: 2, deux: 2, dos: 2, three: 3, iii: 3, tre: 3, trois: 3, tres: 3 };
/** La carta è la checklist del set: numero "CL" o nome "Checklist" (Advanced Challenge 90). */
const isChecklist = (card) => card.num === "CL" || norm(card.n) === "checklist";
export function checklistOk(title, code) {
  const t = norm(title).replace(/\bt\.\s?v\./g, "tv");
  const rule = CHECKLIST_RULES[code];
  if (!rule || !/\bcheck\s?-?lists?\b/.test(t)) return false;
  const said = new Set([...t.matchAll(/\bseri(?:es|e)\s?(\d|one|two|three|uno|due|tre|un|deux|trois|dos|tres|iii|ii|i)\b/g)]
    .map((m) => SERIES_WORDS[m[1]] ?? Number(m[1])));
  if (rule.not?.test(t)) return false;
  if (rule.need && !rule.need.test(t)) return false;
  const onlyMay = [...said].every((n) => (rule.may ?? []).includes(n));
  if (rule.want) return (said.size === 1 && said.has(rule.want)) || (!!rule.or?.test(t) && onlyMay);
  return onlyMay;
}

/** La carta è la «Authentic Film Card» di Movie 2000 (numero "FC", una sola, solo normale). */
const isFilmCard = (card) => card.r === "Film Card";
/**
 * Il titolo è della «Authentic Film Card»: le sue parole ([FILM_WORDS]) e il secondo film ("2000", "Power of One" o "Lugia":
 * i venditori la chiamano spesso col Pokémon del fotogramma o col nome del film, senza l'anno), mai il primo film né i Chrome.
 * Al posto di [setOk] (che per Movie 2000 vuole "movie" e "2000"), del numero (non ne ha) e del nome (le sue parole sono il nome).
 */
export function filmCardOk(title) {
  const t = norm(title).replace(/\bt\.\s?v\./g, "tv");
  if (!/\btopps\b/.test(t) || !FILM_WORDS.test(t) || /\bchrome\b/.test(t)) return false;
  if (/\bfirst movie\b|\bmewtwo strikes back\b|\b1999\b/.test(t)) return false;
  // Un altro set Topps nel titolo (Johto, serie TV, Advanced): nessuno di loro ha una Film Card, quindi è un altro prodotto.
  if (FILM_OTHER_SETS.test(t)) return false;
  return /\b2000\b|\bpower of one\b|\blugia\b/.test(t);
}

/** Parole degli altri set Topps: in un titolo con le parole della Film Card dicono che non è lei. */
const FILM_OTHER_SETS = /\bjohto\b|\btv\b|\btv animation\b|\bseries?\s?(1|2|3|one|two|three|i{1,3})\b|\bleague\b|\bchampions?\b|\badvanced?\b|\bchallenge\b/;

/**
 * La Film Card si trovava una per scatola: "box topper", "1 per box", "box insert" la descrivono e non sono una scatola in
 * vendita. Tolte dal titolo prima di [NOT_A_CARD] (che scarta "box"), solo per lei; "booster box", "hobby box", "sealed" restano.
 */
const FILM_BOX = /\bbox\s?-?\s?toppers?\b|\b(one|1)\s?(per|a|each|in)\s?(every\s)?box\b|\bper box\b|\bbox\s?-?\s?(inserts?|exclusive|hit)\b/g;

/** Il numero della carta nel titolo, scritto in uno dei modi dei venditori ("#6", "#06", "TV2", "TV 2", "E6/12", "PC3"). */
function numberOk(title, card, sameNameInSection) {
  const t = norm(title).replace(/\bt\.\s?v\./g, "tv");
  if (isChecklist(card)) return checklistOk(title, card.set?.code);
  const m = String(card.num).match(/^([A-Za-z]*)(\d+)(W?)$/);
  if (!m) return false;
  const [, prefix, digits] = m;
  const n = String(Number(digits));
  const p = prefix.toLowerCase();
  if (card.r === "Base") {
    if (OTHER_CODES.test(t)) return false;
    return new RegExp(`(^|[\\s#(\\[])0*${n}(?![0-9]|\\s?/|\\s?of\\b)`).test(t);
  }
  if (["tv", "hv", "ep", "or", "pc", "ev", "evo", "snap", "e"].includes(p)) {
    return new RegExp(`\\b${p}\\s?-?\\s?#?0*${n}\\b`).test(t);
  }
  // Puzzle "P01 of 6" e le carte speciali senza codice: "1 of 10", "1/10", oppure basta il nome se è l'unico della sezione.
  if (new RegExp(`(^|[^0-9])0*${n}\\s?(of|/)\\s?\\d`).test(t)) return true;
  return !sameNameInSection;
}

/** Il nome nel titolo: per somiglianza (somiglianza.js); per i titoli lunghi delle scene dei film, tre parole su cinque. */
function nameOk(title, card) {
  const first = String(card.n).split(/\s*(?:&|,)\s*/)[0].replace(/\(.*?\)/g, "").trim();
  const words = norm(first).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !["the", "and", "pokemon"].includes(w));
  if (!words.length) return true;
  if (words.length <= 2) return nameLike(title, first);
  const t = norm(title);
  const hit = words.filter((w) => t.includes(w)).length;
  return hit / words.length >= 0.6;
}

/** I nomi scritti nella carta ("Charmander, Charmeleon, Charizard", "Lugia and Pikachu"), a parole. */
const namesIn = (n) => String(n ?? "").replace(/\(.*?\)/g, "").split(/\s*(?:&|,)\s*|\s+and\s+/i).map((x) => norm(x).replace(/[^a-z0-9]+/g, " ").trim().replace(/^\d+ x /, "")).filter((x) => x.length >= 4);

/**
 * Nelle sezioni speciali (Sticker, Die-Cut...) dove il numero spesso non si legge, il titolo deve parlare di questa carta sola
 * (28 dicembre 2026): l'adesivo S2 "Charmander" e l'S8 "Charmander, Charmeleon, Charizard" avevano le stesse 17 inserzioni, le tre
 * Die-Cut Slakoth, Vigoroth e Slaking la stessa da 247,28 € (le tre insieme). Una carta con più nomi li vuole tutti; un titolo che
 * dice anche il nome di un'altra carta della sezione ([g.rivals]) è di quella o di un lotto. I Tin Topper T1 sono "Pikachu" (Series
 * 1) e "Pikachu & friends" (Series 2), e avevano le stesse 28 inserzioni: la seconda vuole "friends" o la serie nel titolo.
 */
export function aloneOk(title, g) {
  if (g.r === "Tin Topper" && g.num === "T1") {
    const second = /\bfriends?\b|\bseries?\s?(2|two|ii)\b|\bt\.?v\.?\s?2\b/.test(norm(title));
    return g.set.code === "TV2" ? second : !second;
  }
  // Adesivi del secondo film: S1 e S1W sono lo stesso disegno, il secondo col fondo bianco (guida di Elite Fourum, "White
  // Background"). Chi lo scrive vende quello; un titolo che non lo dice resta di tutti e due ([split]), perché non si sa quale sia.
  if (g.white === false && WHITE_BACK.test(norm(title))) return false;
  if (!g.rivals?.length && !(g.many?.length > 1)) return true;
  const t = ` ${norm(title).replace(/[^a-z0-9]+/g, " ").trim()} `;
  if (g.many?.length > 1 && !g.many.every((n) => t.includes(` ${n} `))) return false;
  return !g.rivals.some((n) => t.includes(` ${n} `));
}

/** Il fondo bianco di un adesivo nei titoli, anche come lo traduce eBay.it. */
const WHITE_BACK = /\bwhite\b|\bbianc[oa]\b/;

/** La sezione della carta nel titolo: le carte speciali con le loro parole, le carte base e TV/HV/EP/OR/snap senza. */
function sectionOk(title, card) {
  const t = norm(title);
  const own = SECTION_WORDS[card.r];
  if (own) return own.test(t);
  if (card.r === "Evolution") return /\bstage\b|\be\s?\d{1,2}\s?(of|\/)|\be\s?\d{1,2}\b|\bevolution\b/.test(t) && !SECTION_WORDS["Die-Cut"].test(t.replace(/\bevolution\b/g, ""));
  return !Object.entries(SECTION_WORDS).some(([k, re]) => k !== "Puzzle" && re.test(t));
}

/** La versione nel titolo: null = normale (o Chrome Standard), "Silver Foil", "Rainbow Foil", "Spectra", "Sparkle", "Tekno". */
export function finishOf(title, kind) {
  const t = norm(title);
  if (kind === "chrome") {
    if (/\btekno\b/.test(t)) return "Tekno";
    if (/\bsparkle\b/.test(t)) return "Sparkle";
    if (/\bspectr[ae]\b/.test(t)) return "Spectra";
    return null;
  }
  const nonFoil = /\bnon\s?-?\s?(foil|holo)\b|\bnot (foil|holo)\b/.test(t);
  if (nonFoil) return null;
  if (kind === "foil3" && /\brainbow\b|\barcobaleno\b|\bchromatic\b/.test(t)) return "Rainbow Foil";
  if (/\bfoil\b|\bholo\w*\b|\bholographic\b|\bsilver\b|\bolograf\w*\b|\bbrillant\w*\b|\bshiny\b/.test(t)) return "Silver Foil";
  return null;
}


// ---------------------------------------------------------------------------------------------------------------------
// Ricerche

/** Le carte da cercare: una per set + numero + sezione, con le sue versioni (stampe). */
export function groups(data) {
  const sets = new Map(data.sets.map((s) => [s.id, s]));
  const by = new Map();
  for (const c of data.cards) {
    const key = `${c.s}|${c.r}|${c.num}`;
    if (!by.has(key)) by.set(key, { key, set: sets.get(c.s), num: c.num, r: c.r, n: c.n, dex: c.dex ?? null, prints: [] });
    by.get(key).prints.push(c);
  }
  const list = [...by.values()];
  // Nomi ripetuti nella stessa sezione (adesivi del primo film "Pikachu" due volte): lì serve anche il numero "N of M".
  const names = new Map();
  for (const g of list) {
    const k = `${g.set.id}|${g.r}|${norm(g.n)}`;
    names.set(k, (names.get(k) ?? 0) + 1);
  }
  for (const g of list) {
    g.sameName = names.get(`${g.set.id}|${g.r}|${norm(g.n)}`) > 1;
    // Lingue della carta: quelle delle sue stampe (campo "l" della stampa, che restringe quello del set).
    g.langs = [...new Set(g.prints.flatMap((p) => cardLangs(p, g.set)))];
  }
  // Le altre carte della stessa sezione speciale, per nome ([aloneOk]).
  const inSection = new Map();
  for (const g of list) {
    if (!ALONE_SECTIONS.has(g.r)) continue;
    const k = `${g.set.id}|${g.r}`;
    inSection.set(k, [...(inSection.get(k) ?? []), g]);
  }
  for (const all of inSection.values()) {
    for (const g of all) {
      const own = namesIn(g.n);
      g.many = own;
      g.rivals = [...new Set(all.flatMap((o) => namesIn(o.n)))].filter((n) => !own.includes(n));
      // Le coppie S1 / S1W (stesso nome, "W" = fondo bianco, scripts/topps-elenco.py): true, false o niente se non c'è la gemella.
      const twin = /W$/.test(g.num) ? g.num.slice(0, -1) : `${g.num}W`;
      if (g.r === "Sticker" && all.some((o) => o.num === twin)) g.white = /W$/.test(g.num);
    }
  }
  return list;
}

/** Sezioni di carte coi nomi dei Pokémon in cui un'inserzione può valere per più carte ([aloneOk]). */
const ALONE_SECTIONS = new Set(["Sticker", "Die-Cut", "Clear", "Pop-Up"]);

/** Versioni delle carte del set ([FINISHES] di topps-elenco.py). */
function kindOf(set) {
  if (set.code.startsWith("CHR")) return "chrome";
  return ["TV1", "TV2", "TV3", "MOV1", "MOV2"].includes(set.code) ? "foil3" : "foil2";
}

/** Le parole della ricerca: "topps pokemon chrome charizard 6", "topps pokemon tv animation pikachu TV2". */
export function queryOf(g) {
  const s = g.set.code;
  // La «Authentic Film Card»: senza "movie 2000" (spesso il titolo dice solo "Lugia" o "Power of One"), il resto lo fa [filmCardOk].
  if (isFilmCard(g)) return "topps pokemon film card";
  // EU2: i venditori europei non scrivono "tv animation" e il numero basta (77-151 non sono nelle altre serie europee).
  const setWords = { TV1: "tv animation", TV2: "tv animation", TV3: "tv animation", EU2: "", MOV1: "movie", MOV2: "movie 2000", CHR1: "chrome", CHR2: "chrome",
    JOH1: "johto", JOH2: "johto league champions", JOH3: "johto series 3", ADV: "advanced", ADVC: "advanced challenge" }[s];
  const section = { Checklist: "checklist", "Die-Cut": "die cut", Sticker: "sticker", "Pop-Up": "pop up", Clear: "clear", Foilgram: "foilgram", "Tin Topper": "tin", Oversized: "oversized", "First Appearance": "first appearance", Puzzle: "puzzle" }[g.r] ?? "";
  const name = String(g.n).split(/\s*(?:&|,)\s*/)[0].replace(/[()"!?.:]/g, " ").replace(/\s+/g, " ").trim();
  const coded = /^(TV|HV|EP|OR|PC|EV|EVO|SNAP|E)\d/.test(g.num);
  // La checklist numerata di Advanced Challenge (90): i venditori scrivono "checklist", quasi mai il numero.
  const num = coded ? g.num : g.r === "Base" && !isChecklist(g) ? `${Number(g.num)}` : "";
  // Le scene dei film hanno titoli lunghi: bastano le prime parole.
  const short0 = g.r === "Base" && s.startsWith("MOV") ? name.split(" ").slice(0, 4).join(" ") : name;
  const short = norm(short0) === section ? "" : short0;
  return `topps pokemon ${setWords} ${section} ${short} ${num}`.replace(/\s+/g, " ").trim();
}

/**
 * Le inserzioni di una carta divise per stampa e secchio: { cardId: { "en": [prezzi], "en|g:PSA 9": [...], img } }. [usdPerEur]
 * (dollari per un euro) per i prezzi in dollari; [market] "US" (inglese se il titolo non dice la lingua) o "IT" (solo le lingue europee scritte nel titolo).
 * Nei secchi delle lingue europee anche "u" = { secchio: [numero dell'inserzione per ogni prezzo, "" se non si sa] }: la stessa
 * inserzione vista da eBay USA ed eBay.it si conta una volta sola in [buildCatalog] (rilievo 20 della revisione della 0.9.267).
 * Il secchio "en" non lo serve: eBay.it non ne riempie.
 */
export function split(items, g, { market, usdPerEur }) {
  // Adesivo col fondo bianco: se qualche titolo lo dice valgono solo quelli, altrimenti tutti ([aloneOk]).
  if (g.white === true) {
    const own = split(items.filter((i) => WHITE_BACK.test(norm(i.title ?? ""))), { ...g, white: null }, { market, usdPerEur });
    if (Object.keys(own).length) return own;
  }
  const kind = kindOf(g.set);
  const byFinish = new Map(g.prints.map((p) => [p.v ?? null, p]));
  const out = {};
  const seen = new Set();
  for (const i of items) {
    const title = i.title ?? "";
    const t = norm(title);
    if (NOT_A_CARD.test(isFilmCard(g) ? t.replace(FILM_BOX, " ") : t) || isBundle(title, g.n)) continue;
    if (isFilmCard(g)) {
      if (!filmCardOk(title)) continue;
    } else if (!setOk(title, g.set.code, market) || !sectionOk(title, g) || !numberOk(title, g, g.sameName) || !nameOk(title, g) || !aloneOk(title, g)) continue;
    const eur = i.currency === "EUR" ? i.price : i.currency === "USD" ? i.price / usdPerEur : null;
    if (!(eur > 0)) continue;
    const finish = byFinish.size > 1 ? finishOf(title, kind) : null;
    const card = byFinish.get(finish) ?? (byFinish.size === 1 ? g.prints[0] : null);
    if (!card) continue;
    const said = titleLang(title);
    const lang = market === "US" ? (said ?? "en") : said;
    if (!lang || (market === "IT" && lang === "en") || !g.set.l.includes(lang)) continue;
    const grade = gradeOf(title);
    if (grade === "?") continue;
    if (!grade && isWorn(t)) continue;
    const bucket = grade ? `${lang}|g:${grade}` : lang;
    const key = itemKey(i);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const o = (out[card.id] ??= {});
    (o[bucket] ??= []).push(round2(eur));
    if (lang !== "en") ((o.u ??= {})[bucket] ??= []).push(key ?? "");
    // Foto: un'inserzione non gradata della stampa (quella col titolo più corto: di solito la carta da sola).
    if (!grade && i.image && (!o.img || title.length < o.imgLen)) {
      o.img = i.image;
      o.imgLen = title.length;
    }
  }
  return out;
}


/** I mercati di una carta o di un set ({l: lingue}): eBay USA se è uscita in inglese, eBay.it se è uscita in un'altra lingua. */
export function marketsOf(x) {
  return [...(x.l.includes("en") ? ["US"] : []), ...(x.l.some((l) => l !== "en") ? ["IT"] : [])];
}

/**
 * Lingue di una stampa: quelle del set, ristrette dal campo "l" della stampa se c'è (stampe uscite solo negli Stati Uniti in un
 * set uscito anche in Europa: foil arcobaleno, Tin Topper e Oversized della Series 1; scripts/topps-elenco.py, US_ONLY).
 */
export function cardLangs(card, set) {
  return card.l ? set.l.filter((l) => card.l.includes(l)) : set.l;
}

/** Le ricerche di stanotte: le carte mai cercate, poi quelle cercate da più tempo, per mercato. */
export function plan(list, state, today, budget) {
  const due = [];
  for (const g of list) {
    for (const market of marketsOf({ l: g.langs ?? g.set.l })) {
      const s = state.g?.[`${market}|${g.key}`];
      const every = s?.empty ? EMPTY_REFRESH_DAYS : REFRESH_DAYS;
      if (s && today - s.d < every) continue;
      due.push({ g, market, last: s?.d ?? -1 });
    }
  }
  due.sort((a, b) => a.last - b.last);
  return due.slice(0, budget);
}

/**
 * Toglie dallo stato le ricerche che non si fanno più (un set tolto da un mercato perché l'elenco non ha più quelle lingue,
 * 17 dicembre 2026: Series 2 e 3 americane e Johto Series 1 solo inglesi): non contano più e non vanno ripubblicate.
 */
export function pruneState(list, state) {
  const keep = new Set(list.flatMap((g) => marketsOf({ l: g.langs ?? g.set.l }).map((m) => `${m}|${g.key}`)));
  let removed = 0;
  for (const k of Object.keys(state.g ?? {})) if (!keep.has(k)) { delete state.g[k]; removed++; }
  return removed;
}

/**
 * Toglie dallo stato le ricerche di carte diverse della stessa sezione con la stessa foto e gli stessi prezzi: sono le stesse
 * inserzioni contate per più carte (prima di [aloneOk], 28 dicembre 2026). Si rifanno la notte stessa; senza, resterebbero fino al
 * loro turno (14 giorni). Restituisce quante.
 */
export function dropSharedListings(list, state) {
  const by = new Map();
  for (const g of list) {
    if (!ALONE_SECTIONS.has(g.r) && g.r !== "Tin Topper") continue;
    for (const market of ["US", "IT"]) {
      const k = `${market}|${g.key}`;
      for (const r of Object.values(state.g?.[k]?.r ?? {})) {
        for (const [bucket, prices] of Object.entries(r)) {
          if (!r.img || bucket.includes("|g:") || !Array.isArray(prices) || !prices.length) continue;
          const sig = `${market}|${g.r}|${r.img}|${bucket}|${JSON.stringify([...prices].sort((x, y) => x - y))}`;
          if (!by.has(sig)) by.set(sig, new Map());
          by.get(sig).set(k, norm(g.n));
        }
      }
    }
  }
  const drop = new Set([...by.values()].filter((m) => new Set(m.values()).size > 1).flatMap((m) => [...m.keys()]));
  for (const k of drop) delete state.g[k];
  return drop.size;
}

/** Fa le ricerche e aggiorna lo stato: { v, q: contatore della quota, g: { "US|<carta>": {d, empty, r: split} } }. */
async function run({ ebays, list, state, today, budget, usdPerEur, pauseMs = 150, log = [] }) {
  const todo = plan(list, state, today, budget);
  let done = 0, found = 0, errors = 0;
  for (const { g, market } of todo) {
    let items;
    try {
      items = await ebays[market].search(queryOf(g), 100, { anyCurrency: true });
    } catch (err) {
      if (isQuotaError(err)) { log.push("! quota eBay finita: il resto delle carte Topps alla prossima notte"); break; }
      errors++;
      if (errors >= 20) { log.push(`! troppe ricerche eBay non riuscite di fila: mi fermo (${err.message})`); break; }
      continue;
    }
    errors = 0;
    done++;
    const r = split(items, g, { market, usdPerEur });
    for (const o of Object.values(r)) delete o.imgLen;
    const n = Object.keys(r).length;
    if (n) found++;
    (state.g ??= {})[`${market}|${g.key}`] = n ? { d: today, r } : { d: today, empty: 1 };
    if (pauseMs) await new Promise((res) => setTimeout(res, pauseMs));
  }
  log.push(`Topps: ${done} ricerche eBay su ${todo.length} previste (${found} con inserzioni della carta)`);
  return done;
}

// ---------------------------------------------------------------------------------------------------------------------
// Catalogo

/** Lingue del catalogo (campi delle righe come in onepiece.js). */
const LANGS_OF_FILE = ["en", "it", "de", "fr", "es", "pt"];

/** Un prezzo da tanti euro in su, letto da una sola inserzione... */
const LONE_MIN_EUR = 1000;
/** ...e almeno tante volte il prezzo di mezzo della stessa versione nel set (almeno [LONE_MIN_SAMPLES] carte) e quello di ogni altra
 * versione della stessa carta... */
const LONE_TIMES = 30;
const LONE_MIN_SAMPLES = 5;
/** Senza abbastanza carte per un prezzo di mezzo decidono solo le altre versioni della carta, con un distacco più grande. */
const LONE_TIMES_ALONE = 100;

/**
 * ...è un prezzo "per non vendere" (28 dicembre 2026): Lotad Silver Foil di Advanced Challenge a 9.350,15 € (la normale 8,41 €, le
 * altre Silver Foil del set 33 €), la Checklist Silver Foil di Johto 3 italiana a 9.999 €, Skiploom Die-Cut a 2.088 €. Toglie dalle
 * righe [cards] il prezzo in quella lingua (resta senza prezzo) e restituisce quanti ne ha tolti. Non tocca le carte care davvero:
 * le Sparkle e Tekno dei Chrome valgono centinaia di euro e il loro prezzo di mezzo lo dice.
 */
export function dropLonePrices(cards) {
  const middle = new Map();
  const prints = new Map();
  for (const c of cards) {
    const k = `${c.s}|${c.r}|${c.num}`;
    prints.set(k, [...(prints.get(k) ?? []), c]);
    for (const l of LANGS_OF_FILE) {
      if (!c[l]) continue;
      const m = `${c.s}|${c.v ?? ""}|${l}`;
      middle.set(m, [...(middle.get(m) ?? []), c[l][0]]);
    }
  }
  const mid = (c, l) => {
    // Poche carte in quella lingua: il confronto con le inglesi della stessa versione.
    const own = middle.get(`${c.s}|${c.v ?? ""}|${l}`) ?? [];
    const list = own.length >= LONE_MIN_SAMPLES ? own : (middle.get(`${c.s}|${c.v ?? ""}|en`) ?? []);
    if (list.length < LONE_MIN_SAMPLES) return null;
    return [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)];
  };
  const out = [];
  for (const c of cards) {
    for (const l of LANGS_OF_FILE) {
      const e = c[l];
      if (!e || e[1] !== 1 || e[0] < LONE_MIN_EUR) continue;
      const m = mid(c, l);
      const others = prints.get(`${c.s}|${c.r}|${c.num}`).flatMap((o) => LANGS_OF_FILE.filter((x) => o[x] && !(o === c && x === l)).map((x) => o[x][0]));
      if (m == null ? !others.length || others.some((x) => e[0] < LONE_TIMES_ALONE * x) : e[0] < LONE_TIMES * m || others.some((x) => e[0] < LONE_TIMES * x)) continue;
      out.push([c, l]);
    }
  }
  for (const [c, l] of out) delete c[l];
  return out.length;
}

/** Il catalogo nel formato dei giochi CardTrader (onepiece.js): sets, cards con prezzi per lingua, gradate in "g", foto in "img". */
export function buildCatalog(data, state, { updated = new Date().toISOString().slice(0, 10), photos = {} } = {}) {
  const setById = new Map(data.sets.map((s) => [s.id, s]));
  const results = new Map();
  // La stessa inserzione trovata da eBay.it e da eBay USA conta una volta (campo "u" di [split]): vale la prima vista, e le
  // ricerche di eBay.it vengono prima perché lì il prezzo è quello in euro del venditore (su eBay USA è convertito: 8 € = 7,97).
  // Le voci dello stato scritte prima del 21 dicembre 2026 non hanno "u": si contano come prima finché non si rifanno.
  const seen = new Map();
  const entries = Object.entries(state.g ?? {}).sort(([a], [b]) => Number(!a.startsWith("IT|")) - Number(!b.startsWith("IT|")));
  for (const [k, s] of entries) {
    for (const [id, r] of Object.entries(s.r ?? {})) {
      const into = results.get(id) ?? {};
      if (!seen.has(id)) seen.set(id, new Set());
      const ids = seen.get(id);
      for (const [b, v] of Object.entries(r)) {
        if (b === "img") { if (!into.img || k.startsWith("US|")) into.img = v; continue; }
        if (!Array.isArray(v)) continue;
        const keys = r.u?.[b];
        const kept = v.filter((_, i) => {
          const key = keys?.[i];
          if (!key) return true;
          if (ids.has(key)) return false;
          ids.add(key);
          return true;
        });
        into[b] = [...(into[b] ?? []), ...kept];
      }
      results.set(id, into);
    }
  }
  const cards = data.cards.map((c) => {
    const r = results.get(String(c.id)) ?? {};
    const row = { id: c.id, n: c.n, num: c.num, r: c.r, s: c.s };
    if (c.v) row.v = c.v;
    const langs = cardLangs(c, setById.get(c.s));
    // Lingue della stampa solo se diverse da quelle del set (l'app le legge al posto di quelle del set).
    if (c.l) row.l = langs;
    // Prima la scansione di Bulbapedia (prezzi/dati/foto-topps.json, copiata su Cloudflare R2), poi la foto di un'inserzione eBay.
    // Le carte della Series 2 europea prendono la scansione della carta americana con lo stesso numero (campo "ph").
    const scan = photos[String(c.id)] ?? (c.ph ? photos[String(c.ph)] : undefined);
    if (scan) row.img = scan;
    else if (r.img) row.img = r.img;
    const g = {};
    for (const [b, prices] of Object.entries(r)) {
      if (b === "img") continue;
      const est = priceOf(prices);
      if (!est) continue;
      const [lang, grade] = b.split("|g:");
      // Solo le lingue in cui la stampa è uscita (le ricerche dei giorni prima possono avere lingue tolte dall'elenco).
      if (!LANGS_OF_FILE.includes(lang) || !langs.includes(lang)) continue;
      if (grade) (g[lang] ??= {})[grade] = est;
      else row[lang] = est;
    }
    if (Object.keys(g).length) row.g = g;
    return row;
  });
  dropLonePrices(cards);
  // Una carta normale (o Chrome Standard) non vale più delle sue versioni foil nella stessa lingua: se succede, nella sua
  // ricerca c'erano foil vendute senza dirlo, e vale il prezzo della foil più economica.
  const byCard = new Map();
  for (const row of cards) {
    const k = `${row.s}|${row.r}|${row.num}`;
    if (!byCard.has(k)) byCard.set(k, []);
    byCard.get(k).push(row);
  }
  for (const prints of byCard.values()) {
    // Una versione senza foto prende quella di un'altra versione della stessa carta (stessa illustrazione), come sharedPhotos
    // dei giochi CardTrader: prima la normale, poi le altre.
    const photo = (prints.find((p) => !p.v && p.img) ?? prints.find((p) => p.img))?.img;
    if (photo) for (const p of prints) if (!p.img) p.img = photo;
    const plain = prints.find((p) => !p.v);
    if (!plain || prints.length < 2) continue;
    for (const lang of LANGS_OF_FILE) {
      if (!plain[lang]) continue;
      const foil = Math.min(...prints.filter((p) => p.v && p[lang]).map((p) => p[lang][0]));
      if (Number.isFinite(foil) && plain[lang][0] > foil) plain[lang] = [foil, plain[lang][1]];
    }
  }
  const sets = data.sets.map((s) => ({ id: s.id, code: s.code, name: s.name, n: s.n, y: s.year, l: s.l }));
  return { updated, source: "ebay", sets, cards };
}

// ---------------------------------------------------------------------------------------------------------------------

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

async function main() {
  const [dataFile, stateFile, outFile, maxArg] = process.argv.slice(2);
  const data = JSON.parse(await fs.readFile(dataFile, "utf8"));
  const state = await readJson(stateFile, { v: 1, g: {} });
  const log = [];
  const shared = dropSharedListings(groups(data), state);
  if (shared) log.push(`Topps: ${shared} ricerche con le stesse inserzioni di un'altra carta tolte dallo stato (si rifanno)`);
  const today = Math.floor(Date.now() / DAY_MS);
  const cap = Number(maxArg ?? process.env.TOPPS_EBAY_MAX ?? MAX_SEARCHES);
  let usdPerEur = Number(process.env.TOPPS_USD_PER_EUR) || null;
  if (!usdPerEur && process.env.TCGPLAYER_JSON) usdPerEur = (await readJson(process.env.TCGPLAYER_JSON, {}))?.usdEur ?? null;
  if (!usdPerEur) { usdPerEur = USD_PER_EUR_FALLBACK; log.push(`! cambio dollaro/euro non letto: uso ${USD_PER_EUR_FALLBACK} dollari per un euro`); }
  if (cap > 0 && process.env.EBAY_APP_ID) {
    const make = (marketplace) => new Ebay({ appId: process.env.EBAY_APP_ID, certId: process.env.EBAY_CERT_ID, marketplace });
    const ebays = { US: make("EBAY_US"), IT: make("EBAY_IT") };
    const window = quotaWindow();
    const used = usedInWindow(state.q, window);
    const quota = await remainingQuota(ebays.US, log);
    const budget = dailyBudget({ cap, used, remaining: quota?.remaining ?? null, reserve: TOPPS_RESERVE });
    log.push(quotaLine("Topps", { window, cap, used, quota, reserve: TOPPS_RESERVE, budget }));
    const done = await run({ ebays, list: groups(data), state, today, budget, usdPerEur, log });
    state.q = addCalls(state.q, window, done);
  } else {
    log.push("Topps: nessuna ricerca eBay stanotte (chiavi mancanti o tetto 0): catalogo dalle ricerche dei giorni prima");
  }
  const pruned = pruneState(groups(data), state);
  if (pruned) log.push(`Topps: ${pruned} ricerche di set o lingue non più nell'elenco tolte dallo stato`);
  // Scansioni di Bulbapedia delle carte (22 novembre 2026, lette dal Chrome dell'utente): accanto all'elenco delle carte.
  const scans = await readJson(dataFile.replace(/topps-pokemon\.json$/, "foto-topps.json"), {});
  const catalog = buildCatalog(data, state, { photos: scans.p ?? {} });
  const priced = catalog.cards.filter((c) => LANGS_OF_FILE.some((l) => c[l])).length;
  const photos = catalog.cards.filter((c) => c.img).length;
  await fs.writeFile(stateFile, JSON.stringify(state));
  await fs.writeFile(outFile, JSON.stringify(catalog));
  log.push(`Topps: ${catalog.cards.length} stampe in ${catalog.sets.length} set, ${priced} con un prezzo, ${photos} con la foto (1 € = ${usdPerEur} $)`);
  console.log(log.join("\n"));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
