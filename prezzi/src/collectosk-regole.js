// Topps di calcio e Formula 1 da Collectosk (dicembre 2026): regole pure, senza rete né file (le prova
// prezzi/test/collectosk.test.js; il programma della notte è collectosk.js). Collectosk (https://www.collectosk.com, rivista di
// Olaf Klingels) ha dato il permesso di leggere i suoi elenchi a queste condizioni, da rispettare alla lettera:
//   - richieste al minimo, user-agent CollectorOneBot/1.0, solo tra le 04:00 e le 06:00 ora tedesca, una ogni 10 secondi, al
//     massimo 150 a notte in tutto (robots.txt, mappe e immagini comprese);
//   - solo le pagine dei prodotti Topps di calcio e Formula 1; dopo la prima lettura solo quelle nuove o cambiate (lastmod);
//   - robots.txt riletto ogni notte e rispettato;
//   - mai ridistribuire i dati grezzi: le pagine lette stanno solo nello spazio privato, mai nel repository né nei registri;
//   - ogni prodotto porta l'indirizzo della sua pagina su Collectosk (la fonte da mostrare).
//
// ===== FORMATO DEI FILE PUBBLICI (https://dati.collectorone.app/topps-sport/v1/), per chi scrive il lettore dell'app =====
// JSON in UTF-8, senza spazi. Un campo facoltativo che non c'è manca del tutto (mai null). «v» = versione del formato (1).
//
// indice.json
//   { "v": 1,
//     "aggiornato": "2026-12-23",          giorno (Berlino) in cui il contenuto è cambiato l'ultima volta
//     "fonte": { "n": "Collectosk", "u": "https://www.collectosk.com/" },
//     "nomi": { "calcio": "9f3c01ab", "f1": "77d0e2c4" },   impronta di nomi-calcio.json e nomi-f1.json (vedi "h")
//     "p": [ {                             un elemento per prodotto, dalla stagione più recente, poi per nome
//        "id": 218,                        id del prodotto = nome del file p/<id>.json
//        "n": "2023-24 Topps Chrome Bundesliga",   nome breve (nomeBreve): senza "Soccer Cards", "Racing Cards", "Trading Card
//                                          Game"…, "MLS" per "Major League Soccer", al massimo 80 caratteri. È il testo «set» delle
//                                          carte che l'app fa da qui (ToppsFree: set, numero, nome e versione danno l'ID della copia
//                                          nelle collezioni) e la parola di ricerca su eBay: una volta pubblicato NON deve cambiare
//                                          per lo stesso prodotto. Per questo resta scritto nello stato privato, per id (nomiBrevi), e non si
//                                          ricalcola, nemmeno se il sito cambia titolo o indirizzo o qui cambia la regola.
//        "s": "calcio",                    "calcio" oppure "f1"
//        "a": "2023-24",                   stagione "AAAA-AA" oppure anno "AAAA" (facoltativo)
//        "c": 509,                         numero di carte
//        "k": 20,                          numero di sottoinsiemi (gli elementi di "b" in p/<id>.json)
//        "u": "https://www.collectosk.com/…/",   pagina del prodotto: la fonte, da mostrare sempre
//        "d": "2024-06-19",                data d'uscita, "AAAA", "AAAA-MM" o "AAAA-MM-GG" (facoltativo)
//        "h": "1a2b3c4d",                  impronta del file p/<id>.json: le prime 8 cifre del suo md5. Cambia quando cambia il
//                                          file: l'app riscarica un prodotto solo se quella del file che ha è diversa
//        "i": "https://dati.collectorone.app/immagini/topps/sport/218.webp"   copertina, solo quando c'è (facoltativo)
//     } ] }
//
// p/<id>.json
//   { "v": 1, "id": 218, "n": …, "s": …, "a": …, "u": …, "d": …     come nell'indice
//     "f": ["Hobby Box", "Blaster Box"],   confezioni in vendita, solo il nome (facoltativo)
//     "t": ["FC Prova", …],             dizionario delle squadre: le carte ci puntano con la posizione (da 0)
//     "b": [ {                             sottoinsiemi, nell'ordine della pagina
//        "t": "base",                      scheda della pagina: base, inserts, auto, rel, ar, limited… (testo libero: una
//                                          scheda che l'app non conosce si mostra come «altro»)
//        "n": "Base Set · Common",         titolo; un sottoinsieme dentro un altro ha i due titoli uniti da " · "
//        "g": "Extra Cards",               titolo del gruppo di sottoinsiemi sopra di lui (facoltativo)
//        "q": 100,                         carte dichiarate dalla pagina (facoltativo; può non tornare con quelle in "c")
//        "r": 5,                           tiratura della versione normale: vale per ogni carta che non ha la sua (facoltativo)
//        "x": 1,                           la versione normale NON esiste, ci sono solo le parallele: mai proporla (facoltativo)
//        "p": [["Refractor"], ["Purple", 299], ["SuperFractor", 1]],   parallele: [nome] o [nome, tiratura] (facoltativo)
//        "c": [ carta, … ]
//     } ] }
//   carta = [id, numero, nome, squadra, rookie, tiratura, testo], con i valori di partenza in fondo tolti:
//        0 id        intero, unico in tutto il catalogo: l'id della carta su Collectosk (positivo); negativo = la pagina non lo
//                    dava, calcolato da prodotto, sottoinsieme, numero e nome
//        1 numero    testo: "1", "BCA-AK", "LE30"; "" = la pagina non lo dice
//        2 nome      testo, mai vuoto; più persone sulla stessa carta divise da " / "
//        3 squadra   posizione in "t"; -1 = nessuna (leggende, loghi dei club: lì il nome È la squadra)      partenza -1
//                    Persone di squadre diverse: la voce di "t" ha le squadre divise da " / " ("FC Prova / AC Fantasia / FC
//                    Prova"), nell'ordine delle persone; quando sono tante quante le persone, la prima è della prima e così
//                    via. Tutti della stessa squadra: una voce normale. Per filtrare per squadra dividere sempre su " / ".
//        4 rookie    1 = carta rookie (bollino RC)                                                              partenza 0
//        5 tiratura  copie stampate (250 = "/250"; 1 = pezzo unico); 0 = quella del sottoinsieme ("r"), se c'è  partenza 0
//        6 testo     quello che resta: "Bronze", "Cars", "MA Debut", "Starterpack only"; più cose divise da " · "  partenza ""
//     Esempi (nomi inventati): [5001,"1","Ugo Esempio",0]   [5002,"JR-UE","Ugo Esempio",3,0,250]   [5003,"78","Ada Campione"]
//
// nomi-calcio.json, nomi-f1.json (ricerca per nome)
//   { "v": 1, "p": [218, 750, …],          id dei prodotti
//     "n": ["Ada Campione", …],           nomi (una persona per voce, anche dalle carte con più persone), in ordine alfabetico
//     "r": [[0, 3], …] }                   stessa posizione di "n": posizioni in "p" dei prodotti in cui compare, crescenti
//   Nomi uguali senza contare maiuscole e accenti sono una voce sola (la grafia più usata). Per cercare: togliere accenti e
//   maiuscole dalle due parti.
// =====================================================================================================================

export const SITO = "https://www.collectosk.com";
export const MAPPA = `${SITO}/sitemaps.xml`;
export const ROBOTS = `${SITO}/robots.txt`;
export const AGENTE = "CollectorOneBot/1.0 (+https://collectorone.app)";
export const FONTE = { n: "Collectosk", u: `${SITO}/` };
export const COPERTINE_URL = "https://dati.collectorone.app/immagini/topps/sport";
/** Condizioni di Collectosk: non si cambiano senza il loro accordo. */
export const PAUSA_MS = 10_000;
export const TETTO_NOTTE = 150;
/** Minuti del giorno a Berlino: la prima richiesta non prima delle 04:00, l'ultima parte prima delle 05:50. */
export const FINESTRA = { da: 4 * 60, a: 5 * 60 + 50 };
/** Da alzare quando cambia la scelta delle pagine: la notte dopo la mappa si rilegge anche se non è cambiata. */
export const VERSIONE_AMBITO = 1;

// --- Testo e HTML ----------------------------------------------------------------------------------------------------

const LATIN1 = ("nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro " +
  "para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave " +
  "Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc " +
  "Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc " +
  "iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml").split(" ");
const ENTITA = new Map([
  ["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"], ["ndash", "–"], ["mdash", "—"], ["hellip", "…"],
  ["lsquo", "‘"], ["rsquo", "’"], ["sbquo", "‚"], ["ldquo", "“"], ["rdquo", "”"], ["bdquo", "„"], ["bull", "•"], ["trade", "™"],
  ["euro", "€"], ["Scaron", "Š"], ["scaron", "š"], ["OElig", "Œ"], ["oelig", "œ"], ["Yuml", "Ÿ"], ["thinsp", " "], ["ensp", " "],
  ["emsp", " "], ["zwnj", ""], ["zwj", ""],
  ...LATIN1.map((n, i) => [n, String.fromCharCode(160 + i)]),
]);

/** Testo con le entità HTML sciolte (una volta sola: "&amp;#8211;" resta "&#8211;"). */
export function entita(s) {
  return String(s ?? "").replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,30});/gi, (m, e) => {
    if (e[0] !== "#") return ENTITA.get(e) ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });
}

/** Spazi (anche quelli fissi) ridotti a uno, caratteri invisibili e di controllo tolti, al massimo 300 caratteri. */
export function pulito(s) {
  return String(s ?? "")
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim().normalize("NFC").slice(0, 300).trim();
}

const VUOTI = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const GREZZI = new Set(["script", "style", "textarea", "title", "noscript", "template"]);

/**
 * Lettura dell'HTML senza dipendenze: un albero { tag, attr, figli } con i testi come stringhe. Basta per pagine ben fatte;
 * un tag chiuso che non era aperto si ignora, uno mai chiuso finisce col suo contenitore. Script, stili e simili si saltano.
 */
export function albero(html) {
  const s = String(html ?? "");
  const radice = { tag: "", attr: new Map(), figli: [] };
  const pila = [radice];
  let i = 0;
  const testo = (a, b) => { if (b > a) pila[pila.length - 1].figli.push(entita(s.slice(a, b))); };
  while (i < s.length) {
    let j = s.indexOf("<", i);
    while (j >= 0 && !/[a-zA-Z/!?]/.test(s[j + 1] ?? "")) j = s.indexOf("<", j + 1); // "<" scritto nel testo
    if (j < 0) { testo(i, s.length); break; }
    testo(i, j);
    if (s.startsWith("<!--", j)) {
      const f = s.indexOf("-->", j + 4);
      i = f < 0 ? s.length : f + 3;
      continue;
    }
    if (s[j + 1] === "!" || s[j + 1] === "?") {
      const f = s.indexOf(">", j);
      i = f < 0 ? s.length : f + 1;
      continue;
    }
    const chiuso = s[j + 1] === "/";
    let k = j + (chiuso ? 2 : 1);
    const inizioNome = k;
    while (k < s.length && !/[\s/>]/.test(s[k])) k++;
    const tag = s.slice(inizioNome, k).toLowerCase();
    // Attributi: fino al ">" fuori dalle virgolette.
    const attr = new Map();
    while (k < s.length && s[k] !== ">") {
      if (/[\s/]/.test(s[k])) { k++; continue; }
      const a = k;
      while (k < s.length && !/[\s=>/]/.test(s[k])) k++;
      const nome = s.slice(a, k).toLowerCase();
      while (/\s/.test(s[k] ?? "")) k++;
      let valore = "";
      if (s[k] === "=") {
        k++;
        while (/\s/.test(s[k] ?? "")) k++;
        const v = s[k];
        if (v === '"' || v === "'") {
          const f = s.indexOf(v, k + 1);
          valore = s.slice(k + 1, f < 0 ? s.length : f);
          k = f < 0 ? s.length : f + 1;
        } else {
          const b = k;
          while (k < s.length && !/[\s>]/.test(s[k])) k++;
          valore = s.slice(b, k);
        }
      }
      if (nome && !attr.has(nome)) attr.set(nome, entita(valore));
      if (k === a) k++; // carattere che non è né nome né valore: avanti comunque
    }
    i = k + 1;
    if (chiuso) {
      let p = pila.length - 1;
      while (p > 0 && pila[p].tag !== tag) p--;
      if (p > 0) pila.length = p;
      continue;
    }
    const nodo = { tag, attr, figli: [] };
    pila[pila.length - 1].figli.push(nodo);
    if (VUOTI.has(tag)) continue;
    if (GREZZI.has(tag)) {
      const re = new RegExp(`</${tag}[\\s>]`, "gi");
      re.lastIndex = i;
      const m = re.exec(s);
      if (tag === "title") nodo.figli.push(entita(s.slice(i, m ? m.index : s.length)));
      const f = m ? s.indexOf(">", m.index) : -1;
      i = f < 0 ? s.length : f + 1;
      continue;
    }
    pila.push(nodo);
  }
  return radice;
}

const eNodo = (n) => typeof n !== "string";
const classi = (n) => (n.attr.get("class") ?? "").split(/\s+/);
const haClasse = (n, c) => classi(n).includes(c);
function testoDi(n) {
  if (!eNodo(n)) return n;
  return n.tag === "br" ? " " : n.figli.map(testoDi).join("");
}
/** Tutti i nodi sotto [n] che rispondono a [come], nell'ordine della pagina. */
function trova(n, come, out = []) {
  for (const f of n.figli) {
    if (!eNodo(f)) continue;
    if (come(f)) out.push(f);
    trova(f, come, out);
  }
  return out;
}
const conClasse = (n, c) => trova(n, (x) => haClasse(x, c));

// --- Quali pagine -----------------------------------------------------------------------------------------------------

const ALTRI_SPORT = [
  ["football americano", /(^|-)(nfl|football-cards?)(-|$)/], ["tennis", /(^|-)tennis(-|$)/], ["freccette", /(^|-)darts?(-|$)/],
  ["baseball", /(^|-)(mlb|baseball)(-|$)/], ["basket", /(^|-)(nba|wnba|basketball|euroleague)(-|$)/],
  ["hockey", /(^|-)(nhl|hockey)(-|$)/], ["lotta", /(^|-)(ufc|mma|wwe|wrestling|boxing|combat)(-|$)/],
  ["olimpiadi o più sport", /(^|-)(olympics?|paralympics?|multisport|team-gb)(-|$)/],
  ["altro sport", /(^|-)(golf|cricket|rugby|handball|volleyball|cycling)(-|$)/],
  // Carte solo digitali (NFT): non sono carte da collezione di carta, fuori (22 dicembre 2026).
  ["carte digitali", /(^|-)(nft|digital)(-|$)/],
];
const SPETTACOLO = new RegExp("(^|-)(marvel|disney|star-wars|dune|toy-story|pixar|deadpool|mandalorian|captain-america|" +
  "fantastic-four|x-men|avengers|spider-man|pokemon|minecraft|fortnite|stranger-things|garbage-pail-kids|mars-attacks|harry-potter)(-|$)");
const TOPPS = /(^|-)(topps|match-attax|turbo-attax|merlin|bowman)(-|$)/;
/** Una pagina di prodotto lo dice nel nome ("…-soccer-cards", "…-sticker", "…-team-set"); le notizie no. */
const PRODOTTO = /(^|-)(cards?|stickers?|set|sets|album|binder|tin|tins|collection)(-|$)/;
const F1 = /(^|-)(f1|formula-1|formula-one|turbo-attax)(-|$)/;
const SCUDERIE = "mclaren|williams|ferrari|mercedes|haas|alpine|aston-martin|sauber|audi|cadillac|red-bull-racing|racing-bulls|alphatauri";
const SCUDERIA = new RegExp(`(^|-)(${SCUDERIE})(-|$)`);
const ALTRE_CORSE = /(^|-)(nascar|indycar|motogp|formula-(2|3|e)|f[23]|rally|wec|le-mans|dtm|supercross)(-|$)/;
const CALCIO = new RegExp("(^|-)(soccer|match-attax|bundesliga|uefa|champions-league|europa-league|euro|premier-league|laliga|" +
  "la-liga|serie-a|ligue-1|eredivisie|super-lig|mls|nwsl|major-league-soccer|fifa|world-cup|copa|dfb|fussball)(-|$)");
const CLUB = new RegExp("(^|-)(fc|afc|cf|bvb|borussia|bayern|barcelona|real-madrid|atletico|juventus|ac-milan|inter|" +
  "paris-saint-germain|psg|chelsea|liverpool|arsenal|manchester|tottenham|rb-leipzig|salzburg|benfica|ajax|galatasaray|real-sociedad)(-|$)");

/** "…/2023-24-topps-chrome-…/" -> "2023-24-topps-chrome-…"; null se non è una pagina semplice del sito. */
export function slugDi(indirizzo) {
  const m = /^https:\/\/www\.collectosk\.com\/([a-z0-9][a-z0-9-]{2,200})\/$/.exec(String(indirizzo ?? ""));
  return m ? m[1] : null;
}
export const paginaDi = (slug) => `${SITO}/${slug}/`;

/**
 * La pagina è un prodotto Topps di calcio o Formula 1? Decide il nome nell'indirizzo; [cartella] (la cartella dell'immagine
 * nella mappa: "soccer", "racing"…) serve solo quando il nome dice che è un prodotto Topps ma non lo sport.
 * Restituisce { dentro, sport, motivo, dubbio? }: motivo dice sempre perché.
 */
export function ambito(slug, cartella = "") {
  const fuori = (motivo) => ({ dentro: false, sport: null, motivo });
  if (!slug) return fuori("indirizzo non riconosciuto");
  if (!TOPPS.test(slug)) return fuori("non è Topps");
  for (const [nome, re] of ALTRI_SPORT) if (re.test(slug)) return fuori(nome);
  if (SPETTACOLO.test(slug)) return fuori("spettacolo");
  if (!PRODOTTO.test(slug)) return fuori("notizia, non un prodotto");
  if (/(^|-)panini(-|$)/.test(slug)) return fuori("anche Panini");
  if (F1.test(slug)) return { dentro: true, sport: "f1", motivo: "Formula 1 nel nome" };
  if (/(^|-)racing(-|$)/.test(slug)) {
    if (ALTRE_CORSE.test(slug)) return fuori("corse, non Formula 1");
    if (SCUDERIA.test(slug)) return { dentro: true, sport: "f1", motivo: "scuderia di Formula 1", dubbio: true };
    return fuori("corse, Formula 1 non scritta");
  }
  if (CALCIO.test(slug)) return { dentro: true, sport: "calcio", motivo: "calcio nel nome" };
  if (CLUB.test(slug)) return { dentro: true, sport: "calcio", motivo: "squadra di calcio nel nome", dubbio: true };
  if (cartella === "soccer") return { dentro: true, sport: "calcio", motivo: "cartella soccer", dubbio: true };
  return fuori("sport non riconosciuto");
}

/** Stagione dal nome nell'indirizzo ("2023-24", o l'anno "2026"; se comincia con l'anno vale quello, anche se più avanti ce n'è
 *  un altro: "2024-topps-…-triplete-2008-09-…" è del 2024), altrimenti da un testo ("Soccer Season 2023/24"); o null. */
export function stagione(slug, testo = "") {
  const davanti = /^((?:19|20)\d\d)-(\d\d-)?/.exec(String(slug ?? ""));
  if (davanti && !(davanti[2] && (Number(davanti[1]) + 1) % 100 === Number(davanti[2].slice(0, 2)))) return davanti[1];
  for (const s of [String(slug ?? ""), String(testo ?? "").replace(/\//g, "-")]) {
    for (const m of s.matchAll(/(?<!\d)((?:19|20)\d\d)-(\d\d)(?!\d)/g)) {
      if ((Number(m[1]) + 1) % 100 === Number(m[2])) return `${m[1]}-${m[2]}`;
    }
    const y = /(?<!\d)((?:19|20)\d\d)(?!\d)/.exec(s);
    if (y) return y[1];
  }
  return null;
}

// --- Mappa del sito e robots.txt ----------------------------------------------------------------------------------------

/**
 * Mappa del sito: { indice: true, voci: [{ loc, lastmod }] } per un indice di mappe, { indice: false, voci: [{ loc, lastmod,
 * cartella }] } per un elenco di pagine. null se non è una mappa.
 */
export function leggiMappa(xml) {
  const s = String(xml ?? "");
  const indice = /<sitemapindex[\s>]/.test(s);
  if (!indice && !/<urlset[\s>]/.test(s)) return null;
  // Una mappa troncata non si usa: le pagine che mancano sembrerebbero tolte dal sito.
  if (!s.includes(indice ? "</sitemapindex>" : "</urlset>")) return null;
  const pezzo = indice ? "sitemap" : "url";
  const campo = (b, n) => {
    const m = new RegExp(`<${n}>([\\s\\S]*?)</${n}>`).exec(b);
    return m ? entita(m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")).trim() : "";
  };
  const voci = [];
  for (const b of s.split(`<${pezzo}>`).slice(1)) {
    const corpo = b.split(`</${pezzo}>`)[0];
    const loc = campo(corpo, "loc");
    if (!loc) continue;
    const v = { loc, lastmod: campo(corpo, "lastmod") };
    if (!indice) v.cartella = /\/wp-content\/uploads\/([a-z-]+)\//.exec(campo(corpo, "image:loc"))?.[1] ?? "";
    voci.push(v);
  }
  return { indice, voci };
}

/** Le mappe degli articoli in un indice (le pagine dei prodotti sono articoli): post-sitemap1.xml, post-sitemap2.xml… */
export function mappeArticoli(voci) {
  return voci.filter((v) => /^https:\/\/www\.collectosk\.com\/post-sitemap\d*\.xml$/.test(v.loc));
}

/**
 * robots.txt: funzione (percorso) -> true se CollectorOneBot può leggerlo. Vale il gruppo di CollectorOneBot se c'è, altrimenti
 * quello di "*"; decide la regola più lunga, a parità Allow; "*" = qualsiasi testo, "$" in fondo = fine dell'indirizzo.
 */
export function leggiRobots(testo, agente = "collectoronebot") {
  const gruppi = [];
  let g = null;
  let inRegole = false;
  for (const riga of String(testo ?? "").replace(/^\ufeff/, "").split(/\r\n|\r|\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(riga.replace(/#.*$/, ""));
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === "user-agent") {
      if (!g || inRegole) { g = { agenti: [], regole: [] }; gruppi.push(g); inRegole = false; }
      g.agenti.push(m[2].toLowerCase());
    } else if (k === "allow" || k === "disallow") {
      inRegole = true;
      if (g && m[2]) g.regole.push({ ok: k === "allow", p: m[2] });
    }
  }
  const nostri = gruppi.filter((x) => x.agenti.some((a) => a.split("/")[0].trim() === agente));
  const regole = (nostri.length ? nostri : gruppi.filter((x) => x.agenti.includes("*"))).flatMap((x) => x.regole);
  return (percorso) => {
    let ok = true;
    let lunga = -1;
    for (const r of regole) {
      if (!corrisponde(r.p, percorso)) continue;
      if (r.p.length > lunga || (r.p.length === lunga && r.ok)) { ok = r.ok; lunga = r.p.length; }
    }
    return ok;
  };
}

/** Un motivo di robots.txt sul percorso, senza espressioni regolari (un motivo con tanti "*" non deve bloccare il giro). */
function corrisponde(motivo, percorso) {
  const fine = motivo.endsWith("$");
  const pezzi = (fine ? motivo.slice(0, -1) : motivo).split("*");
  if (!percorso.startsWith(pezzi[0])) return false;
  let i = pezzi[0].length;
  for (let k = 1; k < pezzi.length; k++) {
    if (k === pezzi.length - 1 && fine) return percorso.length - pezzi[k].length >= i && percorso.endsWith(pezzi[k]);
    const j = percorso.indexOf(pezzi[k], i);
    if (j < 0) return false;
    i = j + pezzi[k].length;
  }
  return !fine || i === percorso.length;
}

/** Percorso e parametri di un indirizzo, come li confronta robots.txt. */
export function percorsoDi(indirizzo) {
  const u = new URL(indirizzo);
  return u.pathname + u.search;
}

// --- Orari e piano della notte -----------------------------------------------------------------------------------------------

const ORA_BERLINO = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** Giorno ("AAAA-MM-GG") e minuti dalla mezzanotte a Berlino di un istante in ms (ora legale compresa). */
export function berlino(ms) {
  const p = Object.fromEntries(ORA_BERLINO.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { giorno: `${p.year}-${p.month}-${p.day}`, minuti: Number(p.hour) * 60 + Number(p.minute) };
}

/** Una richiesta può partire adesso? */
export function inFinestra(ms) {
  const m = berlino(ms).minuti;
  return m >= FINESTRA.da && m < FINESTRA.a;
}

/**
 * Le pagine da leggere, al massimo [posti]: prima quelle mai lette (dalla stagione più recente, poi per nome), poi quelle
 * cambiate dopo la lettura (dal cambiamento più vecchio). [pagine] = { slug: { lm, letto } }: lm = data della mappa, letto =
 * data della mappa quando si è letta (assente = mai letta), via = non è più nella mappa.
 */
export function piano(pagine, posti = Infinity) {
  const nomi = Object.keys(pagine).filter((s) => !pagine[s].via);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const nuove = nomi.filter((s) => pagine[s].letto == null)
    .sort((a, b) => cmp(stagione(b) ?? "", stagione(a) ?? "") || cmp(a, b));
  const cambiate = nomi.filter((s) => pagine[s].letto != null && pagine[s].letto !== pagine[s].lm)
    .sort((a, b) => cmp(pagine[a].lm, pagine[b].lm) || cmp(a, b));
  return [...nuove, ...cambiate].slice(0, Math.max(0, posti));
}

/** La risposta è una pagina di verifica (Cloudflare e simili) invece di quella chiesta? */
export function paginaDiVerifica(html, intestazioni = null) {
  if (intestazioni?.get?.("cf-mitigated")) return true;
  const s = String(html ?? "");
  const titolo = entita(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(s)?.[1] ?? "");
  if (/just a moment|attention required|access denied|checking your browser|einen moment|un momento|are you (a )?human/i.test(titolo)) return true;
  return !/entry-title/.test(s) && /cf-chl|challenge-platform|captcha/i.test(s);
}

// --- Lettura di una carta -----------------------------------------------------------------------------------------------------

/** Parole maiuscole con cui comincia il nome di un club o di un'organizzazione: non sono il numero della carta. */
const NON_NUMERI = new Set(("FC SC SV RB AC AS SS SL CF CD CA CR AFC FSV VFB VFL TSG BSC SSC SSV OGC RC UD US UC AZ PSV PSG BVB HSV FCB " +
  "FCA LAFC NK FK HNK GNK KV KRC KAA LOSC RCD SK BK IF IK FF DFL DFB UEFA FIFA MLS USA UAE DC NY CSKA TV VAR MVP OMB GOAT").split(" "));
const CODICE_SICURO = /^[A-Z0-9ÄÖÜ]+(?:[-_./][A-Z0-9ÄÖÜ]+)+[a-z]?$/;

const cifra = (s) => /\d/.test(s);
const tuttoMaiuscolo = (s) => { const t = s.replace(/\(.*$/, ""); return /\p{L}/u.test(t) && t === t.toUpperCase(); };
/** "JAN-NIKLAS PROVA": un nome composto scritto in maiuscolo, non un codice (un pezzo troppo lungo e il resto maiuscolo). */
const nomeInMaiuscolo = (p, resto) => CODICE_SICURO.test(p) && !cifra(p) && p.split(/[-_./]/).some((x) => x.length > 5) && tuttoMaiuscolo(resto);
/** Dove le carte non sono numerate una sigla vale come numero solo se non può essere un nome: con una cifra, o corta e seguita da un nome normale. */
const codiceDaSolo = (p, resto) => CODICE_SICURO.test(p) && (cifra(p) || (p.split(/[-_./]/).every((x) => x.length <= 5) && !tuttoMaiuscolo(resto)));

/** La prima parola sembra il numero di una carta: "12", "12a", "LE30", "BCA-AK", "SGS_AL". Mai "1." di "1. FC Köln". */
function codice(p) {
  return /^#?\d{1,4}[a-zA-Z]?$/.test(p) || /^[A-Z]{1,5}\d{1,4}[A-Z]?$/.test(p) || CODICE_SICURO.test(p);
}
/** "FDS-McL": dopo il trattino anche minuscole; vale solo dove le carte sono numerate (numerazione "codice"). */
const CODICE_MISTO = /^[A-Z0-9]{1,6}[-_][A-Z0-9][A-Za-z0-9]{0,6}$/;
/** "ENG 5 Nome": sigla e numero staccati. */
const DOPPIO = /^([A-Z]{2,4} \d{1,3}[a-z]?) (\S.*)$/;
function siglaMaiuscola(testo) {
  const m = /^([A-ZÄÖÜ]{2,7}) (.+)$/.exec(testo);
  if (!m) return false;
  const nome = m[2].replace(/\(.*$/, "").trim();
  // "FC Fabio Campione" è la sigla di una persona, "FC Prova Calcio" un club.
  if (NON_NUMERI.has(m[1]) && nome.split(" ").map((x) => x[0]).join("").toUpperCase() !== m[1]) return false;
  return nome.split(" ").length >= 2 && nome !== nome.toUpperCase(); // "FULMINE Rino Fulmine", non "JJ Prova"
}

/**
 * Come sono numerate le carte di un sottoinsieme, guardandole tutte insieme (una sola non basta: "1899 Inventata"):
 * "doppio" = sigla e numero staccati, "sigla" = una sigla maiuscola per ogni carta, "codice" = numeri, "" = senza numeri.
 */
export function numerazione(testi) {
  const n = testi.length || 1;
  if (testi.filter((t) => DOPPIO.test(t) && !NON_NUMERI.has(t.split(" ")[0])).length / n >= 0.5) return "doppio";
  const conCodice = (t) => { const p = t.split(" ")[0]; const resto = t.slice(p.length + 1); return resto && codice(p) && !nomeInMaiuscolo(p, resto); };
  if (testi.filter(conCodice).length / n >= 0.5) return "codice";
  if (testi.length && testi.every(siglaMaiuscola)) return "sigla";
  return "";
}

/** Divide "Nome (Squadra) coda" in pezzi: [{ t: testo }, { p: contenuto tra parentesi }], contando le parentesi annidate. */
function parentesi(s) {
  const out = [];
  let a = 0;
  let livello = 0;
  let da = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") { if (livello++ === 0) { out.push({ t: s.slice(a, i) }); da = i + 1; } }
    else if (s[i] === ")" && livello > 0 && --livello === 0) { out.push({ p: s.slice(da, i) }); a = i + 1; }
  }
  if (livello > 0) return [{ t: s }]; // parentesi mai chiusa: tutto nome
  out.push({ t: s.slice(a) });
  return out;
}

/** "/250" -> 250, "1/1" -> 1, "/1.000" -> 1000; null se non è una tiratura. */
function tiratura(s) {
  const m = /^(1)?\s?\/\s?(\d{1,3}(?:[.,]\d{3})+|\d{1,6})$/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[2].replace(/[.,]/g, ""));
  return n > 0 && (!m[1] || n === 1) ? n : null;
}

/** "Purple – /299" -> { nome: "Purple", tiratura: 299 }; "Refractor" -> tiratura null. */
export function leggiParallela(testo) {
  const s = pulito(testo).replace(/^•\s*/, "");
  const m = /^(.*?)(?:\s*[–—-]\s*|\s+)(1?\s?\/\s?[\d.,]+)$/.exec(s);
  const n = m && m[1] ? tiratura(m[2]) : null;
  return n == null ? { nome: s, tiratura: null } : { nome: m[1].trim(), tiratura: n };
}

/** Una carta dal suo testo (senza icone né note, passate a parte): { numero, nome, squadra, tiratura, testo }. */
export function leggiCarta(testo, modo, squadraDelBlocco = "") {
  let s = pulito(testo);
  let numero = "";
  const prima = s.split(" ")[0];
  const resto = s.slice(prima.length + 1).trim();
  const doppio = modo === "doppio" ? DOPPIO.exec(s) : null;
  if (doppio) { numero = doppio[1]; s = doppio[2]; }
  else if (resto && (((modo === "codice" || modo === "doppio") && (codice(prima) || CODICE_MISTO.test(prima))) || codiceDaSolo(prima, resto) ||
    ((modo === "sigla" || modo === "codice") && siglaMaiuscola(s)))) {
    numero = prima.replace(/^#/, "");
    s = resto;
  }
  const intero = s;
  const pezzi = parentesi(s);
  const gruppi = pezzi.filter((x) => x.p !== undefined && x.p.trim());
  let nome = s;
  let squadra = "";
  let coda = "";
  if (gruppi.length) {
    coda = pezzi[pezzi.length - 1].t;
    const testi = pezzi.filter((x) => x.t !== undefined).map((x) => x.t.trim());
    const mezzo = testi.slice(1, -1);
    if (gruppi.length > 1 && mezzo.every((t) => /^[/&+,]\s*\S/.test(t))) {
      // "Rossi (Squadra A) / Bianchi (Squadra B)": più persone, ognuna con la sua squadra.
      nome = [testi[0], ...mezzo.map((t) => t.replace(/^[/&+,]\s*/, ""))].join(" / ");
      // Squadre diverse: una per persona, nel loro ordine, senza togliere i doppioni ("A / B / A").
      const squadre = gruppi.map((g) => g.p.trim());
      squadra = new Set(squadre).size === 1 ? squadre[0] : squadre.join(" / ");
    } else {
      // La squadra è l'ultima parentesi; quelle prima fanno parte del nome.
      squadra = gruppi[gruppi.length - 1].p.trim();
      const ultimo = pezzi.lastIndexOf(gruppi[gruppi.length - 1]);
      nome = pezzi.slice(0, ultimo).map((x) => (x.p !== undefined ? `(${x.p})` : x.t)).join("");
    }
  } else {
    const m = /^(.*\S)\s+[–—-]\s*(1?\s?\/\s?[\d.,]+)$/.exec(s);
    if (m && tiratura(m[2]) != null) { nome = m[1]; coda = m[2]; }
  }
  let copie = null;
  const altro = [];
  for (const parte of coda.split(/(?:^|\s)[–—-](?=\s|\d*\/|$)/)) {
    const p = parte.trim();
    if (!p) continue;
    const n = tiratura(p);
    if (n != null && copie == null) copie = n; else altro.push(p);
  }
  nome = pulito(nome);
  if (!nome) { nome = pulito(intero); squadra = ""; }
  return { numero, nome, squadra: pulito(squadra) || squadraDelBlocco, tiratura: copie, testo: altro.map(pulito).join(" · ") };
}

// --- Lettura di una pagina ------------------------------------------------------------------------------------------------------

const TITOLI = new Set(["h2", "h3", "h4", "h5"]);
/**
 * Le note sulla versione normale di un sottoinsieme: "Standard version numbered to /5" -> { tiratura: 5 }, "No standard version,
 * only Parallels" -> { assente: true }, "Standard version differently numbered" -> niente da dire (le tirature sono sulle carte);
 * null = nota non riconosciuta.
 */
export function leggiNota(testo) {
  const s = pulito(testo);
  if (/\bno standard version\b/i.test(s)) return { assente: true };
  if (/\bstandard version (is )?differently numbered\b/i.test(s)) return {};
  const m = /\bstandard version (?:is )?numbered (?:to )?(1?\s?\/\s?\d[\d.,]*)/i.exec(s);
  const n = m ? tiratura(m[1].replace(/[.,]+$/, "")) : null;
  return n == null ? null : { tiratura: n };
}
const numeroDi = (t) => {
  const m = /\d{1,3}(?:[.,]\d{3})+|\d+/.exec(String(t ?? ""));
  return m ? Number(m[0].replace(/[.,]/g, "")) : null;
};
const chiave = (s) => pulito(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Impronta FNV-1a a 31 bit, negativa: id di riserva di una carta senza id. */
function idDiRiserva(testo) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(testo)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return -((h & 0x7fffffff) || 1);
}

/** Titolo pulito: "TOPPS" -> "Topps", senza " – collectosk". */
export function nomePulito(s) {
  return pulito(s).replace(/\s*[–—-]\s*collectosk$/i, "").replace(/\bTOPPS\b/g, "Topps");
}

/** Lunghezza massima del nome breve: quella del testo «set» delle carte Topps scritte a mano (MAX_TEXT.set, ToppsFree.MAX_SET). */
export const MAX_NOME_BREVE = 80;
/** Le code che non dicono il prodotto. "Sticker", "Team Set", "Fan Set" e "Premium" restano: nei titoli di eBay lo distinguono. */
const CODE_GENERICHE = /\s+(?:soccer trading cards|soccer cards set|soccer cards|racing cards|trading card game|trading cards|cards)$/i;

/**
 * Il nome breve di un prodotto (campo "n" dei file pubblici): "2023-24 Topps Chrome Bundesliga Soccer Cards" -> "2023-24 Topps
 * Chrome Bundesliga". Le sue parole devono stare nei titoli di eBay (reject in topps-libere-regole.js pretende tutte quelle del
 * set tranne poche: "racing" e "game" farebbero scartare quasi tutto). "Major League Soccer" diventa "MLS", come lo scrivono i
 * venditori: togliere solo "Soccer Cards" lascerebbe "Major League".
 */
export function nomeBreve(nome) {
  const intero = pulito(nome).replace(/\bmajor league soccer\b/gi, "MLS");
  const corto = intero.replace(CODE_GENERICHE, "");
  // Senza altre parole che Topps e l'anno il nome non direbbe più che prodotto è: resta intero.
  const dice = corto.replace(/\btopps\b|[\d\s/–-]+/gi, "") !== "";
  const s = dice ? corto : intero;
  return s.length <= MAX_NOME_BREVE ? s : s.slice(0, MAX_NOME_BREVE + 1).replace(/\s+\S*$/, "").slice(0, MAX_NOME_BREVE).trim();
}

/** La pagina è un articolo del sito (ha il suo titolo), anche se non ha ancora un elenco di carte. */
export function haTitolo(html) {
  return Boolean(nomePulito(testoDi(conClasse(albero(html), "entry-title")[0] ?? "")));
}

/**
 * Una pagina -> prodotto { id, nome, sport, conferma, stagione, indirizzo, uscita, confezioni, copertina, sottoinsiemi,
 * paralleleLette, avvisi } oppure null se non ha un titolo o un elenco di carte. sport null = la pagina non conferma che è
 * calcio o Formula 1: il prodotto non va nel catalogo.
 * sottoinsiemi: [{ scheda, titolo, gruppo, dichiarate, tiratura, soloParallele, parallele: [{ nome, tiratura }], carte: [{ id, numero, nome, squadra,
 * rookie, tiratura, testo }] }]. avvisi: solo conteggi.
 */
export function leggiPagina(html, slug) {
  const doc = albero(html);
  const titolo = nomePulito(testoDi(conClasse(doc, "entry-title")[0] ?? ""));
  const elenchi = trova(doc, (n) => haClasse(n, "sac-checklist") && n.attr.has("data-collection-id"));
  const id = Number(elenchi[0]?.attr.get("data-collection-id"));
  if (!titolo || !Number.isSafeInteger(id) || id <= 0) return null;
  const avvisi = { totaliDiversi: 0, idRipetuti: 0, senzaId: 0, paralleleSenzaSottoinsieme: 0, titoliVuoti: 0, noteNonRiconosciute: 0 };
  const stato = { sottoinsiemi: [], viste: new Set(), avvisi, dichiarate: new Map(), paralleleLette: 0, id };
  for (const e of elenchi) leggiElenco(e, stato);
  const sottoinsiemi = stato.sottoinsiemi.filter((s) => s.carte.length);
  const meta = trova(doc, (n) => n.tag === "meta" && /^article:(section|tag)$/.test(n.attr.get("property") ?? ""))
    .map((n) => pulito(n.attr.get("content")));
  const categoria = [...meta, ...conClasse(doc, "ast-terms-link").map((n) => pulito(testoDi(n)))];
  const fatto = (nome) => pulito(conClasse(doc, `sac-collection-fact--${nome}`)
    .flatMap((n) => [...conClasse(n, "sac-collection-fact__value"), ...conClasse(n, "sac-collection-fact__secondary")]).map(testoDi).join(" "));
  const uscita = conClasse(doc, "sac-release-meta").flatMap((n) => trova(n, (x) => x.tag === "time"))[0]?.attr.get("datetime") ?? "";
  const { sport, conferma } = confermaSport({ slug, titolo, categoria, fatti: [fatto("category"), fatto("competition")] });
  return {
    id, nome: titolo, sport, conferma,
    stagione: stagione(slug, [...categoria, fatto("competition")].join(" ")),
    indirizzo: paginaDi(slug),
    uscita: /^\d{4}(-\d\d(-\d\d)?)?$/.test(uscita) ? uscita : null,
    confezioni: confezioni(conClasse(doc, "sac-product-title").map((n) => nomePulito(testoDi(n))), titolo),
    copertina: copertina(elenchi),
    sottoinsiemi, paralleleLette: stato.paralleleLette, avvisi,
  };
}

/**
 * La pagina conferma lo sport? Le categorie ("Soccer Season 2023/24", "Racing Season 2026"), le etichette e i fatti della
 * pagina. "Racing" da solo non basta: serve Formula 1 (o una sua scuderia nel titolo).
 */
export function confermaSport({ slug, titolo, categoria = [], fatti = [] }) {
  const tutto = [...categoria, ...fatti].join(" | ");
  const calcio = /\b(soccer|fu(ß|ss)ball)\b/i.test(tutto);
  const corse = /\b(racing|formula (1|one)|f1|motorsport)\b/i.test(tutto);
  if (calcio && !corse) return { sport: "calcio", conferma: "categoria" };
  if (corse && !calcio) {
    const chi = `${titolo} | ${tutto}`;
    if (/\b(formula (1|one)|f1|turbo attax)\b/i.test(chi)) return { sport: "f1", conferma: "categoria" };
    if (SCUDERIA.test(chiave(chi).replace(/[^a-z0-9]+/g, "-")) || SCUDERIA.test(slug ?? "")) return { sport: "f1", conferma: "scuderia" };
  }
  return { sport: null, conferma: calcio || corse ? "sport dubbio" : "categoria assente" };
}

/** Nomi delle confezioni in vendita senza il nome del prodotto davanti, senza doppioni. */
function confezioni(nomi, titolo) {
  const t = titolo.toLowerCase();
  const out = nomi.map((n) => (n.toLowerCase().startsWith(`${t} `) ? n.slice(titolo.length).replace(/^[\s–—-]+/, "") : n)).filter(Boolean);
  return [...new Set(out)];
}

/** L'immagine d'esempio della scheda base (la prima della pagina se la base non ne ha), solo dal sito e in un formato noto. */
function copertina(elenchi) {
  const buona = (n) => {
    const src = trova(n, (x) => x.tag === "img")[0]?.attr.get("src") ?? "";
    return /^https:\/\/www\.collectosk\.com\/wp-content\/uploads\/[\w./%-]+\.(avif|webp|jpe?g|png)$/i.test(src) && !src.includes("..") ? src : null;
  };
  const base = elenchi.flatMap((e) => trova(e, (n) => haClasse(n, "sac-checklist-tab-content") && n.attr.get("data-tab") === "base"));
  for (const n of [...base, ...elenchi]) {
    for (const x of conClasse(n, "sac-sample-image")) { const src = buona(x); if (src) return src; }
  }
  return null;
}

function leggiElenco(elenco, st) {
  const primo = st.sottoinsiemi.length;
  const gruppiDiParallele = [];
  const riepilogo = new Map(); // nome -> carte, dal riepilogo della pagina ("Player Cards (162 Cards)")
  const nomiRiepilogo = new Map(); // gli stessi, col nome com'è scritto e senza le voci che ne raccolgono altre
  let precedente = "";
  for (const li of trova(elenco, (n) => n.tag === "li" && (haClasse(n, "sac-summary-parent") || haClasse(n, "sac-summary-child")))) {
    const nome = pulito(trova(li, (n) => n.tag === "strong").map(testoDi)[0]);
    const q = numeroDi(/\(([^)]*)/.exec(pulito(testoDi(li)).slice(nome.length))?.[1]);
    if (haClasse(li, "sac-summary-child")) nomiRiepilogo.delete(precedente);
    precedente = haClasse(li, "sac-summary-parent") ? chiave(nome) : "";
    if (nome && q != null) { riepilogo.set(chiave(nome), q); nomiRiepilogo.set(chiave(nome), nome); }
  }
  const nuovo = (scheda, titolo, gruppo, padre) => {
    const s = { scheda, titolo, gruppo, dichiarate: null, tiratura: null, soloParallele: false, parallele: [], carte: [], righe: [], padre };
    st.sottoinsiemi.push(s);
    return s;
  };
  const visita = (nodo, ctx) => {
    let gruppo = ctx.gruppo;
    let implicito = null;
    let squadra = ctx.squadra;
    for (const f of nodo.figli) {
      if (!eNodo(f)) continue;
      const c = classi(f);
      if (c.includes("sac-checklist-tab-content")) {
        visita(f, { scheda: pulito(f.attr.get("data-tab")).toLowerCase() || "base", gruppo: "", insieme: null, squadra: "" });
      } else if (c.includes("sac-checklist-set")) {
        const h = f.figli.find((x) => eNodo(x) && TITOLI.has(x.tag));
        const proprio = pulito(h ? testoDi(h) : "");
        const sopra = ctx.insieme?.titolo ?? "";
        const s = nuovo(ctx.scheda, [sopra, proprio].filter(Boolean).join(" · "), ctx.insieme ? ctx.insieme.gruppo : gruppo, ctx.insieme);
        s.proprio = proprio;
        visita(f, { ...ctx, gruppo: "", insieme: s, squadra: "" });
        implicito = null;
      } else if (c.includes("sac-parallel-group")) {
        const voci = parallele(f);
        const fonti = conClasse(f, "sac-parallel-sources").flatMap((x) => testoDi(x).split("·")).map(pulito).filter(Boolean);
        if (voci.length) gruppiDiParallele.push({ voci, fonti });
      } else if (c.includes("sac-parallel-block")) {
        if (ctx.insieme) ctx.insieme.parallele.push(...parallele(f));
        else gruppiDiParallele.push({ voci: parallele(f), fonti: [] });
      } else if (c.includes("sac-sticker-team")) {
        const h = f.figli.find((x) => eNodo(x) && TITOLI.has(x.tag));
        if (ctx.insieme) ctx.insieme.aSquadre = true;
        visita(f, { ...ctx, squadra: pulito(h ? testoDi(h) : "") });
      } else if (c.includes("sac-card-entry")) {
        // Carte fuori da ogni sottoinsieme: uno solo per loro, col titolo del gruppo.
        const s = ctx.insieme ?? (implicito ??= nuovo(ctx.scheda, gruppo, "", null));
        s.righe.push(rigaCarta(f, squadra));
      } else if (TITOLI.has(f.tag) && !ctx.insieme) {
        gruppo = pulito(testoDi(f));
      } else {
        if (c.includes("sac-card-count") && ctx.insieme) {
          for (const x of trova(f, (y) => y.tag === "span" && y.attr.get("translate") === "yes")) {
            const nota = leggiNota(testoDi(x));
            if (!nota) { st.avvisi.noteNonRiconosciute++; continue; }
            if (nota.tiratura) ctx.insieme.tiratura ??= nota.tiratura;
            if (nota.assente) ctx.insieme.soloParallele = true;
          }
        }
        const conto = trova({ figli: [f] }, (x) => x.attr.has("data-sac-card-count"))[0];
        if (conto && ctx.insieme && ctx.insieme.dichiarate == null && !conClasse({ figli: [f] }, "sac-checklist-set").length) {
          ctx.insieme.dichiarate = numeroDi(conto.attr.get("data-sac-card-count-original-text") || testoDi(conto));
        }
        visita(f, { ...ctx, gruppo, squadra });
      }
    }
  };
  const parallele = (n) => {
    const out = trova(n, (x) => haClasse(x, "sac-parallel-item")).map((x) => {
      const forte = trova(x, (y) => y.tag === "strong")[0];
      return leggiParallela(testoDi(forte ?? x));
    }).filter((p) => p.nome);
    st.paralleleLette += out.length;
    return out;
  };
  visita(elenco, { scheda: "base", gruppo: "", insieme: null, squadra: "" });
  const suoi = st.sottoinsiemi.slice(primo);

  // Un sottoinsieme diviso in riquadri per squadra ha per titolo il contenitore ("Teams"), non il suo nome: il nome vero è nel
  // riepilogo, se uno solo dei nomi senza sottoinsieme ha le sue stesse carte (e un solo sottoinsieme lo può prendere).
  const titoliPagina = new Set(suoi.map((s) => chiave(s.proprio ?? s.titolo)));
  const senzaNome = suoi.filter((s) => s.aSquadre && !riepilogo.has(chiave(s.proprio ?? s.titolo)) && !suoi.some((x) => x.padre === s));
  const quante = (s) => s.dichiarate ?? s.righe.length;
  for (const s of senzaNome) {
    const nomi = [...nomiRiepilogo].filter(([k]) => !titoliPagina.has(k) && riepilogo.get(k) === quante(s));
    if (nomi.length !== 1 || senzaNome.filter((x) => quante(x) === quante(s)).length !== 1) continue;
    s.proprio = nomi[0][1];
    s.titolo = [s.padre?.titolo ?? "", s.proprio].filter(Boolean).join(" · ");
  }

  // Parallele scritte una volta per più sottoinsiemi, col loro elenco di nomi. Un nome che nessun titolo ha uguale si
  // riconosce dal riepilogo della pagina: il solo sottoinsieme non nominato con lo stesso numero di carte dichiarate.
  for (const { voci, fonti } of gruppiDiParallele) {
    let messe = false;
    for (const nome of fonti) {
      let s = suoi.find((x) => chiave(x.proprio ?? x.titolo) === chiave(nome));
      if (!s && riepilogo.has(chiave(nome))) {
        const uguali = suoi.filter((x) => x.dichiarate === riepilogo.get(chiave(nome)) && !riepilogo.has(chiave(x.proprio ?? x.titolo)));
        if (uguali.length === 1) s = uguali[0];
      }
      if (s) { s.parallele.push(...voci); messe = true; } else st.avvisi.paralleleSenzaSottoinsieme++;
    }
    if (!fonti.length && !messe) st.avvisi.paralleleSenzaSottoinsieme++;
  }

  for (const s of suoi) {
    const modo = numerazione(s.righe.map((r) => pulito(r.testo)));
    for (const r of s.righe) {
      const c = leggiCarta(r.testo, modo, r.squadra);
      if (!c.nome) { st.avvisi.titoliVuoti++; continue; }
      let id = r.id;
      if (!id) { st.avvisi.senzaId++; id = idDiRiserva([st.id, s.scheda, s.titolo, c.numero, c.nome, c.squadra, c.testo].join("|")); }
      if (st.viste.has(id)) { st.avvisi.idRipetuti++; continue; }
      st.viste.add(id);
      s.carte.push({
        id, numero: c.numero, nome: c.nome, squadra: c.squadra, rookie: r.rookie, tiratura: c.tiratura,
        testo: [c.testo, ...r.note].filter(Boolean).join(" · "),
      });
    }
    delete s.righe;
    if (!s.titolo) s.titolo = s.gruppo || s.scheda;
    // Le parallele del sottoinsieme che ne contiene altri valgono per quelli dentro.
    for (let p = s.padre; p; p = p.padre) {
      s.parallele.push(...p.parallele.filter((x) => !s.parallele.includes(x)));
      s.tiratura ??= p.tiratura;
      s.soloParallele ||= p.soloParallele;
    }
    const viste = new Set();
    s.parallele = s.parallele.filter((p) => {
      const k = `${p.nome}|${p.tiratura}`;
      return !viste.has(k) && viste.add(k);
    });
  }
  for (const s of suoi) {
    const dentro = suoi.filter((x) => { for (let p = x; p; p = p.padre) if (p === s) return true; return false; });
    if (s.dichiarate != null && s.dichiarate !== dentro.reduce((n, x) => n + x.carte.length, 0)) st.avvisi.totaliDiversi++;
  }
  for (const s of suoi) { delete s.padre; delete s.proprio; delete s.aSquadre; }
}

/** Il testo di una carta senza icone e note; le icone ("RC" = rookie, "MA Debut") e le note ("Starterpack only") a parte. */
function rigaCarta(n, squadra) {
  const id = Number(n.attr.get("data-sac-card-id"));
  const icone = trova(n, (x) => x.tag === "img").map((x) => pulito(x.attr.get("alt"))).filter(Boolean);
  const nota = (x) => eNodo(x) && classi(x).some((c) => c === "sac-card-note" || c === "sac-card-product-excl");
  const rookie = icone.some((x) => /^(rc|rookie( card)?)$/i.test(x));
  const senza = (x) => (nota(x) ? "" : eNodo(x) ? (x.tag === "br" ? " " : x.figli.map(senza).join("")) : x);
  return {
    id: Number.isSafeInteger(id) && id > 0 ? id : 0, squadra, rookie, testo: n.figli.map(senza).join(""),
    note: [...icone.filter((x) => !/^(rc|rookie( card)?)$/i.test(x)), ...trova(n, nota).map((x) => pulito(testoDi(x)))].filter(Boolean),
  };
}

// --- File pubblici (formato in testa) ----------------------------------------------------------------------------------------------

export function contaCarte(p) {
  return p.sottoinsiemi.reduce((n, s) => n + s.carte.length, 0);
}

/** p/<id>.json. [nome] = il nome breve da pubblicare, se è già deciso (voce.nb nello stato). */
export function fileProdotto(p, nome = nomeBreve(p.nome)) {
  const squadre = new Map();
  const posto = (s) => { if (!s) return -1; if (!squadre.has(s)) squadre.set(s, squadre.size); return squadre.get(s); };
  const b = p.sottoinsiemi.map((s) => ({
    t: s.scheda, n: s.titolo, ...(s.gruppo ? { g: s.gruppo } : {}), ...(s.dichiarate != null ? { q: s.dichiarate } : {}),
    ...(s.tiratura != null ? { r: s.tiratura } : {}), ...(s.soloParallele ? { x: 1 } : {}),
    ...(s.parallele.length ? { p: s.parallele.map((x) => (x.tiratura == null ? [x.nome] : [x.nome, x.tiratura])) } : {}),
    c: s.carte.map((c) => {
      const r = [c.id, c.numero, c.nome, posto(c.squadra), c.rookie ? 1 : 0, c.tiratura ?? 0, c.testo];
      const partenza = [null, null, null, -1, 0, 0, ""];
      while (r.length > 3 && r[r.length - 1] === partenza[r.length - 1]) r.pop();
      return r;
    }),
  }));
  return {
    v: 1, id: p.id, n: nome, s: p.sport, ...(p.stagione ? { a: p.stagione } : {}), u: p.indirizzo, ...(p.uscita ? { d: p.uscita } : {}),
    ...(p.confezioni.length ? { f: p.confezioni } : {}), t: [...squadre.keys()], b,
  };
}

/** La voce di un prodotto nell'indice (senza la copertina, che si aggiunge quando c'è davvero). [h] = impronta del suo file. */
export function voceIndice(p, h, nome = nomeBreve(p.nome)) {
  return {
    id: p.id, n: nome, s: p.sport, ...(p.stagione ? { a: p.stagione } : {}), c: contaCarte(p), k: p.sottoinsiemi.length,
    u: p.indirizzo, ...(p.uscita ? { d: p.uscita } : {}), h,
  };
}

/** Le persone (o i soggetti) sulle carte di un prodotto, senza doppioni: "A / B" sono due. */
export function nomiProdotto(p) {
  const out = new Set();
  for (const s of p.sottoinsiemi) for (const c of s.carte) for (const n of c.nome.split(/\s+\/\s+/)) if (n.trim()) out.add(n.trim());
  return [...out].sort();
}

/** indice.json dalle voci (con "i" quando la copertina c'è). [nomi] = { calcio, f1 }: le impronte dei file dei nomi. */
export function fileIndice(voci, aggiornato, nomi) {
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return { v: 1, aggiornato, fonte: FONTE, nomi, p: [...voci].sort((a, b) => cmp(b.a ?? "", a.a ?? "") || cmp(a.n, b.n) || a.id - b.id) };
}

/** nomi-<sport>.json da [{ id, nomi }]. */
export function fileNomi(prodotti) {
  const ids = prodotti.map((p) => p.id).sort((a, b) => a - b);
  const posto = new Map(ids.map((id, i) => [id, i]));
  const voci = new Map(); // chiave -> { grafie: Map, dove: Set }
  for (const p of prodotti) {
    for (const n of p.nomi) {
      const k = chiave(n);
      if (!k) continue;
      if (!voci.has(k)) voci.set(k, { grafie: new Map(), dove: new Set() });
      const v = voci.get(k);
      v.grafie.set(n, (v.grafie.get(n) ?? 0) + 1);
      v.dove.add(posto.get(p.id));
    }
  }
  const righe = [...voci].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    v: 1, p: ids,
    // A parità di uso la grafia con più accenti (di solito quella giusta), poi in ordine alfabetico: sempre la stessa.
    n: righe.map(([, v]) => [...v.grafie].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0][0]),
    r: righe.map(([, v]) => [...v.dove].sort((a, b) => a - b)),
  };
}
