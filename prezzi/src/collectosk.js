// Lettura notturna di Collectosk (Topps di calcio e Formula 1). Regole, condizioni del sito e formato dei file pubblici in testa a
// collectosk-regole.js; lo lancia scripts/collectosk-notte.sh (workflow collectosk.yml, avviato dal Worker alle 04:00 tedesche).
//
//   node prezzi/src/collectosk.js notte [--avvio=notte|prova]   legge il sito (robots.txt, mappa, pagine nuove o cambiate, poi
//                                                        le copertine), sempre dentro le condizioni; prova = al massimo 5 richieste
//   node prezzi/src/collectosk.js rifai                  ricostruisce il catalogo dalle pagine già salvate, senza rete
//   node prezzi/src/collectosk.js locale <cartella>      prova sulle pagine .html di una cartella, senza rete e senza stato
//   node prezzi/src/collectosk.js elenco pagine|arretrati|copertine   nomi dei file privati che servono (uno per riga)
//   node prezzi/src/collectosk.js senza <stato.json> <file> <uscita>   lo stato senza i file privati non salvati (uno per riga)
//   node prezzi/src/collectosk.js chiudi [--pubblicati=<file>] [--copertine=<file>] [--rotte=<file>]   segna gli id caricati
//                                                        davvero (uno per riga; rotte = immagini che non si aprono) e scrive indice e nomi, che parlano solo di file che ci sono
//
// Cartelle: COLLECTOSK_DIR = privata (stato.json, pagine/<slug>.html.gz, copertine/<id>.<ext>, esito.json); COLLECTOSK_OUT =
// pubblica (indice.json, nomi-*.json, p/<id>.json). I registri di GitHub sono pubblici: qui si stampano solo numeri.
//
// stato.json: { v, ambito, mappe: { indirizzo: lastmod }, notte: { g, n, u, err }, fallite: [giorni], agg: { d, h },
//   pagine: { slug: { lm, letto?, q?, via?, vieta?, e?, voce?, nomi?, cop?, av?, pub?, arr? } }, copertine: { id: "grezza.avif" | "pronta" | "manca" },
//   mancate: { slug o id: notti }, copVietate, nomiBrevi: { id: nome }, file: { id: slug } }
//   nomiBrevi = il nome breve pubblicato di ogni prodotto, deciso una volta sola (vedi "n" nel formato) e legato all'id, non
//   all'indirizzo, che il sito può cambiare: per cambiarlo apposta si toglie da qui e si lancia «rifai», sapendo che le carte già
//   in collezione restano col nome di prima.
//   file = la pagina che ha scritto per ultima p/<id>.json: l'indice prende da lei, così nome e impronta sono quelli del file.
//   letto = lastmod della mappa quando si è letta; e = esito (ok, senza-carte, non-confermata, illeggibile, manca);
//   pub = p/<id>.json è già pubblico; arr = va (ri)caricato; vieta = robots.txt non la permette (si riguarda ogni notte);
//   mancate = risposte senza pagina (404, rimandi) non ancora confermate: vedi Serie.
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  AGENTE, COPERTINE_URL, MAPPA, PAUSA_MS, ROBOTS, TETTO_NOTTE, VERSIONE_AMBITO, ambito, berlino, contaCarte, fileIndice, fileNomi,
  fileProdotto, haTitolo, inFinestra, leggiMappa, leggiPagina, leggiRobots, mappeArticoli, nomeBreve, nomiProdotto, paginaDi, paginaDiVerifica, percorsoDi,
  piano, slugDi, voceIndice,
} from "./collectosk-regole.js";

const TEMPO_MASSIMO_MS = 60_000;
const BYTE_MASSIMI = 12_000_000;
const RICHIESTE_PROVA = 5;
/** Pagine di fila che non sono articoli del sito (niente titolo): ci risponde altro, meglio fermarsi. */
const ILLEGGIBILI_DI_FILA = 3;
/** Articoli di fila senza elenco di carte: poche sono uscite annunciate, tante vogliono dire che il sito ha cambiato struttura. */
const SENZA_CARTE_DI_FILA = 20;
/** Risposte di fila senza pagina o immagine (404, rimandi): non sono pagine tolte, è il sito che non va (manutenzione, accesso). */
const MANCATE_DI_FILA = 3;

/** La lettura della notte finisce qui. guasto = true quando è un errore del sito (conta tra le notti fallite). */
export class Fine extends Error {
  constructor(motivo, guasto = false) { super(motivo); this.motivo = motivo; this.guasto = guasto; }
}

// --- Stato e file --------------------------------------------------------------------------------------------------------

export const statoNuovo = () => ({ v: 1, ambito: 0, mappe: {}, notte: { g: "", n: 0, u: 0, err: "" }, fallite: [], agg: { d: "", h: "" }, pagine: {}, copertine: {}, mancate: {}, copVietate: 0, nomiBrevi: {}, file: {} });

/** Scrittura intera o niente: un giro ucciso a metà non lascia un file troncato. */
async function scrivi(file, dati) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, dati);
  await fs.rename(`${file}.tmp`, file);
}
const scriviJson = (file, x) => scrivi(file, JSON.stringify(x));
/** Impronta di un file pubblico (campo "h" del formato). */
export const impronta = (testo) => createHash("md5").update(testo).digest("hex").slice(0, 8);

export async function leggiStato(dir) {
  let testo;
  try { testo = await fs.readFile(path.join(dir, "stato.json"), "utf8"); } catch (e) {
    if (e.code === "ENOENT") return statoNuovo();
    throw e;
  }
  const s = JSON.parse(testo);
  // Uno stato rovinato non diventa «mai letto niente»: rileggerebbe tutto il sito.
  if (s?.v !== 1 || typeof s.pagine !== "object" || !s.pagine) throw new Error("stato.json non riconosciuto");
  return { ...statoNuovo(), ...s };
}
const salvaStato = (dir, stato) => scriviJson(path.join(dir, "stato.json"), stato);
const fileGrezzo = (dir, slug) => path.join(dir, "pagine", `${slug}.html.gz`);

// --- Prodotti -------------------------------------------------------------------------------------------------------------

/**
 * Legge l'HTML di una pagina, scrive il suo file pubblico e aggiorna la sua voce [voce] (di regola quella nello stato, o una copia
 * che il chiamante ci mette dopo). Restituisce l'esito. Un prodotto già pubblico lo resta mentre si ricarica, anche se ora arriva
 * da un altro indirizzo.
 */
export async function elabora(html, slug, voce, out, stato) {
  let p = null;
  const pubblico = (v, id) => v.pub && v.voce?.id === id;
  const era = { pub: voce.pub, voce: voce.voce };
  try { p = leggiPagina(html, slug); } catch { p = null; }
  for (const k of ["voce", "nomi", "cop", "av"]) delete voce[k];
  const carte = p ? contaCarte(p) : 0;
  voce.e = !p ? (haTitolo(html) ? "senza-carte" : "illeggibile") : !p.sport ? "non-confermata" : !carte ? "senza-carte" : "ok";
  if (p) voce.av = p.avvisi;
  if (voce.e !== "ok") { delete voce.arr; delete voce.pub; return voce.e; }
  const nome = (stato.nomiBrevi[p.id] ??= nomeBreve(p.nome));
  const file = JSON.stringify(fileProdotto(p, nome));
  await scrivi(path.join(out, "p", `${p.id}.json`), file);
  voce.voce = voceIndice(p, impronta(file), nome);
  stato.file[p.id] = slug;
  if (pubblico(era, p.id) || Object.values(stato.pagine).some((v) => v !== voce && pubblico(v, p.id))) voce.pub = true; else delete voce.pub;
  voce.nomi = nomiProdotto(p);
  if (p.copertina) voce.cop = p.copertina;
  voce.arr = true;
  return voce.e;
}

/** Lo stato da salvare quando alcuni file privati non si sono caricati: quelle pagine e immagini tornano da leggere, il resto (conto
 * delle richieste, errore della notte, notti fallite) resta. [nomi] = "slug.html.gz" o "id.avif". */
export function statoSenza(stato, nomi) {
  const s = structuredClone(stato);
  for (const n of nomi) {
    const slug = n.endsWith(".html.gz") ? n.slice(0, -8) : null;
    if (slug != null) { if (Object.hasOwn(s.pagine, slug)) { delete s.pagine[slug].letto; delete s.pagine[slug].q; } }
    else if (s.copertine[n.replace(/\.\w+$/, "")]?.startsWith("grezza.")) delete s.copertine[n.replace(/\.\w+$/, "")];
  }
  return s;
}

/** Gli indirizzi con quelli tolti dalla mappa per ultimi: a parità di id vale la pagina che c'è ancora, poi l'ordine alfabetico. */
const inOrdine = (stato) => Object.keys(stato.pagine).sort((a, b) => !!stato.pagine[a].via - !!stato.pagine[b].via || (a < b ? -1 : 1));

/** Le pagine del catalogo, una per id: quella che ha scritto il file, altrimenti la prima di inOrdine. Doppi = pagine vive in più. */
function prodotti(stato) {
  const perId = new Map();
  let doppi = 0;
  for (const slug of inOrdine(stato)) {
    const v = stato.pagine[slug];
    if (v.e !== "ok") continue;
    if (perId.has(v.voce.id)) { if (!v.via) doppi++; } else perId.set(v.voce.id, v);
  }
  for (const id of perId.keys()) {
    const v = stato.pagine[stato.file[id]];
    if (v?.e === "ok" && v.voce.id === id) perId.set(id, v);
  }
  return { lista: [...perId.values()], doppi };
}

/** indice.json e nomi-*.json: solo i prodotti il cui file è pubblico. «aggiornato» cambia solo quando cambia il contenuto. */
export async function scriviIndici(stato, out, now) {
  const lista = prodotti(stato).lista.filter((v) => v.pub);
  // Nessun prodotto (primo giro fuori orario, o stato perso): niente indice vuoto sopra quello pubblicato.
  if (!lista.length) return 0;
  const voci = lista.map((v) => (stato.copertine[v.voce.id] === "pronta" ? { ...v.voce, i: `${COPERTINE_URL}/${v.voce.id}.webp` } : v.voce));
  const nomi = {};
  for (const s of ["calcio", "f1"]) {
    const file = JSON.stringify(fileNomi(lista.filter((v) => v.voce.s === s).map((v) => ({ id: v.voce.id, nomi: v.nomi }))));
    nomi[s] = impronta(file);
    await scrivi(path.join(out, `nomi-${s}.json`), file);
  }
  const h = createHash("md5").update(JSON.stringify(fileIndice(voci, "", nomi))).digest("hex");
  if (stato.agg.h !== h) stato.agg = { d: berlino(now).giorno, h };
  await scriviJson(path.join(out, "indice.json"), fileIndice(voci, stato.agg.d, nomi));
  return voci.length;
}

/** I numeri per lo stato pubblico: mai nomi, titoli o indirizzi. */
export function numeri(stato) {
  const vive = Object.values(stato.pagine).filter((v) => !v.via);
  const conta = (e) => vive.filter((v) => v.e === e).length;
  const { lista, doppi } = prodotti(stato);
  const somma = (k) => lista.reduce((n, v) => n + (v.av?.[k] ?? 0), 0);
  const cop = Object.values(stato.copertine);
  return {
    pagineInAmbito: vive.length, daLeggere: piano(stato.pagine).filter((s) => !stato.pagine[s].vieta).length,
    prodotti: lista.length, prodottiPubblici: lista.filter((v) => v.pub).length, carte: lista.reduce((n, v) => n + v.voce.c, 0),
    copertine: { pronte: cop.filter((x) => x === "pronta").length, daConvertire: cop.filter((x) => x !== "pronta" && x !== "manca").length,
      daCopiare: Math.max(0, daCopiare(stato).length - stato.copVietate) },
    avvisi: {
      illeggibili: conta("illeggibile"), senzaCarte: conta("senza-carte"), nonConfermate: conta("non-confermata"), sparite: conta("manca"),
      tolteDallaMappa: Object.values(stato.pagine).filter((v) => v.via).length, idDoppi: doppi,
      prodottiConTotaliDiversi: lista.filter((v) => v.av?.totaliDiversi).length, sottoinsiemiConTotaliDiversi: somma("totaliDiversi"),
      idCarteRipetuti: somma("idRipetuti"), carteSenzaId: somma("senzaId"), paralleleSenzaSottoinsieme: somma("paralleleSenzaSottoinsieme"),
      carteSenzaNome: somma("titoliVuoti"), noteNonRiconosciute: somma("noteNonRiconosciute"), nonRilette: somma("nonRiletta"),
      vietate: vive.filter((v) => v.vieta).length + stato.copVietate, daConfermare: Object.keys(stato.mancate).length,
    },
  };
}

/** Copertine mai chieste: [id, indirizzo]. */
function daCopiare(stato) {
  return prodotti(stato).lista.filter((v) => v.cop && !stato.copertine[v.voce.id]).map((v) => [v.voce.id, v.cop]);
}

// --- Rete ------------------------------------------------------------------------------------------------------------------

/**
 * L'unico punto da cui parte una richiesta a Collectosk. Prima di ognuna: tetto della notte, 10 secondi dalla fine di quella
 * prima, orario, robots.txt. Il conto si salva prima di partire: un giro ucciso non si dimentica le richieste fatte.
 */
export class Lettore {
  constructor({ dir, stato, fetchFn = fetch, nowFn = Date.now, sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)), massimo = TETTO_NOTTE }) {
    Object.assign(this, { dir, stato, fetchFn, nowFn, sleepFn, massimo, permesso: null, fatte: 0 });
  }

  /** @returns {Promise<{status: number, corpo: Buffer, headers: Headers}>} solo 200, 404, 410 e i rimandi: il resto ferma la notte. */
  async chiedi(indirizzo, { tipo = "" } = {}) {
    const n = this.stato.notte;
    if (n.n >= TETTO_NOTTE || this.fatte >= this.massimo) throw new Fine("tetto delle richieste della notte");
    const manca = n.u + PAUSA_MS - this.nowFn();
    if (n.u && manca > 0) await this.sleepFn(Math.min(manca, PAUSA_MS));
    const adesso = this.nowFn();
    if (!inFinestra(adesso) || berlino(adesso).giorno !== n.g) throw new Fine("fuori dall'orario concordato");
    if (indirizzo !== ROBOTS && !this.permesso?.(percorsoDi(indirizzo))) throw new Fine("robots.txt non lo permette", true);
    n.n++; n.u = adesso; this.fatte++;
    await salvaStato(this.dir, this.stato);
    let r;
    let corpo;
    try {
      r = await this.fetchFn(indirizzo, {
        redirect: "manual", signal: AbortSignal.timeout(TEMPO_MASSIMO_MS),
        headers: { "User-Agent": AGENTE, Accept: tipo === "immagine" ? "image/avif,image/webp,image/*" : "text/html,application/xml,text/plain;q=0.9" },
      });
      if (Number(r.headers.get("content-length") ?? 0) > BYTE_MASSIMI) throw new Fine("risposta troppo grande", true);
      corpo = Buffer.from(await r.arrayBuffer());
    } catch (e) {
      n.u = this.nowFn();
      if (e instanceof Fine) throw e;
      throw new Fine(e?.name === "TimeoutError" || e?.name === "AbortError" ? "tempo scaduto" : "rete assente", true);
    }
    n.u = this.nowFn();
    const s = r.status;
    if (r.headers.get("cf-mitigated")) throw new Fine("pagina di verifica", true);
    const accettata = s === 200 || (tipo !== "obbligatoria" && (s === 404 || s === 410 || (s >= 300 && s < 400 && s !== 304)));
    if (!accettata) throw new Fine(`HTTP ${s}`, true);
    if (corpo.length > BYTE_MASSIMI) throw new Fine("risposta troppo grande", true);
    return { status: s, corpo, headers: r.headers };
  }
}

/**
 * Le risposte senza pagina (404, 410, rimandi). Una sola è una pagina tolta; tre di fila sono il sito che non va: ci si ferma e
 * quelle pagine non si segnano, così si riprovano. Si segnano quando dopo arriva una risposta buona, o a lettura finita. Perché
 * tre pagine tolte davvero non fermino ogni notte: chi manca da una notte prima si chiede per ultimo e, se stanotte il sito ha
 * già risposto bene, o è la terza notte, si segna subito.
 */
class Serie {
  constructor(stato) { this.stato = stato; this.attesa = []; this.buone = 0; }

  buona(chiave) { delete this.stato.mancate[chiave]; this.buone++; this.conferma(); }

  conferma() { for (const f of this.attesa.splice(0)) f(); }

  mancata(chiave, segna) {
    const prima = this.stato.mancate[chiave] ?? 0;
    const fatto = () => { delete this.stato.mancate[chiave]; segna(); };
    if (prima >= 2 || (prima && this.buone)) { fatto(); return; }
    this.stato.mancate[chiave] = prima + 1;
    this.attesa.push(fatto);
  }

  controlla() { if (this.attesa.length >= MANCATE_DI_FILA) throw new Fine(`${this.attesa.length} risposte di fila senza la pagina chiesta`, true); }

  /** Chi è mancato una notte prima in fondo: se il sito va, lo si sa dalle altre. */
  ordina(lista, chiave = (x) => x) { return [...lista.filter((x) => !this.stato.mancate[chiave(x)]), ...lista.filter((x) => this.stato.mancate[chiave(x)])]; }
}

// --- Modi -------------------------------------------------------------------------------------------------------------------

/** La mappa del sito: aggiorna le pagine in ambito nello stato. Se l'indice dice che niente è cambiato non si rilegge. */
async function aggiornaMappa(lettore, stato) {
  const testo = async (u) => {
    const { corpo, headers } = await lettore.chiedi(u, { tipo: "obbligatoria" });
    const s = corpo.toString("utf8");
    if (paginaDiVerifica(s, headers)) throw new Fine("pagina di verifica", true);
    const m = leggiMappa(s);
    if (!m) throw new Fine("mappa del sito non riconosciuta", true);
    return m;
  };
  const indice = await testo(MAPPA);
  const mappe = indice.indice ? mappeArticoli(indice.voci) : [];
  if (!mappe.length) throw new Fine("mappa del sito non riconosciuta", true);
  const uguali = stato.ambito === VERSIONE_AMBITO && mappe.length === Object.keys(stato.mappe).length &&
    mappe.every((m) => m.lastmod && stato.mappe[m.loc] === m.lastmod);
  if (uguali) return;
  const trovate = new Map();
  for (const m of mappe) {
    for (const v of (await testo(m.loc)).voci) {
      const slug = slugDi(v.loc);
      if (slug && ambito(slug, v.cartella).dentro) trovate.set(slug, v.lastmod);
    }
  }
  const note = Object.values(stato.pagine).filter((v) => !v.via).length;
  if (stato.ambito === VERSIONE_AMBITO && trovate.size < note / 2) throw new Fine("mappa del sito troppo corta", true);
  for (const [slug, v] of Object.entries(stato.pagine)) if (!trovate.has(slug)) v.via = true;
  for (const [slug, lm] of trovate) {
    const v = (stato.pagine[slug] ??= {});
    v.lm = lm;
    delete v.via;
  }
  stato.mappe = Object.fromEntries(mappe.map((m) => [m.loc, m.lastmod]));
  stato.ambito = VERSIONE_AMBITO;
}

/** I prodotti letti le notti prima e mai arrivati nello spazio pubblico: il file si rifà dalla pagina salvata. */
async function rifaiArretrati(dir, out, stato) {
  for (const [slug, v] of Object.entries(stato.pagine)) {
    if (!v.arr) continue;
    // Il file lo ha riscritto un'altra pagina (indirizzo cambiato): rifarlo da questa rimetterebbe l'elenco vecchio.
    const scritto = v.voce && stato.file[v.voce.id];
    if (scritto && scritto !== slug) { delete v.arr; continue; }
    const html = await leggiGrezza(dir, slug);
    if (html == null) continue;
    await elabora(html, slug, v, out, stato);
  }
}

async function leggiGrezza(dir, slug) {
  try { return zlib.gunzipSync(await fs.readFile(fileGrezzo(dir, slug))).toString("utf8"); } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

/**
 * Il giro della notte. Restituisce { esito, motivo, codice, richieste, lette, copertineLette }: codice 1 dopo due notti fallite di fila.
 */
export async function notte({ dir, out, avvio = "notte", fetchFn, nowFn = Date.now, sleepFn, log = () => {} }) {
  const stato = await leggiStato(dir);
  const oggi = berlino(nowFn()).giorno;
  if (stato.notte.g !== oggi) stato.notte = { g: oggi, n: 0, u: stato.notte.u ?? 0, err: "" };
  const lettore = new Lettore({ dir, stato, fetchFn, nowFn, sleepFn, massimo: avvio === "prova" ? RICHIESTE_PROVA : TETTO_NOTTE });
  let lette = 0;
  let copertineLette = 0;
  let fine;
  await rifaiArretrati(dir, out, stato);
  try {
    // Dopo un errore del sito non si riprova fino alla notte dopo, nemmeno con un secondo giro lanciato a mano.
    if (stato.notte.err) throw new Fine("già fermato stanotte da un errore del sito");
    const robots = await lettore.chiedi(ROBOTS, { tipo: "obbligatoria" });
    const testoRobots = robots.corpo.toString("utf8");
    if (!/^\s*user-agent\s*:/im.test(testoRobots)) throw new Fine("robots.txt non riconosciuto", true);
    lettore.permesso = leggiRobots(testoRobots);
    await aggiornaMappa(lettore, stato);
    await salvaStato(dir, stato);
    let illeggibili = 0;
    let senzaCarte = 0;
    const serie = new Serie(stato);
    // Le pagine che robots.txt vieta si saltano (contate nello stato): non sono un errore del sito.
    for (const [slug, v] of Object.entries(stato.pagine)) if (lettore.permesso(percorsoDi(paginaDi(slug)))) delete v.vieta; else v.vieta = true;
    for (const slug of serie.ordina(piano(stato.pagine))) {
      const v = stato.pagine[slug];
      if (v.vieta) continue;
      const lm = v.lm;
      const { status, corpo, headers } = await lettore.chiedi(paginaDi(slug));
      if (status !== 200) {
        // Pagina tolta o spostata: non è un guasto del sito. Il prodotto già letto resta com'era.
        serie.mancata(slug, () => { if (v.e !== "ok") v.e = "manca"; v.letto = lm; });
      } else {
        const html = corpo.toString("utf8");
        if (paginaDiVerifica(html, headers)) throw new Fine("pagina di verifica", true);
        serie.buona(slug);
        const primaOk = v.e === "ok";
        // Prima la pagina grezza, poi il resto: con lei si può sempre rifare tutto senza richiederla.
        const nuova = { ...v };
        const e = await elabora(html, slug, nuova, out, stato);
        illeggibili = e === "illeggibile" ? illeggibili + 1 : 0;
        senzaCarte = e === "senza-carte" ? senzaCarte + 1 : 0;
        if ((e === "illeggibile" || e === "senza-carte") && primaOk) {
          // Una pagina che aveva le sue carte e ora no: resta il prodotto di prima, e la pagina salvata non si sovrascrive.
          v.letto = lm;
          v.av = { ...v.av, nonRiletta: 1 };
        } else {
          await scrivi(fileGrezzo(dir, slug), zlib.gzipSync(corpo, { level: 9 }));
          nuova.letto = lm;
          nuova.q = oggi;
          stato.pagine[slug] = nuova;
        }
        lette++;
      }
      await salvaStato(dir, stato);
      if (lette % 25 === 0 && lette) log(`${lette} pagine lette, ${stato.notte.n} richieste`);
      serie.controlla();
      if (illeggibili >= ILLEGGIBILI_DI_FILA) throw new Fine(`${illeggibili} pagine di fila non riconosciute`, true);
      if (senzaCarte >= SENZA_CARTE_DI_FILA) throw new Fine(`${senzaCarte} pagine di fila senza elenco di carte`, true);
    }
    // Copertine: solo quando tutte le pagine in ambito sono lette, una volta sola per prodotto.
    const immagini = daCopiare(stato);
    const permesse = immagini.filter(([, u]) => lettore.permesso(percorsoDi(u)));
    stato.copVietate = immagini.length - permesse.length;
    for (const [id, u] of serie.ordina(permesse, ([x]) => String(x))) {
      const { status, corpo, headers } = await lettore.chiedi(u, { tipo: "immagine" });
      const ext = /\.(avif|webp|jpe?g|png)$/i.exec(u)?.[1].toLowerCase();
      if (status === 200 && ext && /^image\//i.test(headers.get("content-type") ?? "") && corpo.length) {
        await scrivi(path.join(dir, "copertine", `${id}.${ext}`), corpo);
        stato.copertine[id] = `grezza.${ext}`;
        copertineLette++;
        serie.buona(String(id));
      } else {
        if (/^text\/html/i.test(headers.get("content-type") ?? "") && paginaDiVerifica(corpo.toString("utf8"), headers)) throw new Fine("pagina di verifica", true);
        serie.mancata(String(id), () => { stato.copertine[id] = "manca"; });
      }
      await salvaStato(dir, stato);
      serie.controlla();
    }
    serie.conferma();
    fine = new Fine("tutto letto");
  } catch (e) {
    if (!(e instanceof Fine)) throw e;
    fine = e;
  }
  // Notti fallite di fila (una sola volta per notte); una notte riuscita azzera. Fuori orario e «già fermato» non contano.
  if (fine.guasto) {
    stato.notte.err = fine.motivo;
    if (stato.fallite.at(-1) !== oggi) stato.fallite.push(oggi);
  } else if (!stato.notte.err && lettore.fatte > 0) stato.fallite = [];
  await salvaStato(dir, stato);
  const fallita = Boolean(stato.notte.err);
  return {
    esito: fallita ? "fermato" : lettore.fatte || stato.notte.n ? "ok" : "niente letto", motivo: fallita && !fine.guasto ? stato.notte.err : fine.motivo,
    codice: fallita && stato.fallite.length >= 2 ? 1 : 0, nottiFallite: stato.fallite.length,
    richieste: stato.notte.n, lette, copertineLette,
  };
}

/** Rifà tutti i prodotti dalle pagine salvate, senza rete: { rifatte, senzaPagina }. */
export async function rifai({ dir, out }) {
  const stato = await leggiStato(dir);
  let rifatte = 0;
  let senzaPagina = 0;
  // Al contrario: a parità di id scrive per ultima la pagina che vale.
  for (const slug of inOrdine(stato).reverse()) {
    const v = stato.pagine[slug];
    if (v.letto == null || v.e === "manca") continue;
    const html = await leggiGrezza(dir, slug);
    if (html == null) { senzaPagina++; continue; }
    await elabora(html, slug, v, out, stato);
    rifatte++;
  }
  await salvaStato(dir, stato);
  return { esito: "ok", motivo: "catalogo rifatto dalle pagine salvate", codice: 0, richieste: 0, lette: 0, rifatte, senzaPagina };
}

/** Prova su una cartella di pagine .html: catalogo completo in [out], niente stato. */
export async function locale({ cartella, out, nowFn = Date.now }) {
  const stato = statoNuovo();
  for (const f of (await fs.readdir(cartella)).filter((x) => x.endsWith(".html")).sort()) {
    const html = await fs.readFile(path.join(cartella, f), "utf8");
    const slug = slugDi(/<link rel="canonical" href="([^"]+)"/.exec(html)?.[1]) ?? f.replace(/\.html$/, "");
    const v = (stato.pagine[slug] = { lm: "", letto: "" });
    if (await elabora(html, slug, v, out, stato) === "ok") { v.pub = true; delete v.arr; }
  }
  await scriviIndici(stato, out, nowFn());
  return stato;
}

/** Segna i file caricati davvero e scrive indice e nomi. [pubblicati], [copertine] = id come testo. */
export async function chiudi({ dir, out, pubblicati = [], copertine = [], rotte = [], nowFn = Date.now }) {
  const stato = await leggiStato(dir);
  const caricati = new Set(pubblicati);
  for (const v of prodotti(stato).lista) if (caricati.has(String(v.voce.id))) { v.pub = true; delete v.arr; }
  for (const id of copertine) if (/^\d+$/.test(id) && stato.copertine[id]) stato.copertine[id] = "pronta";
  for (const id of rotte) if (stato.copertine[id]?.startsWith("grezza.")) stato.copertine[id] = "manca"; // non si riprova ogni notte
  await scriviIndici(stato, out, nowFn());
  await salvaStato(dir, stato);
  return numeri(stato);
}

async function main() {
  const [modo, ...resto] = process.argv.slice(2);
  const opzione = (n) => resto.find((x) => x.startsWith(`--${n}=`))?.slice(n.length + 3);
  const dir = process.env.COLLECTOSK_DIR;
  const out = process.env.COLLECTOSK_OUT;
  if (!out && modo !== "elenco" && modo !== "senza") throw new Error("manca COLLECTOSK_OUT");
  if (modo === "locale") {
    if (!resto[0]) throw new Error("manca la cartella delle pagine");
    console.log(JSON.stringify(numeri(await locale({ cartella: resto[0], out }))));
    return 0;
  }
  if (modo === "senza") {
    const [da, nomi, a] = resto;
    await scriviJson(a, statoSenza(JSON.parse(await fs.readFile(da, "utf8")), (await fs.readFile(nomi, "utf8")).split("\n").filter(Boolean)));
    return 0;
  }
  if (!dir) throw new Error("manca COLLECTOSK_DIR");
  const esitoFile = path.join(dir, "esito.json");
  const esitoPrima = async () => { try { return JSON.parse(await fs.readFile(esitoFile, "utf8")); } catch { return {}; } };
  if (modo === "elenco") {
    const stato = await leggiStato(dir);
    const righe = resto[0] === "copertine"
      ? Object.entries(stato.copertine).filter(([, x]) => x.startsWith("grezza.")).map(([id, x]) => `${id}.${x.slice(7)}`)
      : Object.entries(stato.pagine).filter(([, v]) => (resto[0] === "arretrati" ? v.arr : v.letto != null && v.e !== "manca")).map(([s]) => s);
    if (righe.length) console.log(righe.join("\n"));
    return 0;
  }
  if (modo === "chiudi") {
    const lista = async (n) => (opzione(n) ? (await fs.readFile(opzione(n), "utf8")).split("\n").map((x) => x.trim()).filter(Boolean) : []);
    const n = await chiudi({ dir, out, pubblicati: await lista("pubblicati"), copertine: await lista("copertine"), rotte: await lista("rotte") });
    await scriviJson(esitoFile, { ...(await esitoPrima()), ...n });
    console.log(`catalogo: ${n.prodottiPubblici} prodotti pubblici su ${n.prodotti}, ${n.carte} carte, ${n.copertine.pronte} copertine; pagine in ambito ${n.pagineInAmbito}, da leggere ${n.daLeggere}`);
    return 0;
  }
  if (modo !== "notte" && modo !== "rifai") throw new Error("modo non riconosciuto");
  const avvio = opzione("avvio") === "prova" ? "prova" : "notte";
  const r = modo === "notte" ? await notte({ dir, out, avvio, log: (m) => console.log(m) }) : await rifai({ dir, out });
  const { codice, ...pubblico } = r;
  await scriviJson(esitoFile, { modo, ...pubblico, ...numeri(await leggiStato(dir)) });
  console.log(`${r.esito}: ${r.motivo}; ${r.richieste} richieste, ${r.lette} pagine lette` + (r.copertineLette ? `, ${r.copertineLette} copertine` : "") +
    (r.rifatte != null ? `, ${r.rifatte} rifatte, ${r.senzaPagina} senza pagina salvata` : ""));
  return codice;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((c) => { process.exitCode = c; }).catch((e) => {
    // Il messaggio di un errore può contenere un pezzo dei dati (JSON.parse lo fa): nel registro pubblico solo dove è successo.
    const dove = /collectosk[\w-]*\.js:\d+/.exec(String(e?.stack ?? ""))?.[0] ?? "";
    console.error(`errore del programma: ${e?.code ?? e?.name ?? "errore"} ${dove}`);
    process.exitCode = 1;
  });
}
