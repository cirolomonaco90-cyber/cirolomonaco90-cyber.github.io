// Illustratore di ogni carta, per sfogliare le carte per illustratore in Cerca e nella Collezione (richiesto dall'utente
// l'11 novembre 2026: "come ora fai per i set").
//
//   node prezzi/src/illustratori.js <tcgdex-carte.json|-> <lorcana.json|-> <uscita.json>
//
// Fonti:
// - Pokémon: TCGdex, elenco degli illustratori e carte di ognuno (`/v2/<lingua>/illustrators/<nome>`), in inglese (gli id
//   valgono per tutte le lingue occidentali) e in ogni lingua asiatica (id propri: "SV9-001");
// - Lorcana: API pubblica di Lorcast (api.lorcast.com, campo `illustrators`), abbinata al nostro catalogo CardTrader per set e
//   numero. Fino al 15 dicembre 2026 era LorcanaJSON (lorcanajson.org/files/), ma il suo robots.txt vieta /files/ ai programmi:
//   Lorcast documenta l'API per i programmi (50-100 ms tra le richieste, dati da tenere almeno 24 ore) e non vieta nulla.
//   Prima degli abbinamenti automatici vale la tabella scritta a mano prezzi/dati/illustratori-lorcana-a-mano.json (17
//   dicembre 2026, decisione dell'utente: «Correggo a mano»): illustratori letti sul nome stampato sulla foto della carta, per
//   le promo con un disegno nuovo abbinate a un'altra stampa e per le carte da gioco che Lorcast non ha (avventure Deep
//   Trouble e Palace Heist, promo Challenge C3, Illustrious); e la tabella «unisci» dei nomi della stessa persona scritti in
//   più modi ("R. La Barbera" = "Rosa la Barbera"), applicata a tutte le carte Lorcana.
// One Piece, Dragon Ball e Yu-Gi-Oh!: nessuna banca dati pubblica riporta l'illustratore (verificato l'11 novembre 2026:
// optcgapi.com, sito ufficiale Bandai, YGOPRODeck; le carte Yu-Gi-Oh! non lo stampano nemmeno).
//
// Uscita (carte/v1/illustratori.json):
//   { v, updated,
//     pk: { <lingua>: { n: [nomi, da chi ha più carte], c: ["id id id", …], f: [foto di copertina], q: { indice: [nomi TCGdex] } } },
//     lc: { n: [nomi], c: ["blueprint blueprint", …] } }
// - c[i] sono le carte dell'illustratore n[i] (una carta Lorcana con due illustratori sta in tutti e due);
// - f[i] è la foto di una sua carta senza "https://assets.tcgdex.net/" davanti ("" se nessuna ha la foto): in inglese
//   la carta che vale di più (tendenza del listino Cardmarket), altrimenti la più recente;
// - q solo dove TCGdex scrive il nome in più modi ("Saino Misaki" e "saino misaki", virgolette in più): i nomi da
//   chiedere a TCGdex per avere tutte le carte.
import fs from "node:fs/promises";
import { fetchRetry } from "./rete.js";
import { readGuide } from "./listino.js";
import { DATI } from "./dati.js";

const TCGDEX = "https://api.tcgdex.net/v2";
const ASSETS = "https://assets.tcgdex.net/";
const LORCAST = "https://api.lorcast.com/v0";
const PUBLISHED = `${DATI}/carte/v1/illustratori.json`;
/** Illustratori Lorcana scritti a mano e nomi da unire (vedi in cima). */
export const MANUAL_PATH = new URL("../dati/illustratori-lorcana-a-mano.json", import.meta.url);
const HEADERS = { "User-Agent": "CollectorOne-prezzi (https://collectorone.app/)" };
/** Inglese (id comuni alle lingue occidentali) e le lingue asiatiche di TCGdex, che hanno id propri. */
const LANGS = ["en", "ja", "zh-tw", "zh-cn", "ko", "id", "th"];
/** Oltre questa quota di illustratori non letti in una lingua si tiene la parte già pubblicata. */
const MAX_FAILED = 0.03;

/** Nome ripulito: spazi doppi, virgolette spaiate in fondo, nome scritto due volte di fila. */
export function cleanName(raw) {
  let s = String(raw ?? "").replace(/\s+/g, " ").trim();
  const half = s.slice(0, s.length / 2);
  if (s.length > 3 && s.length % 2 === 0 && half + half === s) s = half.trim();
  if ((s.match(/"/g) ?? []).length % 2 === 1) s = s.replace(/"$/, "").trim();
  return s;
}

/** Chiave che unisce i modi diversi di scrivere lo stesso nome (maiuscole, virgolette). */
export const nameKey = (raw) => cleanName(raw).toLowerCase().replace(/["“”]/g, "").replace(/\s+/g, " ").trim();

/** Set di TCG Pocket ("A1", "A2b", "B2", "P-A"): carte solo digitali, che l'app non mostra (come isPocketSet nell'app). */
export const isPocketSet = (setId) => /^(P-[A-Z]|[AB][0-9]+[a-z]?)$/.test(setId);
const setOf = (id) => id.slice(0, id.lastIndexOf("-"));

const natural = (a, b) => String(a).localeCompare(String(b), "en", { numeric: true });

/**
 * Parte di una lingua. [lists] = [{ raw, cards: [{ id, image }] }] (una voce per nome di TCGdex);
 * [order] = id del set -> posizione (i set più recenti hanno il numero più alto); [price] = id carta -> prezzo.
 */
export function buildSection(lists, { order = new Map(), price = new Map() } = {}) {
  const groups = new Map();
  for (const { raw, cards } of lists) {
    const key = nameKey(raw);
    if (!key || !cards?.length) continue;
    const g = groups.get(key) ?? { variants: [], cards: new Map() };
    g.variants.push({ raw, count: cards.length });
    for (const c of cards) if (c?.id && !isPocketSet(setOf(c.id)) && !g.cards.has(c.id)) g.cards.set(c.id, c.image ?? null);
    if (g.cards.size) groups.set(key, g);
  }
  const rows = [...groups.values()].map((g) => {
    // Il nome da mostrare: la scrittura con più carte, ripulita.
    const name = cleanName([...g.variants].sort((a, b) => b.count - a.count)[0].raw);
    const ids = [...g.cards.keys()].sort((a, b) => (order.get(setOf(b)) ?? -1) - (order.get(setOf(a)) ?? -1) || natural(a, b));
    const withImage = ids.filter((id) => g.cards.get(id));
    const best = withImage.filter((id) => price.has(id)).sort((a, b) => price.get(b) - price.get(a))[0] ?? withImage[0];
    const queries = [...new Set(g.variants.map((v) => v.raw.toLowerCase()))];
    return { name, ids, cover: best ? g.cards.get(best).replace(ASSETS, "") : "", queries };
  }).sort((a, b) => b.ids.length - a.ids.length || a.name.localeCompare(b.name));
  const q = {};
  rows.forEach((r, i) => {
    if (r.queries.length > 1 || r.queries[0] !== r.name.toLowerCase()) q[i] = r.queries;
  });
  return { n: rows.map((r) => r.name), c: rows.map((r) => r.ids.join(" ")), f: rows.map((r) => r.cover), q };
}

/** Set Lorcana di CardTrader -> sigla di LorcanaJSON (set principali, avventure, promo). */
export function lorcanaSetCode(code) {
  const c = String(code ?? "").toLowerCase();
  if (c === "ch1") return "1";
  let m = c.match(/^lor(\d+)$/);
  if (m) return m[1];
  m = c.match(/^quest(\d+)$/);
  if (m) return `Q${m[1]}`;
  return null;
}

/** Promo: espansione CardTrader -> gruppi promo (sigle dei set di Lorcast: "cp" è la Challenge Promo del primo anno). */
const LORCANA_PROMOS = { promos: ["P1"], p2: ["P2"], p3: ["P3"], p4: ["P4"], pd1: ["PD1"], d23: ["D23"], lcp: ["C1", "cp", "C2"], dis: ["DIS"], cc: ["CC1"] };

/** Gruppo stampato sulla carta ("6/C2" nella versione CardTrader) -> gruppi promo di Lorcast. */
const PRINTED_GROUPS = { C1: ["cp"], C2: ["C2"], RPH: ["RPH"], DIS: ["DIS"], P1: ["P1"], P2: ["P2"], P3: ["P3"], P4: ["P4"], CC1: ["CC1"], D23: ["D23"], PD1: ["PD1"] };

/** Rarità con un disegno diverso dalla stampa normale. */
const ALT_ART = new Set(["enchanted", "iconic", "epic"]);

/** Nome confrontabile: senza accenti, apostrofi e virgolette ("Peter's" = "Peters"), parole separate da uno spazio. */
const lorcanaName = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’'`"“”]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Due nomi della stessa carta: uguali, uno l'inizio dell'altro, una o due lettere diverse, o lo stesso personaggio. */
function closeCardName(catalogName, lorcastName) {
  const a = lorcanaName(catalogName), b = lorcanaName(lorcastName);
  if (a === b || lorcanaName(String(catalogName).split(" // ")[0]) === b) return true;
  if (b.startsWith(`${a} `) || a.startsWith(`${b} `) || distance(a, b) <= 2) return true;
  return lorcanaName(String(catalogName).split(" - ")[0]) === lorcanaName(String(lorcastName).split(" - ")[0]);
}

/** Lo stesso illustratore (o gli stessi) scritto in due modi: maiuscole o una-due lettere. */
function sameArtists(a, b) {
  const x = a.split("|"), y = b.split("|");
  return x.length === y.length && x.every((n, i) => n.toLowerCase() === y[i].toLowerCase() || distance(n.toLowerCase(), y[i].toLowerCase()) <= 2);
}

/** Gli illustratori di [list] se sono tutti gli stessi (a meno di come sono scritti), altrimenti null. */
function onlyOne(list) {
  const out = [];
  for (const a of list) if (!out.some((o) => sameArtists(o, a))) out.push(a);
  return out.length === 1 ? out[0] : null;
}

/** Chiave di un nome per la tabella «unisci»: lettere composte allo stesso modo, senza maiuscole, virgolette e spazi doppi. */
const unionKey = (raw) => nameKey(String(raw ?? "").normalize("NFC"));

/**
 * Nome di un illustratore Lorcana com'è da mostrare: ripulito, con gli accenti composti in un modo solo ("Tözüm" arriva da
 * Lorcast in due codifiche) e, se è nella tabella [unisci] (nome -> nome per esteso), il nome scelto.
 */
export function lorcanaArtist(raw, unisci = {}) {
  const name = cleanName(raw).normalize("NFC");
  const map = unionMap(unisci);
  return map.get(unionKey(name)) ?? name;
}

const unionMaps = new WeakMap();
function unionMap(unisci) {
  if (!unisci || typeof unisci !== "object") return new Map();
  let m = unionMaps.get(unisci);
  if (!m) {
    m = new Map(Object.entries(unisci).map(([from, to]) => [unionKey(from), cleanName(to).normalize("NFC")]));
    unionMaps.set(unisci, m);
  }
  return m;
}

/**
 * Le carte di Lorcast nella forma usata da [lorcanaSection]: { cards: [{ fullName, artists, setCode, number, promoGrouping }] }.
 * Set principali e avventure ("1".."14", "Q3") con setCode; gli altri (promo, D23, Challenge...) con promoGrouping.
 */
export function fromLorcast(sets) {
  const cards = [];
  for (const { set, cards: list } of sets) {
    const code = String(set.code ?? "");
    const main = /^(\d+|Q\d+)$/i.test(code);
    for (const c of list ?? []) {
      const number = parseInt(c.collector_number, 10);
      if (!Number.isFinite(number)) continue;
      cards.push({
        fullName: c.version ? `${c.name} - ${c.version}` : c.name,
        // Più illustratori a volte in una voce sola: "Alice Pisoni / Whitney Pollett".
        artists: (c.illustrators ?? []).flatMap((x) => String(x).split(/\s*\/\s*/)).map((x) => x.trim()).filter(Boolean),
        ...(main ? { setCode: code.toUpperCase(), number } : { promoGrouping: code, number }),
        ...(c.rarity ? { rarity: String(c.rarity).toLowerCase() } : {}),
      });
    }
  }
  return { cards };
}

/** Tutte le carte di Lorcast: l'elenco dei set e le carte di ognuno, con la pausa che chiede la documentazione. */
async function lorcastCards() {
  const sets = (await getJson(`${LORCAST}/sets`)).results ?? [];
  if (sets.length < 10) throw new Error(`Lorcast: pochi set (${sets.length})`);
  const out = [];
  for (const set of sets) {
    await new Promise((r) => setTimeout(r, 200));
    out.push({ set, cards: await getJson(`${LORCAST}/sets/${encodeURIComponent(set.id)}/cards`) });
  }
  return fromLorcast(out);
}


/**
 * Illustratori delle carte Lorcana del nostro catalogo ([catalog] = lorcana.json del job) dalle carte di Lorcast
 * ([all] = [fromLorcast]) e dalla tabella a mano ([manual] = illustratori-lorcana-a-mano.json: «carte» = id del blueprint ->
 * { illustratori }, che vince su tutto; «unisci» = nome -> nome per esteso, per ogni carta). Una carta si abbina per set e numero **e stesso nome**; le promo per gruppo promo e
 * numero; le carte con un errore di stampa con la stampa normale; il resto solo se tutte le stampe con quel nome hanno lo
 * stesso illustratore (le Enchanted e molte promo hanno un disegno diverso: meglio nessun illustratore che quello di
 * un'altra stampa).
 */
export function lorcanaSection(catalog, all, manual = {}) {
  const hand = manual?.carte ?? {};
  const unisci = manual?.unisci ?? {};
  const byNumber = new Map(), byPromo = new Map(), byName = new Map(), byNameNumber = new Map(), promoByName = new Map();
  const regularByName = new Map();
  const push = (m, k, v) => { const l = m.get(k) ?? []; l.push(v); m.set(k, l); };
  for (const c of all?.cards ?? []) {
    const artists = (c.artists?.length ? c.artists : String(c.artistsText ?? "").split(/\s*\/\s*/)).map(cleanName).filter(Boolean);
    if (!artists.length) continue;
    const name = lorcanaName(c.fullName);
    const row = { name, full: c.fullName, artists };
    const joined = artists.join("|");
    if (c.promoGrouping) {
      byPromo.set(`${c.promoGrouping}|${c.number}`, row);
      push(promoByName, `${c.promoGrouping}|${name}`, joined);
    } else {
      byNumber.set(`${c.setCode}|${c.number}`, row);
      push(byNameNumber, `${name}|${c.number}`, joined);
      if (!ALT_ART.has(c.rarity)) push(regularByName, name, joined);
    }
    push(byName, name, joined);
  }
  const sets = new Map((catalog?.sets ?? []).map((s) => [s.id, s.code]));
  const cardsOf = new Map();
  let matched = 0, total = 0;
  for (const card of catalog?.cards ?? []) {
    total++;
    const code = sets.get(card.s), name = lorcanaName(card.n), num = parseInt(card.num, 10);
    let artists = null;
    // 0. Tabella a mano: il nome letto sulla carta vince su ogni abbinamento automatico.
    const own = hand[String(card.id)]?.illustratori;
    if (Array.isArray(own) && own.length) artists = own;
    // 1. Set principale e numero, col nome uguale o vicino ("Peter Pan - Never Land Prankster" scritto in due modi).
    const main = lorcanaSetCode(code);
    if (!artists && main && Number.isFinite(num)) {
      const row = byNumber.get(`${main}|${num}`);
      if (row && closeCardName(card.n, row.full)) artists = row.artists;
    }
    // 2. Promo: gruppo e numero col nome uguale, provando tutti i gruppi dell'espansione (16 dicembre 2026: prima il giro si
    //    fermava al primo gruppo col numero, "cp" della Challenge del primo anno, e le promo 6-10/C2 restavano senza).
    if (!artists && Number.isFinite(num)) {
      for (const g of LORCANA_PROMOS[code] ?? []) {
        const row = byPromo.get(`${g}|${num}`);
        if (row && row.name === name) { artists = row.artists; break; }
      }
    }
    // 3. Promo col numero diverso tra le fonti: il nome dentro il gruppo stampato sulla carta ("11/C2" = gruppo C2 di Lorcast).
    if (!artists) {
      const printed = /\b\d+[a-z]?\/([A-Z]+\d*)\b/.exec(String(card.v ?? ""))?.[1];
      const one = onlyOne((PRINTED_GROUPS[printed] ?? []).flatMap((g) => promoByName.get(`${g}|${name}`) ?? []));
      if (one) artists = one.split("|");
    }
    // 4. Nome e numero insieme in un set principale (ristampe e foil dei mazzi col numero del set).
    if (!artists && Number.isFinite(num)) {
      const one = onlyOne(byNameNumber.get(`${name}|${num}`) ?? []);
      if (one) artists = one.split("|");
    }
    // 5. Carte con un errore di stampa (espansione "Errata Cards"): il disegno è quello della stampa normale, quindi bastano
    //    le stampe dei set principali senza le rarità col disegno diverso (Enchanted, Iconic, Epic), se hanno tutte lo stesso
    //    illustratore (Stitch - Carefree Surfer senza il secondo segnalino: 21/204 di Marcel Berg, l'Enchanted è di un altro).
    if (!artists && code === "err-lorcana") {
      const one = onlyOne(regularByName.get(name) ?? []);
      if (one) artists = one.split("|");
    }
    // 6. Un nome con un solo disegno in tutte le fonti.
    if (!artists) {
      const same = new Set(byName.get(name) ?? []);
      if (same.size === 1) artists = [...same][0].split("|");
    }
    if (!artists) continue;
    matched++;
    for (const a of [...new Set(artists.map((x) => lorcanaArtist(x, unisci)).filter(Boolean))]) {
      const list = cardsOf.get(a) ?? [];
      list.push(card.id);
      cardsOf.set(a, list);
    }
  }
  const rows = mergeSpellings(cardsOf).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  return { n: rows.map((r) => r[0]), c: rows.map((r) => r[1].join(" ")), matched, total };
}

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

/**
 * Lo stesso illustratore scritto in più modi nelle fonti ("Jochem Van Gool", "Jochem van Gool", "Jochem van Goor"; "Livio
 * Caciattore"): una voce sola col nome scritto più spesso. Si uniscono i nomi con la stessa [nameKey] e quelli a una o due
 * lettere di distanza con lo stesso nome di battesimo, solo se uno dei due ha almeno 5 volte le carte dell'altro (due persone
 * con nomi simili, come Livio e Michela Cacciatore, restano due).
 */
export function mergeSpellings(cardsOf) {
  const rows = [...cardsOf.entries()].map(([name, ids]) => [name, [...ids]]).sort((a, b) => b[1].length - a[1].length);
  const out = [];
  for (const [name, ids] of rows) {
    const first = nameKey(name).split(" ")[0];
    const into = out.find(([n, list]) => nameKey(n) === nameKey(name)
      || (nameKey(n).split(" ")[0] === first && distance(nameKey(n), nameKey(name)) <= 2 && list.length >= 5 * ids.length));
    if (into) {
      for (const id of ids) if (!into[1].includes(id)) into[1].push(id);
    } else out.push([name, ids]);
  }
  return out;
}

async function getJson(url, opts) {
  const res = await fetchRetry(url, { headers: HEADERS }, opts);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/** Tutti gli illustratori di una lingua da TCGdex: { lists, failed }. */
async function tcgdexLists(lang) {
  const names = await getJson(`${TCGDEX}/${lang}/illustrators`);
  const lists = [];
  let failed = 0;
  // TCGdex non distingue maiuscole e minuscole nel nome: una richiesta per scrittura diversa.
  const distinct = [...new Map(names.map((n) => [String(n).toLowerCase(), n])).values()];
  await pool(distinct, 6, async (raw) => {
    try {
      const d = await getJson(`${TCGDEX}/${lang}/illustrators/${encodeURIComponent(raw)}`, { attempts: 4, waitMs: 3000, maxWaitMs: 10000, log: () => {} });
      lists.push({ raw, cards: d.cards ?? [] });
    } catch {
      failed++;
    }
  });
  return { lists, failed, names: distinct.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cardsFile, lorcanaFile, out] = process.argv.slice(2);
  const readJson = (f) => (!f || f === "-" ? Promise.resolve(null) : fs.readFile(f, "utf8").then(JSON.parse).catch(() => null));
  const previous = await getJson(`${PUBLISHED}?t=${Date.now()}`, { attempts: 2, waitMs: 2000, log: () => {} }).catch(() => null);
  // Prezzo delle carte inglesi (prodotto Cardmarket della carta nella cache di tcgdex-scan + tendenza del listino), per
  // la foto di copertina: la carta più preziosa di ogni illustratore.
  const price = new Map();
  const cards = await readJson(cardsFile);
  if (cards) {
    const guide = await readGuide(6).then((g) => g.priceGuides ?? []).catch(() => []);
    const trend = new Map();
    for (const g of guide) {
      const t = g.trend, a = g.avg30;
      if (t >= 1 && a > 0 && t <= a * 2.5 && t >= a / 2.5) trend.set(g.idProduct, t);
    }
    for (const c of Object.values(cards)) if (trend.has(c.cm)) price.set(c.id, trend.get(c.cm));
  }
  const pk = {};
  const notes = [];
  for (const lang of LANGS) {
    try {
      const sets = await getJson(`${TCGDEX}/${lang}/sets`);
      const order = new Map(sets.map((s, i) => [s.id, i]));
      const { lists, failed, names } = await tcgdexLists(lang);
      if (failed > names * MAX_FAILED && previous?.pk?.[lang]) {
        pk[lang] = previous.pk[lang];
        notes.push(`${lang} come pubblicato (${failed} illustratori non letti su ${names})`);
        continue;
      }
      pk[lang] = buildSection(lists, { order, price: lang === "en" ? price : new Map() });
      const count = pk[lang].c.reduce((n, s) => n + (s ? s.split(" ").length : 0), 0);
      notes.push(`${lang} ${pk[lang].n.length} illustratori e ${count} carte${failed ? ` (${failed} non letti)` : ""}`);
    } catch (e) {
      if (previous?.pk?.[lang]) pk[lang] = previous.pk[lang];
      notes.push(`${lang} non letto${previous?.pk?.[lang] ? ", come pubblicato" : ""} (${e.message.slice(0, 60)})`);
    }
  }
  if (!pk.en?.n?.length) throw new Error("nessun illustratore in inglese: file non scritto");
  let lc = previous?.lc ?? null;
  const catalog = await readJson(lorcanaFile);
  if (catalog) {
    try {
      const manual = JSON.parse(await fs.readFile(MANUAL_PATH, "utf8"));
      const s = lorcanaSection(catalog, await lorcastCards(), manual);
      if (s.n.length) lc = { n: s.n, c: s.c };
      notes.push(`Lorcana ${s.n.length} illustratori, ${s.matched} carte su ${s.total}`);
    } catch (e) {
      notes.push(`Lorcana non letto (${e.message.slice(0, 60)})`);
    }
  }
  await fs.writeFile(out, JSON.stringify({ v: 1, updated: new Date().toISOString(), pk, ...(lc ? { lc } : {}) }));
  console.log(`Illustratori: ${notes.join("; ")}`);
}
