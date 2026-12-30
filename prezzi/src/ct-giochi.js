// I giochi presi tutti da CardTrader (One Piece, Lorcana, Dragon Ball, Yu-Gi-Oh!): catalogo e prezzi dal job di onepiece.js,
// Sealed dal catalogo e listino Cardmarket del gioco + foto e offerte CardTrader (sealed.js). Un errore di un gioco
// non ferma gli altri né i prezzi Pokémon. Per aggiungere un gioco: una riga in CT_GAME_FILES (più CT_GAMES in
// onepiece.js, i tipi dei sigillati in sealed.js, CT_CATALOGS in storico.js, impronte.py e job-notte.sh).
import fs from "node:fs/promises";
import path from "node:path";
import { readCache as readYugiohSets, applyYugiohSets } from "./yugioh-set.js";
import { readOfficial as readSetLangs, readTable as readSetLangTable, applySetLangs, catalogLangs } from "./lingue-set.js";
import { buildOnePiece, buildLorcana, buildDragonBall, buildYuGiOh, addCmTrends } from "./onepiece.js";
import { buildSealed, ONE_PIECE_SEALED_TYPES, LORCANA_SEALED_TYPES, DRAGON_BALL_SEALED_TYPES, YUGIOH_SEALED_TYPES } from "./sealed.js";
import { fetchRetry } from "./rete.js";
import { readGuide } from "./listino.js";
import { addTcgplayerIds } from "./tcgplayer-ct.js";

const CM_FILES = "https://downloads.s3.cardmarket.com/productCatalog";

export const CT_GAME_FILES = [
  // crossLangPhotos: i sigillati giapponesi o cinesi senza una foto nella loro lingua prendono quella inglese di TCGplayer (stesso
  // disegno della confezione); Yu-Gi-Oh! no, le confezioni OCG sono diverse e le foto giapponesi le dà Yugipedia (foto-fonti.js).
  { key: "onepiece", label: "One Piece", build: buildOnePiece, cmGame: 18, types: ONE_PIECE_SEALED_TYPES, crossLangPhotos: true },
  { key: "lorcana", label: "Lorcana", build: buildLorcana, cmGame: 19, types: LORCANA_SEALED_TYPES, crossLangPhotos: true },
  { key: "dragonball", label: "Dragon Ball", build: buildDragonBall, cmGame: 13, types: DRAGON_BALL_SEALED_TYPES, crossLangPhotos: true },
  { key: "yugioh", label: "Yu-Gi-Oh!", build: buildYuGiOh, cmGame: 3, types: YUGIOH_SEALED_TYPES },
];

async function fetchJson(url) {
  const res = await fetchRetry(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

/**
 * Scrive in [dir] <gioco>.json e <gioco>-sealed.json per ogni gioco di CT_GAME_FILES ([only]: solo quelle chiavi,
 * nell'ordine in cui sono scritte). Aggiunge le righe al registro [log] (e le stampa).
 * [measureDir] (variabile MISURA_DIR del job): <gioco>.json coi prezzi in vendita per condizione che servono solo alla misura dei
 * prezzi, lì e non nel catalogo che ogni telefono scarica; senza, non si scrivono.
 */
export async function buildCtGameFiles({ ct, dir, maxExpansions = Infinity, log = [], only = null, fetchFn = fetchJson, readGuideFn = readGuide, games = CT_GAME_FILES, readSetLangsFn = readSetLangs, measureDir = process.env.MISURA_DIR || null }) {
  const list = only ? only.map((key) => games.find((g) => g.key === key)).filter(Boolean) : games;
  // Lingue dei set di One Piece, Lorcana e Dragon Ball dai siti ufficiali e dalla tabella prezzi/dati/lingue-set.json, mai
  // dalle offerte (lingue-set.js). Letti una volta, prima dei giochi.
  const langGames = list.map((g) => g.key).filter((k) => ["onepiece", "lorcana", "dragonball"].includes(k));
  let setLangs = null;
  if (langGames.length) {
    const langLog = [];
    // Tabella e siti separati: un errore della tabella non fa perdere i siti letti, e viceversa.
    let table = null;
    try {
      table = await readSetLangTable();
    } catch (err) {
      langLog.push(`! tabella delle lingue dei set non letta (prezzi/dati/lingue-set.json): ${err.message}`);
    }
    let official = {};
    try {
      official = await readSetLangsFn({ games: langGames, log: langLog });
    } catch (err) {
      langLog.push(`! lingue dei set, siti ufficiali non letti: ${err.message}`);
    }
    setLangs = { official, table };
    langLog.forEach((l) => console.log(l));
    log.push(...langLog);
  }
  // Catalogo Cardmarket delle carte singole, letto una volta sola per gioco (dopo un errore si riprova).
  const singlesRead = new Map();
  const singlesOf = async (g) => {
    if (!singlesRead.has(g.key)) singlesRead.set(g.key, await fetchFn(`${CM_FILES}/productList/products_singles_${g.cmGame}.json`));
    return singlesRead.get(g.key);
  };
  for (const g of list) {
    try {
      // Lingue del catalogo per il job: le lingue "a cancello" (Dragon Ball francese e italiano) si chiedono solo dove esistono.
      const langsOf = setLangs && langGames.includes(g.key) ? catalogLangs(g.key, setLangs.official[g.key], setLangs.table) : null;
      const r = await g.build({ ct, maxExpansions, ...(langsOf ? { langsOf } : {}) });
      r.log.forEach((l) => console.log(l));
      log.push(...r.log);
      // Prodotti TCGplayer delle carte (storico dal 2024 e variazione 24h nell'app, come per i Pokémon).
      const tpSealed = [];
      const asks = new Map(); // inserzione TCGplayer più economica di ogni carta, per controllare la tendenza Cardmarket
      try {
        const tpLog = [];
        await addTcgplayerIds(g.key, r.data, { log: tpLog, sealed: tpSealed, asks });
        tpLog.forEach((l) => console.log(l));
        log.push(...tpLog);
      } catch (err) {
        console.error(err);
        log.push(`! ${g.label}, prodotti TCGplayer non letti: ${err.message}`);
      }
      // Tendenza Cardmarket di ogni carta (campo "cmt"), dallo stesso listino dei sigillati.
      let guide = null;
      try {
        guide = await readGuideFn(g.cmGame);
        // Yu-Gi-Oh!: col catalogo delle carte singole si corregge il prodotto di un'altra carta del set; senza, i collegamenti
        // di CardTrader restano come sono.
        const cmLog = [];
        let singles = null;
        if (g.key === "yugioh") {
          try {
            singles = (await singlesOf(g)).products;
          } catch (err) {
            log.push(`! ${g.label}, carte singole Cardmarket non lette (prodotti non controllati): ${err.message}`);
          }
        }
        const n = addCmTrends(r.data, r.cmIds, guide, { singles, asks, editions: g.key === "yugioh", log: cmLog });
        log.push(`${g.label}: ${n} carte con la tendenza Cardmarket`, ...cmLog.map((l) => `${g.label}: ${l}`));
      } catch (err) {
        log.push(`! ${g.label}, listino Cardmarket non letto: ${err.message}`);
      }
      // Yu-Gi-Oh!: lingue ed edizioni di ogni set dal catalogo di Yugipedia (prezzi/dati/yugioh-set.json), mai dalle offerte.
      if (g.key === "yugioh") {
        try {
          const n = applyYugiohSets(r.data, await readYugiohSets());
          log.push(`Yu-Gi-Oh!: ${n} set con lingue ed edizioni da Yugipedia (gli altri ${r.data.sets.length - n} senza: nessuna fonte)`);
        } catch (err) {
          log.push(`! Yu-Gi-Oh!, lingue dei set non scritte: ${err.message}`);
        }
      }
      if (setLangs && langGames.includes(g.key)) {
        const l2 = [];
        applySetLangs(g.key, r.data, setLangs.official[g.key], setLangs.table, l2);
        l2.forEach((l) => console.log(l));
        log.push(...l2);
      }
      await fs.writeFile(path.join(dir, `${g.key}.json`), JSON.stringify(r.data));
      if (measureDir && r.measure) {
        try {
          await fs.mkdir(measureDir, { recursive: true });
          await fs.writeFile(path.join(measureDir, `${g.key}.json`), JSON.stringify(r.measure));
        } catch (err) {
          log.push(`! ${g.label}, file della misura non scritto: ${err.message}`);
        }
      }
      try {
        if (!guide) throw new Error("listino Cardmarket non letto");
        const [products, singles] = await Promise.all([
          fetchFn(`${CM_FILES}/productList/products_nonsingles_${g.cmGame}.json`),
          singlesOf(g),
        ]);
        const s = buildSealed({ products: products.products, singles: singles.products, guide, types: g.types, westernLang: "en", tpProducts: tpSealed, crossLangPhotos: g.crossLangPhotos ?? false, ...r.sealed });
        s.log.forEach((l) => console.log(`${g.label} ${l}`));
        log.push(...s.log.map((l) => `${g.label} ${l}`));
        await fs.writeFile(path.join(dir, `${g.key}-sealed.json`), JSON.stringify(s.data));
      } catch (err) {
        console.error(err);
        log.push(`! Sealed ${g.label} non aggiornati: ${err.message}`);
      }
    } catch (err) {
      console.error(err);
      log.push(`! ${g.label} non aggiornato: ${err.message}`);
    }
  }
  return log;
}
