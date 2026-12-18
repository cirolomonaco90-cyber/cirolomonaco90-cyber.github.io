// Lettura "fresca" del listino ufficiale Cardmarket (price_guide_<gioco>.json): l'unico punto del job che lo legge.
//
// Perché (2 dicembre 2026): il listino esce ogni notte verso le 01:41-01:50 UTC ed è servito da CloudFront con la sua
// memoria. Il nodo di CloudFront può dare ancora il file di ieri dopo l'uscita di quello nuovo: quella notte il job, partito
// alle 02:00 UTC, ha avuto il listino dell'1 dicembre fino alle 02:06 almeno, mentre quello del 2 c'era già. Prezzi
// Cardmarket pubblicati vecchi di un giorno, storico senza quel giorno, variazioni delle 24 ore vuote.
//
// Cosa si sa di CloudFront (misure del 2 dicembre dall'Italia): un parametro nell'indirizzo (?t=…) o Cache-Control/Pragma
// no-cache NON cambiano la voce in memoria; l'intestazione Accept-Encoding sì: con "gzip" (anche "gzip, br") e senza
// (o "identity", "br", "deflate") sono due voci separate, nate in momenti diversi. Il contenuto non è mai compresso.
// Il fetch di Node manda da solo "gzip, deflate" (voce gzip) e "identity" se c'è un Range: qui l'intestazione si scrive
// sempre a mano, così la voce non dipende da cosa sceglie Node. Con un Range il fetch AGGIUNGE "identity" a quella scritta a
// mano ("gzip, identity", "identity, identity": provato con Node 26, è la regola delle specifiche di fetch che usa anche
// Node 22): CloudFront le mette nella stessa voce di "gzip" e "identity" (misurato il 2 dicembre 2026, stessa età). Se un
// giorno non fosse così, vale comunque il createdAt del listino scaricato davvero (si rischia solo un download in più).
//
// Come si legge:
//  1. Per ognuna delle due voci una richiesta con Range dei primi 200 byte (206, pochi byte): dentro c'è "createdAt"
//     (ora tedesca, "2026-12-02T02:40:58+0100") e nelle intestazioni Last-Modified. Si sceglie la voce più nuova e si
//     scarica solo quella (16 MB per i Pokémon una volta sola, come prima).
//  2. Il listino è "di oggi" se il giorno di createdAt (i primi 10 caratteri; senza createdAt il giorno UTC di
//     Last-Modified) è almeno il giorno atteso: oggi (UTC) dalle ATTESO_DALLE, prima ieri.
//  3. Nessuna voce di oggi: si riprova ogni minuto, ma solo dentro la finestra in cui ha senso (dall'uscita del listino
//     fino a uscita + durata della memoria di CloudFront + margine: oltre vuol dire che Cardmarket non l'ha pubblicato) e
//     mai oltre LISTINO_ATTESA_MIN minuti per tutta la parte del job. Poi si va avanti col più nuovo che c'è, come prima,
//     con un avviso. Fuori dalla finestra (giri di giorno, riserva delle 13:00 UTC) nessuna attesa.
//  4. Ogni lettura scrive una riga nel registro (console.error e, nel job, il file LISTINO_REGISTRO che job-notte.sh mette
//     in stato/<parte>.json): quale listino, se si è aspettato e quanto, "!" se non è di oggi.
//
// Nel job (job-notte.sh) LISTINO_DIR è una cartella della parte: il listino scaricato resta lì e i programmi dopo, nella
// stessa parte, lo rileggono da lì se è ancora il più nuovo (niente 16 MB ogni volta); lì sta anche la scadenza
// dell'attesa, comune a tutti i programmi della parte. Di solito tutta la parte usa lo stesso listino, e mai uno più
// vecchio di quello già usato; ma se il primo programma finisce l'attesa con quello di ieri e dopo le 03:05 una voce dà
// quello di oggi, i programmi dopo prendono quello di oggi (il più nuovo è sempre preferibile): il registro lo dice,
// una riga per lettura.
//
// Un test (listino.test.js) fallisce se un file di prezzi/src legge un price_guide senza passare di qui.
import fs from "node:fs/promises";
import path from "node:path";
import { fetchRetry } from "./rete.js";

const CM_PRICE_GUIDE = "https://downloads.s3.cardmarket.com/productCatalog/priceGuide";
/** Indirizzo del listino di un gioco Cardmarket (6 Pokémon, 18 One Piece, 19 Lorcana, 13 Dragon Ball, 3 Yu-Gi-Oh!). */
const guideUrl = (game) => `${CM_PRICE_GUIDE}/price_guide_${game}.json`;
/**
 * Lo stesso indirizzo, SOLO per cercare le copie dei giorni passati nell'archivio di Internet (storico.js): il listino
 * di oggi si legge sempre con readGuide. Il test di listino.test.js controlla che lo usi solo storico.js.
 */
export const archiveGuideUrl = guideUrl;

const GAMES = { 6: "Pokémon", 18: "One Piece", 19: "Lorcana", 13: "Dragon Ball", 3: "Yu-Gi-Oh!" };
export const gameLabel = (game) => `${GAMES[game] ?? "gioco"} (${game})`;

/** Le due voci in memoria di CloudFront per lo stesso indirizzo (vedi in cima). */
export const VOCI = [
  { name: "identity", headers: { "accept-encoding": "identity" } },
  { name: "gzip", headers: { "accept-encoding": "gzip" } },
];

const MIN = 60_000;
const DAY_MS = 86_400_000;
/** Minuti UTC dopo i quali il listino del giorno dovrebbe esserci (uscite viste: 01:41, 01:46, 01:50 UTC). */
export const ATTESO_DALLE = 1 * 60 + 45;
/** Ultima uscita vista (01:50 UTC): la finestra dell'attesa si conta da qui. */
export const USCITA_TARDI = 1 * 60 + 50;
/**
 * Durata della memoria di CloudFront per questo file, in minuti: misurata il 2 dicembre 2026 dall'Italia, una voce è
 * arrivata a 3.579 secondi di età ed è rinata subito dopo (un'ora). Si cambia con LISTINO_MEMORIA_MIN.
 */
export const MEMORIA_MIN = 60;
/** Margine dopo uscita + memoria. */
export const MARGINE_MIN = 15;
/** Attesa massima predefinita per tutta la parte del job (LISTINO_ATTESA_MIN). */
export const ATTESA_MIN = 90;
/** Ogni quanto si riprova durante l'attesa. */
export const PASSO_MS = MIN;
/**
 * Se una voce dice "listino più nuovo" nei primi byte ma il download intero dà quello vecchio (un altro server dello stesso
 * nodo), la stessa voce con gli stessi primi byte non si riscarica prima di questi minuti: senza, 16 MB a ogni minuto
 * della finestra (fino a 1 GB in una parte).
 */
export const RISCARICA_MIN = 10;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
const minutes = (ms) => Math.round(ms / MIN);

/** Giorno (AAAA-MM-GG) del listino che ci si aspetta a [nowMs]: oggi UTC dalle ATTESO_DALLE, prima ieri. */
export function expectedDay(nowMs) {
  const midnight = Math.floor(nowMs / DAY_MS) * DAY_MS;
  return dayOf(nowMs - midnight >= ATTESO_DALLE * MIN ? midnight : midnight - DAY_MS);
}

/**
 * Fine della finestra in cui aspettare ha senso, in millisecondi: oggi alle USCITA_TARDI + memoria + margine. Null se a
 * [nowMs] il listino di oggi non è ancora atteso (prima delle ATTESO_DALLE: si prende quello che c'è, di ieri).
 */
export function windowEnd(nowMs, memoriaMin = MEMORIA_MIN) {
  const midnight = Math.floor(nowMs / DAY_MS) * DAY_MS;
  if (nowMs - midnight < ATTESO_DALLE * MIN) return null;
  return midnight + (USCITA_TARDI + memoriaMin + MARGINE_MIN) * MIN;
}

/** Giorno di un listino dalle sue informazioni ({createdAt, lastModified}): createdAt (ora tedesca), poi Last-Modified (UTC). */
export function guideInfoDay(info) {
  if (info?.createdAt && /^\d{4}-\d{2}-\d{2}/.test(info.createdAt)) return info.createdAt.slice(0, 10);
  const lm = Date.parse(info?.lastModified ?? "");
  return Number.isFinite(lm) ? dayOf(lm) : null;
}

/** Istante di un listino (per scegliere il più nuovo): createdAt, poi Last-Modified; -Infinity se non si sa. */
const stamp = (info) => {
  const c = Date.parse(info?.createdAt ?? "");
  if (Number.isFinite(c)) return c;
  const lm = Date.parse(info?.lastModified ?? "");
  return Number.isFinite(lm) ? lm : -Infinity;
};
const newer = (a, b) => (!b || stamp(a) > stamp(b) ? a : b);
const isFresh = (info, expected) => {
  const d = guideInfoDay(info);
  return d !== null && d >= expected;
};

const CREATED = /"createdAt"\s*:\s*"([^"]+)"/;

/** I primi byte di una voce: { voce, createdAt, lastModified, age } o { voce, error }. */
async function probe(url, voce, fetchFn, sleepFn) {
  try {
    const res = await fetchRetry(url, { headers: { ...voce.headers, range: "bytes=0-199" } }, { fetchFn, sleepFn, attempts: 3, waitMs: 5000, timeoutMs: 30000, log: () => {} });
    if (!res.ok) return { voce: voce.name, error: `HTTP ${res.status}` };
    const lastModified = res.headers.get("last-modified");
    const age = Number(res.headers.get("age")) || 0;
    if (res.status === 200) {
      // Il server ha ignorato il Range: questa è già la voce intera.
      const text = await res.text();
      return { voce: voce.name, createdAt: text.slice(0, 400).match(CREATED)?.[1] ?? null, lastModified, age, text };
    }
    const head = await res.text();
    return { voce: voce.name, createdAt: head.match(CREATED)?.[1] ?? null, lastModified, age };
  } catch (err) {
    return { voce: voce.name, error: err?.cause?.code || err?.message || String(err) };
  }
}

/** Scarica una voce intera: { guide, text, info }. */
async function download(url, voce, fetchFn, sleepFn, log) {
  const res = await fetchRetry(url, { headers: voce.headers }, { fetchFn, sleepFn, log });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  const guide = JSON.parse(text);
  return { guide, text, info: { voce: voce.name, createdAt: guide?.createdAt ?? null, lastModified: res.headers.get("last-modified") } };
}

// Copia della parte (LISTINO_DIR): il listino scaricato e le sue informazioni.
const cacheFile = (dir, game) => path.join(dir, `price_guide_${game}.json`);
const cacheMeta = (dir, game) => path.join(dir, `price_guide_${game}.info.json`);
async function readCacheInfo(dir, game) {
  if (!dir) return null;
  try {
    return { ...JSON.parse(await fs.readFile(cacheMeta(dir, game), "utf8")), voce: "copia" };
  } catch {
    return null;
  }
}
async function writeCache(dir, game, text, info) {
  if (!dir) return;
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(cacheFile(dir, game), text);
    await fs.writeFile(cacheMeta(dir, game), JSON.stringify({ createdAt: info.createdAt, lastModified: info.lastModified }));
  } catch {
    // Senza copia si va avanti: i programmi dopo lo riscaricano.
  }
}

// Scadenza dell'attesa, una per parte del job: in memoria e, con LISTINO_DIR, in un file (vale per tutti i programmi).
let memoryDeadline = null;
/** Solo per i test: dimentica la scadenza tenuta in memoria. */
export function resetWait() {
  memoryDeadline = null;
}
async function waitDeadline(dir, expected, nowMs, maxWaitMs, end) {
  const file = dir ? path.join(dir, "attesa.json") : null;
  let saved = memoryDeadline?.giorno === expected ? memoryDeadline : null;
  if (!saved && file) {
    try {
      const x = JSON.parse(await fs.readFile(file, "utf8"));
      if (x?.giorno === expected && Number.isFinite(x.fino)) saved = x;
    } catch {
      // nessuna attesa ancora in questa parte
    }
  }
  if (!saved) {
    saved = { giorno: expected, fino: nowMs + maxWaitMs };
    if (file) {
      try {
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(saved));
      } catch {
        // la scadenza resta solo in memoria
      }
    }
  }
  memoryDeadline = saved;
  return Math.min(saved.fino, end);
}

const envNumber = (env, name, fallback) => {
  const n = Number(env[name]);
  return env[name] !== undefined && env[name] !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
};

/**
 * Legge il listino Cardmarket di [game] e dice com'è andata.
 * @returns {Promise<{guide: object, createdAt: string|null, day: string|null, expected: string, fresh: boolean,
 *   waitedMs: number, requests: number, source: string, line: string}>}
 */
export async function readGuideDetailed(game, opts = {}) {
  const {
    fetchFn = fetch,
    now = () => Date.now(),
    sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)),
    env = process.env,
    log = (m) => console.error(m),
  } = opts;
  const dir = opts.dir !== undefined ? opts.dir : env.LISTINO_DIR || null;
  const registro = opts.registro !== undefined ? opts.registro : env.LISTINO_REGISTRO || null;
  const maxWaitMs = envNumber(env, "LISTINO_ATTESA_MIN", ATTESA_MIN) * MIN;
  const memoriaMin = envNumber(env, "LISTINO_MEMORIA_MIN", MEMORIA_MIN);
  const url = guideUrl(game);
  const label = gameLabel(game);
  const expected = expectedDay(now());
  let requests = 0;
  let best = null; // { guide, text, info } già scaricato: il più nuovo visto
  let staleSeen = null; // giorno vecchio visto in una voce (per la riga del registro)
  let waitAnnounced = false;
  let deadline = null;
  let why = "";
  let waitedMs = 0; // solo le pause dell'attesa, non il tempo dei download
  const probeErrors = new Set(); // voci che non hanno risposto ai primi byte (per la riga del registro)
  const tried = new Map(); // voce -> { stamp dei primi byte, quando }: download tornato più vecchio di quanto promesso

  for (;;) {
    const probes = await Promise.all(VOCI.map((v) => probe(url, v, fetchFn, sleepFn)));
    requests += probes.length;
    const errors = probes.filter((p) => p.error).map((p) => `${p.voce}: ${p.error}`);
    for (const e of errors) probeErrors.add(e);
    let remote = null;
    for (const p of probes) if (!p.error) remote = newer(p, remote);
    for (const p of probes) if (!p.error && !isFresh(p, expected)) staleSeen ??= guideInfoDay(p);
    // Una voce che ha risposto per intero (Range ignorato) vale come scaricata.
    for (const p of probes) {
      if (p.text && (!best || stamp(p) > stamp(best.info))) {
        try {
          const guide = JSON.parse(p.text);
          best = { guide, text: p.text, info: { voce: p.voce, createdAt: guide?.createdAt ?? null, lastModified: p.lastModified } };
        } catch {
          // non è JSON: si riscarica sotto
        }
      }
    }
    const cached = await readCacheInfo(dir, game);
    let pick = newer(remote, newer(cached, best?.info ?? null));
    // Se nessuna voce risponde e non c'è nulla: si prova a scaricare come prima, una volta (errore se non va).
    if (!pick) pick = { voce: VOCI[0].name };

    // La copia della parte, letta dal disco (null se non si legge).
    const loadCached = async () => {
      try {
        const text = await fs.readFile(cacheFile(dir, game), "utf8");
        return { guide: JSON.parse(text), text, info: { ...cached }, fromCache: true };
      } catch {
        return null;
      }
    };
    if (!best || stamp(pick) > stamp(best.info)) {
      if (pick === cached) {
        const fromDisk = await loadCached();
        if (fromDisk) best = fromDisk;
        else pick = remote ?? { voce: VOCI[0].name };
      }
      const last = pick !== cached ? tried.get(pick.voce) : null;
      // Download già tornato più vecchio di quanto dicevano gli stessi primi byte: si aspetta prima di riprovare.
      const skip = best && last && last.stamp === stamp(pick) && now() - last.at < RISCARICA_MIN * MIN;
      if (pick !== cached && !skip) {
        const voce = VOCI.find((v) => v.name === pick.voce) ?? VOCI[0];
        try {
          const got = await download(url, voce, fetchFn, sleepFn, log);
          requests++;
          // Un altro server dello stesso nodo può dare un'altra voce: vale quello che è arrivato davvero.
          if (stamp(got.info) < stamp(pick)) tried.set(pick.voce, { stamp: stamp(pick), at: now() });
          if (!isFresh(got.info, expected)) staleSeen ??= guideInfoDay(got.info);
          // Arrivato più vecchio della copia della parte: vale la copia (e la copia non si tocca).
          const fromDisk = cached && stamp(cached) > stamp(got.info) && (!best || stamp(cached) > stamp(best.info)) ? await loadCached() : null;
          if (fromDisk) best = fromDisk;
          else if (!best || stamp(got.info) >= stamp(best.info)) {
            best = got;
            // Nella copia della parte solo il listino usato: mai uno più vecchio di quello che ha già un programma.
            await writeCache(dir, game, got.text, got.info);
          }
        } catch (err) {
          requests++;
          if (!best) {
            // Come prima: senza listino il programma che lo chiede va in errore (o salta, se lo prevede).
            const line = `! listino Cardmarket ${label}: non letto (${err.message}${errors.length ? `; ${errors.join(", ")}` : ""})`;
            await note(line, log, registro);
            throw err;
          }
        }
      }
    }

    if (best && isFresh(best.info, expected)) break;
    // Non è di oggi: si aspetta solo dentro la finestra e dentro l'attesa massima della parte.
    const t = now();
    const end = windowEnd(t, memoriaMin);
    if (end === null || t >= end) {
      why = end === null ? "prima dell'uscita del listino" : `fuori dalla finestra dell'attesa (fino alle ${hhmm(end)} UTC)`;
      break;
    }
    deadline ??= await waitDeadline(dir, expected, t, maxWaitMs, end);
    if (t >= deadline) {
      why = maxWaitMs <= 0 ? "attesa spenta (LISTINO_ATTESA_MIN=0)" : `attesa massima finita alle ${hhmm(deadline)} UTC`;
      break;
    }
    if (!waitAnnounced) {
      // Anche nel registro della parte: se GitHub ferma il job durante l'attesa, nello stato resta questa riga.
      await note(`listino Cardmarket ${label}: CloudFront dà ancora quello del ${guideInfoDay(best?.info) ?? "?"} (atteso il ${expected}); riprovo ogni minuto fino alle ${hhmm(deadline)} UTC`, log, registro);
      waitAnnounced = true;
    }
    const pause = Math.min(PASSO_MS, deadline - t);
    await sleepFn(pause);
    waitedMs += pause;
  }

  const info = best.info;
  const day = guideInfoDay(info);
  const fresh = isFresh(info, expected);
  const what = `del ${day ?? "?"} (createdAt ${info.createdAt ?? "?"}${best.fromCache ? ", copia già scaricata in questa parte" : `, voce ${info.voce}`})`;
  const waited = waitedMs >= MIN ? `dopo ${minutes(waitedMs)} minuti di attesa` : "";
  const failed = probeErrors.size ? `; voci senza risposta: ${[...probeErrors].join(", ")}` : "";
  let line;
  if (fresh) {
    line = `listino Cardmarket ${label}: ${what}${waited ? `, ${waited}` : ""}${staleSeen && staleSeen !== day ? ` (CloudFront dava anche quello del ${staleSeen})` : ""}${failed}`;
  } else {
    line = `! listino Cardmarket ${label}: usato quello ${what}, NON di oggi (atteso il ${expected}): ${waited || "nessuna attesa"}, ${why}${failed}`;
  }
  await note(line, log, registro);
  return { guide: best.guide, createdAt: info.createdAt ?? null, day, expected, fresh, waitedMs, requests, source: best.fromCache ? "copia" : info.voce, line };
}

/** Il listino Cardmarket di [game] (oggetto del file JSON). Vedi readGuideDetailed. */
export async function readGuide(game, opts) {
  return (await readGuideDetailed(game, opts)).guide;
}

async function note(line, log, registro) {
  log(line);
  if (!registro) return;
  try {
    await fs.appendFile(registro, line + "\n");
  } catch {
    // il registro della parte non c'è: resta la riga sullo standard error
  }
}
