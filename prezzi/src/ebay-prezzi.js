// Prezzi chiesti su eBay per ogni prodotto, divisi per lingua, variante e voto, per correggere il prezzo dell'app
// (richiesto dall'utente, 4 novembre 2026: "non limitiamoci alle carte in collezione, troviamo una tattica per tutti i
// prodotti"). Con la Browse API ufficiale (5.000 chiamate al giorno per l'app, gratuite; le altre restano al servizio
// delle foto delle varianti e agli oggetti da collezione).
//
// Tattica:
//  - una sola ricerca per prodotto (fino a 200 inserzioni): dai titoli si separano lingua, variante (reverse,
//    1ª edizione, shadowless, staff, prerelease) e voto (PSA 10, BGS 9.5...), senza una chiamata per combinazione;
//  - tutti i prodotti, con una frequenza che scende col valore (richiesto dall'utente: i prodotti molto cari spesso,
//    quelli di valore trascurabile molto di rado): `intervalFor`, da 2 giorni (da 1.000 €) a 180 (sotto 1 €), la metà
//    per le carte che ha in collezione qualcuno;
//  - al massimo EBAY_BUDGET ricerche (3.000) per giorno di eBay, contando anche quelle dei giri rilanciati nello stesso giorno e
//    lasciando sempre libere quelle per foto, oggetti e variant-photo (ebay-quota.js: dal 19 novembre 2026), scelte per ritardo = giorni dall'ultimo aggiornamento /
//    intervallo; i prodotti mai cercati valgono come in ritardo doppio e passano dai più cari. Se la domanda supera la
//    quota restano indietro i prodotti meno cari (il loro ritardo cresce più piano).
//
// Il file prezzi/v1/ebay.json si accumula: ogni notte si scarica quello di ieri, si aggiornano i prodotti scelti e si
// ricarica. Formato: { v, updated, p: { idApp: { d: giorno (dal 1970), c: criterio, b: { "en|n": [prezzo, inserzioni], ... } } } }
// con le chiavi delle copie dell'app ("base1-4", "op:244442", "sl:730469").
//
// Criterio 2 (10 novembre 2026, campo `c` della voce; le voci di prima non lo hanno e restano fino al loro turno):
//  - lingua: "en" sono solo le inserzioni che dicono inglese; quelle che non dicono la lingua stanno nel secchio "xx". Prima
//    finivano in "en", ma su eBay.it sono quasi tutte carte italiane: misurato su 90 carte e 8.096 inserzioni, il secchio
//    senza lingua vale 0,95 volte quello italiano e quello inglese dichiarato 1,5 volte. Dove la carta in italiano non
//    esiste (One Piece, Dragon Ball: `plain` del prodotto) chi non dice la lingua vende la carta inglese;
//  - stampe dei giochi CardTrader: una ricerca sola per nome e numero, divisa tra le stampe dai titoli (ebay-stampe.js).
//
//   node prezzi/src/ebay-prezzi.js <universo.json> <ebay.json> [budget]
// L'universo (elenco dei prodotti con query e valore) lo prepara `buildUniverse` (vedi job-notte.sh).

import fs from "node:fs/promises";
import { Ebay, isBundle } from "./ebay.js";
import { estimate } from "./stats.js";
import { ebayValueEstimate } from "./yugioh-set.js";
import { compact, norm, VARIANT_WORDS } from "../../supabase/functions/variant-photo/rules.js";
import { agrees, baseNumber, homonymOk, homonymRules, printOk, printRules } from "./ebay-stampe.js";
import { hasWord, nameLike, sealedLike, sealedNeed, searchText, words } from "./somiglianza.js";
import { ASIA_EDITION, SEALED_RULES, productKind, sealedKey } from "./sealed.js";
import { withoutNegatedWear } from "./topps-regole.js";
import { QUOTA_RESERVE, addCalls, dailyBudget, isQuotaError, quotaLine, quotaWindow, remainingQuota, usedInWindow } from "./ebay-quota.js";

/** Criterio con cui sono scritte le voci (campo `c`): vedi sopra. L'app legge "en" come inglese solo dal 2 in su. */
export const CRITERIO = 3;
/**
 * Criterio delle voci Yu-Gi-Oh! (punto 10 della riverifica, 19 novembre 2026): numero con la regione ("LOB-EN005") e lingua
 * dalla regione; 4 dal 20 novembre 2026: ricerca con nome e codice del set (`query`). Le voci di prima avevano quasi tutte
 * zero titoli riconosciuti: contano come mai cercate.
 */
export const CRITERIO_YG = 4;
/**
 * Criterio delle voci delle carte giapponesi (21 novembre 2026, misura B1): ricerca e titoli col totale del set ("006/024") o
 * con le parole del set ("McDonald's", "Vending"); prima "Squirtle 007" prendeva anche Squirtle 007/165 di 151.
 */
export const CRITERIO_JA = 4;
/** Carte giapponesi col criterio di prima da ricercare subito: da questo valore in su (o in collezione). */
const JA_REDO_EUR = 20;
/**
 * Criterio delle voci dei box di buste e delle buste (1 dicembre 2026, punto 13a delle incongruenze, approvato dall'utente: "Sì,
 * segui i consigli"): un box prende solo i titoli che dicono box/display/scatola o un numero di buste da box, una busta scarta
 * quelli che parlano di box o di più buste (`packKindOk`). Prima box e busta avevano lo stesso prezzo dalle stesse inserzioni
 * («MEGA Dream ex Booster» 66,73 € su 140, quasi tutti box) e 17 box valevano meno di una loro busta. Le voci di prima si
 * rifanno (in collezione per prime, poi dalle più care), gli altri prodotti restano al loro turno.
 */
export const CRITERIO_PACK = 4;
/**
 * Criterio delle stampe dei giochi CardTrader con una regola dei titoli nuova (28 dicembre 2026: «Super Alternate Art», gemelle
 * distinte dalle parole della versione, promo che si riconoscono solo dal nome della loro busta, stesso personaggio Lorcana con lo
 * stesso numero in due set; campo `nr` della regola, ebay-stampe.js). I prezzi di un'altra stampa scritti prima
 * si tolgono subito ([dropWrongPrints]) e le voci si rifanno per prime, le altre carte restano al loro turno.
 */
export const CRITERIO_STAMPE = 4;
/**
 * Criterio dei sigillati a cui eBay può dare il prezzo da solo (28 dicembre 2026, verifica dei sigillati; [p.sx]): quelli senza
 * tendenza Cardmarket, le carte giganti e le serie Lorcana per rarità. 44 mazzi e cofanetti valevano come una loro carta («Starter
 * Deck: Yugi (DIY)» 1,33 € su 59 inserzioni, minimo in vendita su Cardmarket 333 €). Le voci di prima si rifanno solo se hanno un
 * prezzo, e quelle fuori misura si tolgono subito (`dropImplausible`): gli altri prodotti restano al loro turno.
 */
export const CRITERIO_SEALED = 5;
/**
 * Criterio delle carte Pokémon con le gradate divise per versione (28 dicembre 2026): «Charizard PSA 9» della holo, della reverse e
 * della 1ª edizione stavano nello stesso secchio e l'app dava a tutte lo stesso prezzo. Accanto a "en|g:PSA 9" (tutte insieme, per le
 * app di prima) ora "en|g:PSA 9|r", "|1", "|s", "|st", "|pr" e "|n" (il titolo non dice nessuna versione); dove sono tutte "n" la
 * divisione non si scrive (EbayPrices.GRADE_CRITERION nell'app). Le voci di prima si rifanno subito solo se servono
 * ([gradesToSplit]), le altre al loro turno.
 */
export const CRITERIO_GRADATE = 5;
/** Carte con gradate da dividere da ricercare subito: da questo valore in su (o in collezione). */
const GRADED_REDO_EUR = 50;
/**
 * La divisione è **spenta** di partenza (29 dicembre 2026): si accende con EBAY_GRADATE_VERSIONE=1 (scripts/job-notte.sh) quando
 * l'utente l'approva, perché nelle prime notti costa circa 1.200 ricerche in più. Spenta: criteri, coda e secchi di prima. Va
 * accesa qualche notte prima di PriceFixes.ebayGradeVersion nell'app, che senza questi secchi non cambia nulla.
 */
const gradesByVersion = () => process.env.EBAY_GRADATE_VERSIONE === "1";
/** Carta Pokémon: solo per loro staff, prerelease, 1ª edizione, shadowless e reverse sono versioni della stessa carta nell'app. */
const splitsGrades = (p) => gradesByVersion() && p.kind === "card" && p.ct !== 1;
/** Criterio della ricerca di una carta Pokémon senza contare la divisione delle gradate. */
const cardCriterio = (p) => (p.ja ? CRITERIO_JA : CRITERIO);
/** La voce ha gradate mescolate e sa di altre versioni della carta: inserzioni non gradate di una reverse, 1ª edizione... */
export const gradesToSplit = (p, e) => splitsGrades(p) && (e?.c ?? 1) < CRITERIO_GRADATE &&
  Object.keys(e?.b ?? {}).some((k) => !isPlain(k)) && Object.keys(e.b).some((k) => isPlain(k) && !k.endsWith("|n"));

// Criterio 3 (20 novembre 2026): confronto per somiglianza (somiglianza.js) e titoli tradotti da eBay.it, per tutti i prodotti.
const criterioOf = (p) => (splitsGrades(p) ? CRITERIO_GRADATE : p.sx || p.al ? CRITERIO_SEALED : p.yg ? CRITERIO_YG : p.ja ? CRITERIO_JA : p.pk ? CRITERIO_PACK : p.pr?.nr || p.om ? CRITERIO_STAMPE : CRITERIO);
/** Carte Yu-Gi-Oh! col criterio di prima da ricercare subito: da questo valore in su (o in collezione). */
const YG_REDO_EUR = 5;

/** Lingua della regione nel numero Yu-Gi-Oh! ("EN", "E" = inglese; "IT", "I" = italiano...). */
const YG_REGION = { en: "en", e: "en", ae: "en", it: "it", i: "it", de: "de", g: "de", fr: "fr", f: "fr", sp: "es", s: "es", pt: "pt", p: "pt", jp: "ja", j: "ja", kr: "ko", k: "ko" };

/**
 * Il numero Yu-Gi-Oh! [number] ("LOB-005", come lo scrive il catalogo, senza regione) in un titolo eBay: anche con la regione
 * tra il trattino e le cifre ("LOB-EN005", "LOB-E005", "LDD-I003"), e lo spazio o niente al posto del trattino ("SDK 001").
 * null = non c'è; altrimenti { lang }: la lingua della regione (null senza regione, o con una che non si sa).
 */
export function yugiohNumberIn(title, number) {
  const m = String(number ?? "").trim().toLowerCase().match(/^([a-z0-9]+)-([a-z]*)0*(\d+)$/);
  if (!m) return null;
  const [, code, , digits] = m;
  const esc = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Separatori anche con gli spazi ("YAP1 - 001", "YAP1 002", "YAP1 JP001").
  const re = new RegExp(`(^|[^0-9a-z])${esc}\\s*-?\\s*([a-z]{0,2})0*${digits}([^0-9]|$)`, "i");
  const hit = String(title).toLowerCase().match(re);
  if (!hit) return null;
  return { lang: YG_REGION[hit[2]] ?? null };
}
/** Secchio delle inserzioni che non dicono la lingua. */
const NO_LANG = "xx";

const DAY_MS = 86_400_000;
const BUDGET = 3000;
/** Errori di fila (non di quota) dopo cui le ricerche della notte si fermano. */
export const MAX_ERRORS_IN_A_ROW = 20;
/** Giorni tra due aggiornamenti per fascia di valore (euro): dai prodotti più cari ai trascurabili. */
const TIERS = [[1000, 2], [200, 4], [50, 7], [20, 14], [5, 30], [1, 90], [0, 180]];
/** L'intervallo più lungo: una voce più vecchia di così di un prodotto che non è più nell'universo si toglie. */
const MAX_INTERVAL_DAYS = 180;

/** Intervallo di aggiornamento di un prodotto: per valore, la metà se qualcuno lo ha in collezione (almeno 2 giorni). */
export function intervalFor(value, owned) {
  const days = TIERS.find(([min]) => value >= min)?.[1] ?? 180;
  return owned ? Math.max(2, days / 2) : days;
}

/** Ricerche al giorno che servirebbero per tenere tutti i prodotti al loro ritmo (per il registro). */
export function dailyDemand(universe, owned) {
  // Le stampe con la stessa ricerca ne fanno una sola, al ritmo della più frequente.
  const by = new Map();
  for (const p of universe) {
    const k = searchKey(p);
    by.set(k, Math.min(by.get(k) ?? Infinity, intervalFor(p.value, owned.has(p.id))));
  }
  let sum = 0;
  for (const days of by.values()) sum += 1 / days;
  return Math.round(sum);
}

/** Prodotti con la stessa chiave si cercano una volta sola: le stampe dei giochi CardTrader con lo stesso nome e numero. */
export function searchKey(p) {
  return p.pr ? `q:${compact(p.name)}|${String(p.number).toLowerCase()}|${p.extra ?? ""}` : p.id;
}

/** Lingua dichiarata nel titolo. L'inglese per ultimo: "ITA" o "JAP" vincono su un "EN" messo per altro. */
const LANGS = [
  ["it", /\b(ita|italian[oa]?|italiano|ital)\b/],
  ["ja", /\b(jp|jap|japan|japanese|giappon\w*|jpn)\b/],
  ["de", /\b(deutsch|german|ger|tedesc\w)\b/],
  ["fr", /\b(fr|french|francese|francais|fra)\b/],
  ["es", /\b(esp|spanish|spagnol\w|espanol)\b/],
  ["pt", /\b(portugues\w*|portoghese|pt-?br)\b/],
  ["ko", /\b(korean|coreano|kor)\b/],
  ["zh", /\b(chinese|cinese|chn|s-?chinese|t-?chinese)\b/],
  ["en", /\b(eng|english|inglese|ingl|englisch|anglais|ingles)\b/],
];

/**
 * Lingua scritta nel titolo, null se non la dice. [text]: il titolo normalizzato (o la sua parte senza il nome del prodotto).
 * "EN" da solo vale inglese solo in maiuscolo in un titolo non tutto maiuscolo ("Holo EN 2016"; "Cielos en Evolución" no).
 */
export function titleLang(title, text = norm(title)) {
  const found = LANGS.find(([, re]) => re.test(text))?.[0];
  if (found) return found;
  return /\bEN\b/.test(title) && /[a-z]/.test(title) ? "en" : null;
}

/** Voto di una carta gradata nel titolo: "PSA 10", "BGS 9.5", "CGC 9"... */
const GRADE = /\b(psa|bgs|cgc|sgc|ace|tag)\s*-?\s*(10|9[.,]5|9|8[.,]5|8|7[.,]5|7|6[.,]5|6|5[.,]5|5|4|3|2|1)\b/;

/** Inserzioni da scartare sempre: lotti, falsi, oggetti diversi dalla carta. */
const EXCLUDE = /\b(lot|lotto|lots|bundle|proxy|custom|personalizzat[oae]|orica|replica|fake|falsa|playset|x[2-9]|[2-9]x|digital|online|code|codice|sticker|adesivo|poster|empty|vuota|binder|raccoglitore|choose|scegli|pick your|you pick|metal|metallo|gold card)\b/;

/** Carte giganti: fuori dai prezzi delle carte normali, le sole che valgono per le carte giganti (TCGplayer "Jumbo Cards"). */
const JUMBO = /\b(jumbo|oversized?|gigante|box topper)\b/;

/**
 * Ristampe che portano nome e numero della carta originale (Shining Charizard 107/105 di Celebrations). Dal 18 dicembre 2026
 * (decisione dell'utente, «Difetti eBay del job») anche i nomi italiani e la sigla della 30th Classic Collection (2026):
 * «Celebrazioni» (Celebrations), «Collezione Classica», «30C» («Shining Celebi Holofoil [30C - 106/105]»).
 */
const REPRINT = /\b(celebrations?|celebrazion[ei]|classic collection|collezione classica|30c|25th|anniversary|reprint|ristampa|rpr|cel25|trading card game classic)\b/;

/**
 * "30th", "30°", "30esimo" senza altre parole (18 dicembre 2026): nella misura del 17 dicembre «Pokémon Shining Celebi 106/105
 * Italiano Olografico 30th» (50 €), «Scizor ex 108/115 ITA, 30esimo anniversario» finivano nei prezzi delle carte originali
 * (Shining Celebi di Neo Destiny 1.000 €). Valgono solo per le carte che la 30th Classic Collection ristampa col loro numero
 * ([CLASSIC_30]): sulle altre i venditori li scrivono per farsi trovare («Mew ex 151/165 ITA … (2023) 30TH anniversario»,
 * «Pikachu ex 238/191 … SIR Holo Full Art 30th», carte vere). "30°" senza \b in fondo: dopo il simbolo non c'è un confine.
 */
const ANNIV_30 = /\b(30th|30esimo)\b|\b30\s*°|\b30\s+anniversar/;

/**
 * Carte ristampate dalla 30th Classic Collection (2026) col numero e il totale del set originale: [numero, totale o null, nome].
 * Stessa tabella di ReprintNumbers.kt dell'app (set `30th-c`); dove lì il totale manca (l'originale non è uno solo) qui ci sono
 * i set TCGdex degli originali ([CLASSIC_30_SETS]): col solo nome e numero erano segnate anche Gengar 094/165 di 151 (2023) e
 * Metagross δ 11/113 di Holon Phantoms (`compact` toglie la δ), che la Collezione Classica non ristampa.
 */
const CLASSIC_30 = [
  ["4", 102, "Charizard"], ["5", 109, "Delcatty"], ["11", null, "Metagross"], ["11", null, "Genesect EX"], ["18", 132, "Misty"],
  ["19", 109, "Dark Tyranitar"], ["25", 111, "Sneasel"], ["33", 181, "Pikachu & Zekrom GX"], ["41", 122, "Greninja BREAK"],
  ["43", 146, "Uxie"], ["47", 127, "Crobat G"], ["50", 185, "Raikou"], ["57", 111, "Buzzwole GX"], ["58", 102, "Pikachu"],
  ["69", 132, "Erika's Jigglypuff"], ["85", null, "Rayquaza EX"], ["89", 149, "Solgaleo GX"], ["94", null, "Gengar"],
  ["99", 102, "Darkrai & Cresselia LEGEND"], ["100", 102, "Darkrai & Cresselia LEGEND"], ["101", 101, "N"], ["106", null, "Palkia"],
  ["106", 160, "M Gardevoir EX"], ["106", 105, "Shining Celebi"], ["108", 115, "Scizor ex"], ["114", 264, "Mew VMAX"],
  ["123", 172, "Arceus VSTAR"], ["138", 202, "Zacian V"], ["149", 147, "Lugia"], ["203", 193, "Magikarp"],
];

/** Set TCGdex delle carte originali delle righe di [CLASSIC_30] senza totale (controllati su tcgdex-carte.json, 18 dicembre 2026). */
const CLASSIC_30_SETS = { "11|metagross": ["ex5", "ex8"], "11|genesectex": ["bw10"], "85|rayquazaex": ["bw6"], "94|gengar": ["hgss4"], "106|palkia": ["dp4"] };

/** La carta (nome, numero, totale del set, set TCGdex) è tra quelle ristampate dalla 30th Classic Collection. */
export function classic30(name, number, total, set = null) {
  const n = String(number ?? "").trim().replace(/^0+(?=\d)/, "");
  const c = compact(name);
  return CLASSIC_30.some(([num, tot, nm]) => num === n && compact(nm) === c && (tot != null ? tot === total : CLASSIC_30_SETS[`${num}|${c}`]?.includes(set) === true));
}

/**
 * Set dei 30 anni e dell'era Mega (2025-2026: "30th Celebration", "MEP Black Star Promos", me01...; giapponesi M1L, M2a, MF
 * "30th Celebration Premium Deck Set", M6a "30th Celebration"...): le parole di [REPRINT] ("30th", "Celebration",
 * "Anniversary") sono del loro set e non dicono una ristampa (nessuna ristampa delle loro carte esiste). Elenco dei set
 * controllato sugli elenchi TCGdex inglese e giapponese il 18 dicembre 2026: nessun set più vecchio comincia così.
 */
const RECENT_SET = /^(30th$|me)/;
const RECENT_SET_JA = /^M/;

/**
 * Accessori venduti col nome e il numero della carta, non la carta (18 dicembre 2026, decisione dell'utente «Difetti eBay del
 * job»; titoli veri della misura del 17 dicembre, quasi tutti senza lingua e fino a 40-70 €, sopra il valore di tante carte):
 * custodie e vetrine "extended art" ("Custodia con Artwork Esteso per Carte Pokémon", "Extended Art Display Case", "Opera
 * d'arte estesa Gradeguardian per Psa / Cgc"), inserti ("Inserto artistico … (senza scheda)", "Art Binder Insert 3x3"),
 * adesivi "skin" per carte di credito e slab, portachiavi, carte "fan art", stampe A4, cornici col cartoncino. Solo parole che
 * da sole dicono l'accessorio: "custodia", "case", "frame", "toploader" e "sleeve" restano, perché le carte vere si vendono
 * spesso "in custodia protettiva", "PSA 9 W Custodia", "Double Sleeved", "sleeve+toploader". "Da vetrina" e "in vetrina" =
 * come è conservata, non la vetrina ([KEPT_IN_DISPLAY]); "no card creases" = senza pieghe. Nella stessa misura anche coperte
 * col disegno della carta ("Coperta 50x60", [BLANKET_IT]: "coperta da toploader" è la carta) e le lotterie
 * ("POKELOTTERIA", "1 su 100 MISTERO a UMBREON EX", "Mystery Box"): "mystery"/"mistero" solo in queste frasi, perché da soli
 * sono nei nomi delle carte ("Mystery of the Fossils", "Mystery Dungeon", "The Agent of Mystery"); niente "lampada",
 * "cuscino", "tazza" (nomi di carte Lorcana e Yu-Gi-Oh! tradotti: "Jafar - Lamp Thief"). Solo per le carte: per i sigillati
 * display, sleeve e playmat possono essere il prodotto.
 */
const ACCESSORY = /\b(skin|keychain|key\s?ring|portachiavi|porta\s?chiavi|fan\s?-?art|fanart|playtest|novelty|gradeguardian|espositor[ei]|insert[oi]?|inserts|vetrin[ae]|display\s+(case|card|frame|mount|corner|stand)|(card|art|acrylic|framed|graded|ungraded)\s+display|scheda\s+display|art\s+print|print\s+a4|a4\s+print|no\s+card(?!s?\s+(creas\w*|damage\w*|bend\w*|bent|scratch\w*|wear\w*|whitening|dents?|marks?|issues?|flaws?))|without\s+(the\s+)?card|card\s+not\s+included|senza\s+(la\s+)?(carta|scheda)|carta\s+non\s+inclusa|blanket|peluche|pokelotteria|lotteri[ae]|lottery|raffle|sorteggio|mystery\s+(box|pack|bag|pull)s?|(box|busta|buste|scatola|pacchetto)\s+(mister[oi]|mystery)|mister[oi]\s+box|\d+\s+su\s+\d+\s+mister\w*)\b/;
/**
 * Come è conservata la carta, non un accessorio (revisione della 0.9.267, rilievo 22): "da vetrina" (condizioni perfette),
 * "in vetrina" ("conservata in vetrina", "sempre tenuta in vetrina", "in una vetrina", "nella vetrina", "in teca/vetrina"),
 * "kept/stored in (a) display (case)". Tolte dal titolo
 * prima di [ACCESSORY]; "Vetrina" da sola ("Lugia V 186/195 - Vetrina") resta un accessorio.
 */
const KEPT_IN_DISPLAY = /\b(da|in|nella|dalla)\s+(una\s+|la\s+)?(teca\s*(\/|o|e)\s*)?vetrina\b|\b(kept|stored)\s+in\s+(a\s+|the\s+)?display(\s+case)?\b/g;
/**
 * La coperta col disegno della carta ("Coperta Peluche Morbida Calda 50x60"): "coperta" da sola è anche "coperta da toploader"
 * (la carta coperta, protetta), quindi vale solo con una parola da coperta o le misure (rilievo 22 della revisione).
 */
const BLANKET_IT = /\bcopert[ae]\b/;
const BLANKET_WITH = /\b(pile|plaid|flanella|morbid[ao]|cald[ao]|divano|letto|\d{2,3}\s?x\s?\d{2,3}|\d{2,3}\s?cm)\b/;
/**
 * Carte "gold foil" / "lamina d'oro" (Pokémon): riproduzioni dorate, non la carta ("Umbreon VMAX 215/203 GOLD FOIL da
 * collezione" 57 €, "Gengar VMAX Gold Foil 271/264"). Solo per le carte Pokémon ([stamps]): negli altri giochi non provato.
 */
const GOLD_FOIL = /\b(gold\s+foil|lamina\s+d.?oro|foil\s+oro)\b/;
/** "Custodia con Artwork Esteso", "custodia artistica estesa", "Estensione Esposizione Arte": esteso insieme ad arte/custodia. */
const EXTENDED_IT = /\b(estes[oaie]|estensione)\b/;
const EXTENDED_WITH = /\b(arte|art|artwork|artistic[oaie]|opera|opere|custodi[ae]|vetrin[ae]|insert[oi]|espositor[ei]|cornic[ei]|protezione|acrilic[oa]|porta-?card)\b/;
/** "Extended Art Display Case", "Extended Artwork". Non per le stampe "Extended Art" di Yu-Gi-Oh! e One Piece ([ext]). */
const EXTENDED = /\bextended\s+(\w+\s+)?art\w*/;
/**
 * Parole del nome della carta come le scrive eBay.it tradotte: "Puzzle Insert" di Lorcana = "Inserto Puzzle", "Webby
 * Vanderquack - Mystery Enthusiast" = "Appassionata di misteri".
 */
const OWN_ALIASES = { insert: ["inserto", "inserti", "inserts"], mystery: ["mistero", "misteri", "mysteries"] };

/**
 * L'inserzione vende un accessorio della carta. Le parole proprie della carta ([own]: nome, parole del set della ricerca,
 * "Lore Insert" di Lorcana, "Mystery of the Fossils" dei set giapponesi di Fossil) non contano, anche tradotte
 * ([OWN_ALIASES]). [ext]: la stampa è una "Extended Art" (Yu-Gi-Oh!, One Piece): lì "extended art" / "arte estesa" sono la
 * carta stessa.
 */
export function isAccessory(title, own = "", ext = false) {
  const mine = new Set(norm(own).split(/[^a-z0-9]+/).filter(Boolean));
  for (const w of [...mine]) for (const a of OWN_ALIASES[w] ?? []) mine.add(a);
  const t = norm(title).replace(KEPT_IN_DISPLAY, " ").split(/\s+/).filter((w) => !mine.has(w.replace(/[^a-z0-9]/g, ""))).join(" ");
  return ACCESSORY.test(t) || (BLANKET_IT.test(t) && BLANKET_WITH.test(t)) || (!ext && (EXTENDED.test(t) || (EXTENDED_IT.test(t) && EXTENDED_WITH.test(t))));
}

/**
 * Parole dell'anniversario che le carte dei set dei 30 anni e dell'era Mega ([annivOk]) possono avere nel titolo: le altre
 * parole di [REPRINT] ("reprint", "ristampa", "classic collection", "30C") restano fuori anche per loro.
 */
const ANNIV_WORDS = /\b(celebrations?|celebrazion[ei]|25th|anniversary)\b/g;

/** La carta è di un set dei 30 anni o dell'era Mega ([RECENT_SET]): [set] di TCGdex, [ja] per il catalogo giapponese. */
export const recentSet = (set, ja = false) => (ja ? RECENT_SET_JA : RECENT_SET).test(String(set ?? ""));

/**
 * Copie dichiarate rovinate: fuori dai prezzi delle non gradate (la stima vale per una carta in buone condizioni). Prima si
 * toglie l'usura negata ("no card scratches", "senza pieghe", [withoutNegatedWear] di topps-regole.js, la stessa delle Topps).
 */
const WORN = /\b(played|lp|mp|hp|light play|heavy play|damaged|dmg|poor|giocata|rovinat\w|danneggiat\w|crease|creased|piega|bent|scratch\w*|graffi\w*|worn|usurat\w)\b/;

/**
 * Il secchio di un'inserzione: "lingua|variante" (n = normale/holo, r = reverse, 1 = 1ª edizione, s = shadowless,
 * st = staff, pr = prerelease) o "lingua|g:PSA 10" per le gradate; null se l'inserzione va scartata. La lingua è quella
 * scritta nel titolo; se non c'è, [plain]: "xx" (non si sa) o la lingua del prodotto quando chi non la dice vende quella.
 */
export function bucketOf(title, { reprintOk = false, annivOk = false, jumbo = false, plain = NO_LANG, stamps = true, region = null, name = "", ext = false, classic = false } = {}) {
  const t = norm(title);
  if (EXCLUDE.test(t)) return null;
  if (JUMBO.test(t) !== jumbo) return null;
  if (!reprintOk && REPRINT.test(annivOk ? t.replace(ANNIV_WORDS, " ") : t)) return null;
  if (!reprintOk && classic && ANNIV_30.test(t)) return null;
  // Prima del voto: "Opera d'arte estesa per PSA 10" è un accessorio, non una PSA 10.
  if (isAccessory(title, name, ext) || (stamps && GOLD_FOIL.test(t))) return null;
  // Yu-Gi-Oh!: la regione nel numero ([region], "LOB-EN005" = inglese) vale più delle parole del titolo, che spesso descrivono
  // in italiano una carta inglese ("Mago Oscuro LOB-EN005 ... inglese mondiale").
  const lang = region ?? titleLang(title, t) ?? plain;
  const g = t.match(GRADE);
  // "BGS 9,5" con la virgola (inserzioni italiane) = "BGS 9.5".
  if (g) return `${lang}|g:${g[1].toUpperCase()} ${g[2].replace(",", ".")}`;
  if (/\b(graded|gradata|gradate|slab)\b/.test(t)) return null; // gradata senza voto leggibile
  if (WORN.test(withoutNegatedWear(t))) return null;
  return `${lang}|${versionOf(title, stamps)}`;
}

/**
 * La versione della carta detta dal titolo: st = staff, pr = prerelease, 1 = 1ª edizione, s = shadowless, r = reverse, n =
 * nessuna (normale o holo). Staff, prerelease, shadowless e reverse sono varianti delle carte Pokémon; negli altri giochi
 * ([stamps] falso) le stampe sono carte a sé del catalogo, e resta solo la 1ª edizione (Yu-Gi-Oh!).
 */
export function versionOf(title, stamps = true) {
  const t = norm(title);
  const c = compact(title);
  if (stamps && /\bstaff\b/.test(t)) return "st";
  if (stamps && /\bpre-?release\b/.test(t)) return "pr";
  if (VARIANT_WORDS.firstEdition.some((w) => c.includes(compact(w)))) return "1";
  if (stamps && /\bshadowless\b/.test(t)) return "s";
  if (stamps && VARIANT_WORDS.reverse.some((w) => c.includes(compact(w)))) return "r";
  return "n";
}

/**
 * Inserzioni di un pezzo del sigillato, non del prodotto intero (8 novembre 2026: per il Japan Post Stamp Box passavano scatole
 * vuote, "solo foglio francobolli", "senza carte promo", custodie e le singole carte promo, e la stima eBay era 77,50 € contro i
 * 2.400 € del box): "solo", "senza", "vuota", "custodia", "cartoline", "tappeto"... se non sono nel nome del prodotto.
 */
const SEALED_PART = /\b(only|solo|soltanto|nur|seulement|uniquement|without|senza|ohne|sans|no promos?|no cards?|no stamps?|not included|non inclus[oa]|nicht enthalten|excluded|esclus[oie]|leer|vide|vuot[oaie]|empty|case for|custodia|protector|protettore|acrylic|acrilico|replacement|post ?cards?|cartolin[ae]|rug|tappeto|playmat)\b/;

/** Numero di una carta nel titolo ("227/S-P", "4/102", "016/128"): è una carta del prodotto, non il sigillato. */
const CARD_NUMBER = /\b\d{1,3}\s*\/\s*(\d{1,3}|[a-z]{1,4}-?p)\b/;

/**
 * Altre cose che nel titolo di un sigillato dicono che non lo è (20 novembre 2026, venute fuori col confronto per somiglianza,
 * titoli veri di eBay.it): una carta gradata del prodotto anche senza il voto attaccato ("Mewtwo SVP 052 CGC Gem Mint 10 ... 151
 * collezione ultra premium"), il numero di una promo ("SVP 052", "#053"), una confezione aperta, usata o rovinata ("APERTO QUASI
 * COMPLETO - USATO", "CIB APERTO").
 */
const SEALED_NOT = /\b(psa|cgc|bgs|beckett|sgc|tag|ace|gem ?mint|pristine|svp\s*\d{2,3}|aperto|aperta|aperti|opened|usato|usata|usati|used|incomplet[oaie]|incomplete|danneggiat[oaie]|damaged|cib)\b|#\s?\d{2,3}\b/;

/**
 * Codice di una carta sola nel titolo di un sigillato: "SD15-JP012", "DIY-P001", "LOB-001", "OP05-119" (non "OP-09", il set).
 * Conta solo per i prodotti con [p.nc] ([noCardCode]): i set promozionali e le raccolte di carte lo scrivono anche nei titoli
 * giusti («Yu-Gi-Oh! World Championship 2026 Promo Foil JP 2 Cards RD/WC06-JP002» è il «2026 World Championship Promo Set»).
 */
const CARD_CODE = /\b[a-z]{1,4}\d{0,3}-(?:[a-z]{1,2})?\d{3}\b/;

/** Parole da carta singola: contano solo per i sigillati senza tendenza, dove il prezzo non ha altro con cui confrontarsi. */
const SINGLE_CARD = /\b(near mint|nm|lightly played|light played|(ultra|super|secret|ultimate|starlight|gold|holo) (rare|rara)|(rara|rare) (ultra|super|segreta|secret)|common|comune|non comune|uncommon|commune|carta singola|single card|carte singole|singles)\b/;

/**
 * Una serie intera di carte: "set completo", "complete Legendary set", "full set", "master set", "tutte le 18", "72 carte". Mai
 * "full" da solo: «Elsa Enchanted Full Art» è una carta (secondo giro del 28 dicembre 2026).
 */
const WHOLE_SET = /\b(set|serie|series|collezione|collection|raccolta)\b(\W+\w+){0,3}?\W+(complet[oaei]?|inter[oa])\b|\b(complet[oaei]?|inter[oa]|full(?!\W*-?\W*art\b))\W+(\w+\W+){0,3}?(set|serie|series|collezione|collection|raccolta)\b|\bmaster\W?set\b|\b(all|tutt[ei])\W+((le|gli|the)\W+)?\d{1,3}\b|\b\d{2,3} (carte|cards|karten)\b/;

/** Serie Lorcana di una rarità («Hyperia City: Legendary Set») o intera («… Full Set»). */
const RARITY_SET = /^(.+): (Common|Uncommon|Rare|Super Rare|Legendary|Epic|Enchanted|Iconic|Full) Set$/;

/** Sotto questa parte della tendenza Cardmarket un'inserzione di sigillato è un pezzo o un'altra cosa. */
const SEALED_MIN_SHARE = 0.4;

/**
 * Il secchio di un'inserzione di un sigillato [p]: la lingua scritta nel titolo o, se non c'è, quella del prodotto ([p.lang]: i
 * titoli dei prodotti giapponesi spesso non la dicono; [p.plain]: giochi senza prodotti in italiano), altrimenti "xx"; sempre
 * "n"; null per i pezzi, le carte singole, le gradate e i prezzi troppo bassi.
 */
export function sealedBucket(title, price, p) {
  const t = norm(title);
  // Le parole del nome del prodotto non contano ("Booster Bundle", "Empty Tin"...).
  const own = new Set(norm(p.name ?? "").split(/[^a-z0-9]+/).filter(Boolean));
  const rest = t.split(/\s+/).filter((w) => !own.has(w.replace(/[^a-z0-9]/g, ""))).join(" ");
  if (EXCLUDE.test(rest) || SEALED_PART.test(rest) || CARD_NUMBER.test(rest) || SEALED_NOT.test(rest.replace(/\b(mai|non|never|not)\s+(aperto|aperta|aperti|opened|usato|usata|used)\b|\bunopened\b/g, " "))) return null;
  // Due prodotti nella stessa inserzione: la parola del tipo di confezione ripetuta ("151 Collezione Ultra Premium e Terapagos
  // ex Collezione Ultra Premium").
  if (/\b(collezione|collection|box|deck|mazzo|tin|bundle)\b.*\b(e|and|\+)\b.*\b\1\b/.test(t)) return null;
  if (GRADE.test(t) || /\b(graded|gradata|gradate|slab)\b/.test(t)) return null;
  if (p.value > 0 && price < SEALED_MIN_SHARE * p.value) return null;
  if (p.nc && CARD_CODE.test(rest)) return null;
  // Carta venduta tra i sigillati: il nome è solo «Mewtwo», quindi vale il titolo che dice gigante; per le altre (metallo,
  // stampate su altro) niente nel nome le distingue dalla carta normale.
  if (p.j === 0 || (p.j === 1 && !JUMBO.test(rest))) return null;
  if (p.rs && !WHOLE_SET.test(t)) return null;
  if (!(p.value > 0) && SINGLE_CARD.test(rest)) return null;
  // Box di buste e buste: ognuno solo i titoli della sua confezione (1 dicembre 2026, punto 13a delle incongruenze).
  if (p.pk && !packKindOk(title, price, p)) return null;
  // La lingua scritta nel titolo vince ("Korean", "Chinese": il 151 coreano non è quello giapponese); senza, quella del prodotto.
  // (Sul titolo senza le parole del nome: "Japan Post Stamp Box Korean" è coreano, non giapponese.)
  const lang = titleLang(title, rest) ?? p.lang ?? p.plain ?? NO_LANG;
  return `${lang}|n`;
}

/*
 * Box di buste e buste (1 dicembre 2026, punto 13a delle incongruenze dei prezzi del 30 novembre, approvato dall'utente: "Sì,
 * segui i consigli"). 17 box valevano meno di UNA loro busta e in molte coppie box e busta avevano lo stesso prezzo eBay dalle
 * stesse inserzioni: la ricerca "Aura Seeker Booster" trova soprattutto box ("Aura Seeker Booster Box M7"), e la parola
 * "Booster" del nome della busta si ritrova in ogni titolo di box; la ricerca "Expansion Pack Booster Box" trovava buste, carte
 * e scatole di altri giochi (Cranium, Dragon Dice, Black Butler). Titoli veri di eBay.it del 1 dicembre 2026 nei test.
 * Il tipo si decide dal catalogo (categoria Cardmarket "display"/"booster", `packKindOf`), non dal nome: "Booster" sta anche
 * nel nome dei box.
 */

/** Parole che dicono un box, una scatola, un display o una cassa, anche come le traduce eBay.it e nelle altre lingue. */
const BOX_SAYS = /\b(box|boxes|display|displays|scatola|scatole|caja|cajas|boite|boites|case|cases|cassa|casse|caisse|kiste|schachtel|karton|cartone)\b/;
/** Altre confezioni che non sono una busta: bundle, ETB, tin, blister. */
const OTHER_PACKAGING = /\b(bundle|bundles|etb|elite trainer|tin|tins|blister|blisters|collection box)\b/;
/** Una cassa di box: nel titolo di un box vuol dire più box insieme. */
const CASE_SAYS = /\b(case|cases|cassa|casse|caisse|kiste)\b/;
/** Parole delle buste dopo un numero ("36 buste", "30 packs", "(30Pack)", "24 confezioni", "30 pz"). */
const PACK_WORD = "(?:buste|bustine|busta|bustina|pacchetti|pacchetto|confezioni|packs|pack|boosters|booster|sobres|paquets|pezzi|pz|pcs)";
const PACK_COUNT = new RegExp(`(?:^|[^0-9a-z])(\\d{1,3})\\s*(?:x\\s*)?${PACK_WORD}(?![a-z])`, "g");
/** "Confezione 10 … Booster Pack", "confezione da 30": tante buste in vendita insieme. */
const PACKAGE_OF = /\bconfezion[ei]\s+(?:da\s+)?(\d{1,3})\b/g;
/** Moltiplicatori "10X", "x10" (non seguiti da una parola delle buste: "x30 buste" è il numero di buste del box). */
const MULTIPLIER = /(?:^|[^0-9a-z])(?:(\d{1,3})\s*x|x\s*(\d{1,3}))(?![0-9a-z])/g;
/** Box più d'uno: "10 box", "8 scatole", "[10 BOX]", "One Case(20 boxes)". */
const BOX_COUNT = /(?:^|[^0-9a-z])(\d{1,3})\s*(?:x\s*)?(?:box|boxes|scatole|scatola|display|displays|booster box|booster boxes)\b/g;
/** Una busta sola nel titolo di un box: "busta singola", "single pack", "1 busta", "Booster Pack from Booster Box", "sfusa". */
const SINGLE_PACK = /\b(busta|bustina|pacchetto|sobre|pack|booster)\s+(singol[ao]|single|sfus[ao])\b|\bsingle\s+(booster\s+)?(pack|busta)\b|\b(1|one|una|un)\s*x?\s*(busta|bustina|pacchetto|booster pack|pack|sobre)\b|\bx\s*1\s+(busta|bustina|booster pack|pack)\b|\b(loose|sfus[aeio])\b/;
/** "Da un box": una busta presa da un box ("Booster Pack from Booster Box", "busta dal display"). */
const FROM_BOX = /\b(fresh\s+)?(from|dal|dalla|dallo|da|out of|tolt[ao] da|pres[ao] da)\s+(a\s+|the\s+|un\s+|uno\s+)?(booster\s+)?(box|display|case)\b/g;
/** Un box vale almeno 4 buste (40% di un box da 10, il più piccolo: i box giapponesi "high class"). */
const BOX_MIN_PACKS = 4;
/** Una busta non costa più di metà del suo box. */
const PACK_MAX_SHARE = 0.5;

/** I numeri dei gruppi di cattura di [re] trovati in [t] (con [filter] sul resto del testo dopo la corrispondenza). */
function numbersIn(re, t, filter = () => true) {
  const out = [];
  for (const m of t.matchAll(re)) {
    const n = Number(m[1] ?? m[2]);
    if (Number.isFinite(n) && filter(t.slice(m.index + m[0].length))) out.push(n);
  }
  return out;
}

/**
 * Tipo di confezione di un sigillato per le regole dei titoli: "box" (box di buste, display, mezzo box "(18 Boosters)"), "case"
 * (cassa di box o di buste), "pack" (busta), null per gli altri (ETB, tin, mazzi, collezioni, blister, bundle). Dal tipo del
 * catalogo ([t], categoria Cardmarket) e da `productKind` sul nome intero: nella categoria "display" stanno anche i Booster Bundle
 * e le cornici ("Display Frame"), nella "booster" le "Box Promotion Booster" (che sono buste: `productKind` = "booster").
 */
export function packKindOf(t, name) {
  const kind = productKind(name);
  // Un display di bundle o di mini tin ("Booster Bundle Display", "Mini Tin Display") non è un box di buste: nessuna regola.
  if (/\b(bundle|tins?|blister|decks?|frame)\b/i.test(String(name))) return null;
  if (t === "display" && kind === "box") return /\bcase\b/i.test(String(name)) ? "case" : "box";
  if (t === "booster" && kind === "booster") return "pack";
  return null;
}

/**
 * Il titolo [title] (prezzo [price]) vale per un box o una busta [p] (p.pk = packKindOf; p.sib = tendenza Cardmarket affidabile
 * della busta del box o del box della busta; p.extra assente = Pokémon). Le parole del nome del prodotto stesso non contano per
 * scartare ("Box Promotion Booster" è una busta col box nel nome).
 */
export function packKindOk(title, price, p) {
  const t = norm(title);
  const own = new Set(words(p.name ?? ""));
  const rest = words(title).filter((w) => !own.has(w)).join(" ");
  // Un box o una busta Pokémon deve dire Pokémon: con i nomi generici ("Expansion Pack Booster Box", "Black Collection Booster
  // Box") passavano le scatole di Cranium, Dragon Dice e Black Butler.
  // Anche scritto storpiato dai venditori ("Poke-mon", "Pokèmo").
  // Anche in giapponese ("ポケモンカード", "ポケカ") o con la sigla del gioco ("PTCG", "Pokeca").
  if (!p.extra && !/poke-?mo|pokeca|\bptcg\b/.test(t) && !/ポケモン|ポケカ/.test(String(title))) return false;
  if (p.pk === "pack") {
    // Una busta presa da un box resta una busta ("Booster Pack from Booster Box").
    const r = rest.replace(FROM_BOX, " ");
    if (BOX_SAYS.test(r) || OTHER_PACKAGING.test(r)) return false;
    // Più buste insieme: "Confezione 10 … Booster Pack", "36 buste", "x10".
    if (numbersIn(PACK_COUNT, r).some((n) => n >= 2) || numbersIn(PACKAGE_OF, r).some((n) => n >= 2)) return false;
    if (numbersIn(MULTIPLIER, r).some((n) => n >= 2)) return false;
    if (p.sib > 0 && price > PACK_MAX_SHARE * p.sib) return false;
    return true;
  }
  // Box e casse: il titolo dice box/display/scatola/cassa o un numero di buste da box ("Display 30 booster", "36 buste").
  const packs = numbersIn(PACK_COUNT, t);
  if (!BOX_SAYS.test(t) && !packs.some((n) => n >= 10)) return false;
  // Una busta sola: "busta singola", "1 busta", "Booster Pack from Booster Box" (detto del box: "from box").
  const fromBox = [...t.matchAll(FROM_BOX)].length > 0;
  if (SINGLE_PACK.test(t) || fromBox) return false;
  if (p.pk === "box") {
    // Più box insieme o una cassa ("10X … Booster Box", "[10 BOX]", "8 scatole", "One Case (20 boxes)").
    if (CASE_SAYS.test(rest)) return false;
    // I numeri del nome stesso non contano ("Gem Pack Vol 7 Booster Box", "151 Booster Box").
    if (numbersIn(BOX_COUNT, t).some((n) => n >= 2 && !own.has(String(n)))) return false;
    const packAfter = new RegExp(`^\\s*${PACK_WORD}(?![a-z])`);
    if (numbersIn(MULTIPLIER, t, (after) => !packAfter.test(after)).some((n) => n >= 2 && !own.has(String(n)))) return false;
    if (p.sib > 0 && price < BOX_MIN_PACKS * p.sib) return false;
  }
  return true;
}

/**
 * Il prezzo del "fratello" di ogni box e di ogni busta di un catalogo di sigillati [products] (righe del catalogo: id, n, t, l,
 * cm): per "X Booster Box" la tendenza di "X Booster" della stessa lingua, e viceversa (come `boxBelowBooster` di sealed.js: nomi
 * senza parentesi, un solo prodotto per nome). Solo una tendenza vicina al suo minimo in vendita (tra metà e il doppio): le
 * tendenze sbagliate ci sono («MEGA Dream ex Booster» 54,10 € col minimo a 4,99 €). Restituisce id -> tendenza del fratello.
 */
export function packSiblings(products) {
  const base = (p, suffix) => {
    if (/[()[\]]/.test(p.n)) return null;
    const m = String(p.n).match(new RegExp(`^(.*\\S)\\s+${suffix}$`, "i"));
    return m ? `${p.l ?? ""}|${sealedKey(m[1])}` : null;
  };
  const near = (p) => p.cm?.trend > 0 && p.cm?.low > 0 && p.cm.low >= p.cm.trend / 2 && p.cm.low <= 2 * p.cm.trend;
  const one = (pairs) => {
    const m = new Map();
    for (const [k, p] of pairs) if (k) m.set(k, m.has(k) ? null : p);
    return m;
  };
  const boxes = one(products.filter((p) => p.t === "display").map((p) => [base(p, "Booster Box"), p]));
  const packs = one(products.filter((p) => p.t === "booster").map((p) => [base(p, "Booster"), p]));
  const out = new Map();
  for (const [k, box] of boxes) {
    const pack = packs.get(k);
    if (!box || !pack) continue;
    if (near(pack)) out.set(box.id, pack.cm.trend);
    if (near(box)) out.set(pack.id, box.cm.trend);
  }
  return out;
}

/*
 * Misura plausibile di un sigillato SENZA tendenza Cardmarket (28 dicembre 2026). È solo un controllo: scarta inserzioni, non dà mai
 * un prezzo. Soglie misurate sui 10.701 sigillati di quel giorno.
 */

/**
 * Riferimento migliore: il prezzo di mercato TCGplayer (vendite) dello stesso prodotto ([p.tp]). Su 2.699 prezzi eBay di sigillati
 * collegati, eBay sta sotto 0,28 volte in 2 casi su 100 e sopra 5,3 in altri 2. Quando c'è, conta solo lui: il minimo Cardmarket
 * di un prodotto che non si vende è spesso la richiesta di uno solo («Portfolio Bundle» di Lorcana: minimo 199 €, mercato
 * TCGplayer 52 €, 17 inserzioni eBay a 55,56 €).
 */
const MARKET_MIN = 0.3;
const MARKET_MAX = 5;
/**
 * Col solo minimo Cardmarket si scarta solo l'evidente. Sui 21 sigillati senza tendenza che hanno il prezzo TCGplayer, il mercato
 * sta a 0,23-12,5 volte il minimo (con la tendenza, 2.334 prodotti: 0,50 in 1 caso su 100); metà del più basso, perché anche
 * un prezzo eBay giusto può stare a metà del mercato. (La soglia di prima, 0,3, era misurata sui prodotti con la tendenza.)
 */
const LOW_SHARE = 0.1;
/**
 * Due indizi insieme: più economico del [KIND_SHARE_WITH_LOW] dei prodotti dello stesso tipo **e** sotto questa parte del minimo in
 * vendita («Structure Deck: Machiners Command» 5,66 €, minimo 30 €: è il prezzo delle sue carte). Uno solo non basta.
 */
const KIND_LOW_SHARE = 0.3;
const KIND_SHARE_WITH_LOW = 0.05;
/**
 * Minimo che non dice quasi niente: segnaposto (cifra tonda delle migliaia o un euro sotto; la tendenza può stare a 1/40, 5 casi
 * su 100) e monete (501 con la tendenza, mediana 3,29 €: la richiesta di 40 o 75 € per una sola è comune).
 */
const PLACEHOLDER_SHARE = 0.02;
/** Una busta non vale oltre tante volte il suo minimo in vendita: su 1.841 buste la tendenza lo supera di 8 volte in 1 caso su 100. */
const PACK_MAX_LOW = 10;
/** Un prezzo eBay vicino al minimo in vendita è confermato: busta e box fratelli non lo smentiscono entro queste misure. */
const NEAR_LOW_MIN = 0.5;
const NEAR_LOW_MAX = 3;
/** Carte vendute tra i sigillati: prezzo di prima da togliere subito oltre tante volte la tendenza o il minimo Cardmarket. */
const CARD_MAX = 5;
/** Il due per cento più economico dei prodotti dello stesso tipo, da questo numero di prodotti con la tendenza in su. */
const KIND_SHARE = 0.02;
const KIND_MIN_SAMPLE = 100;
/** Una carta gigante cercata senza dire «jumbo» (fino al 28 dicembre 2026) prendeva la carta normale: sotto questa parte non è lei. */
const CARD_MIN = 0.3;
/** Una serie Lorcana vale almeno questa parte della somma delle sue carte (delle serie con la tendenza stanno sotto in 3: due di comuni da 2 € e una tendenza sballata)... */
const SET_SHARE = 0.25;
/** ...e questa della sua carta più cara, il cui prezzo è anch'esso una stima (la richiesta più bassa può essere sotto). */
const SET_TOP_CARD = 0.7;

/** Inserzioni che non bastano a fare il prezzo di un'edizione asiatica cercata finora come inglese ([dropImplausible]). */
const FEW_LISTINGS = 2;

/** Minimo "per non vendere": 5.999 €, 2.999,99 €, 10.000 € (come `Sealed.placeholderLow` dell'app). */
const placeholderLow = (low) => low >= 999 && (low % 1000 < 0.005 || low % 1000 >= 999);

const outOfRange = (price, p) => p.kind === "sealed" && ((p.lo > 0 && price < p.lo) || (p.hi > 0 && price > p.hi));

/**
 * Per ogni sigillato senza tendenza di un catalogo ([data]) il prezzo minimo e massimo plausibile: id -> { lo, hi }. Dal mercato
 * TCGplayer dello stesso prodotto ([market]: prodotto -> euro) quando c'è; altrimenti dal minimo in vendita su Cardmarket; per i box
 * da 4 buste dello stesso nome e lingua, per le buste metà del box; dal tipo di prodotto (il più basso due per cento delle
 * tendenze, cinque se c'è anche un minimo in vendita); per le serie Lorcana dalle carte di quella rarità ([cards]: il catalogo delle carte).
 */
export function plausibleRange(data, cards = null, market = () => null) {
  const products = data?.p ?? [];
  const kindKey = (p) => `${p.t}|${productKind(p.n)}`;
  const trends = new Map();
  const family = new Map();
  const familyKey = (p) => `${p.l ?? ""}|${sealedKey(String(p.n).replace(/\s*[[(].*$/, "").replace(/\s+(sleeved\s+)?booster(\s+box)?$/i, ""))}`;
  for (const p of products) {
    if (!(p.cm?.trend > 0)) continue;
    if (p.e >= 0 && p.t !== "object" && p.j == null && !/\bempty\b/i.test(p.n)) {
      // Per tipo e confezione ("deck|theme deck") e, dove i prodotti sono pochi, per il solo tipo ("deck").
      for (const k of [kindKey(p), p.t]) trends.set(k, [...(trends.get(k) ?? []), p.cm.trend]);
    }
    const pk = packKindOf(p.t, p.n);
    if (pk !== "box" && pk !== "pack") continue;
    const f = family.get(familyKey(p)) ?? { box: [], pack: [] };
    // Della busta il più basso fra tendenza e minimo: una tendenza gonfiata non deve alzare il minimo del box.
    f[pk].push(pk === "pack" && p.cm.low > 0 ? Math.min(p.cm.trend, p.cm.low) : p.cm.trend);
    family.set(familyKey(p), f);
  }
  const floors = (share) => new Map([...trends].filter(([, v]) => v.length >= KIND_MIN_SAMPLE).map(([k, v]) => [k, v.sort((a, b) => a - b)[Math.floor(share * v.length)]]));
  const kindFloor = floors(KIND_SHARE);
  const kindFloorWithLow = floors(KIND_SHARE_WITH_LOW);
  const setId = new Map((cards?.sets ?? []).map((x) => [x.name, x.id]));
  const out = new Map();
  for (const p of products) {
    if (p.cm?.trend > 0 || p.t === "object") continue;
    const lo = [];
    const hi = [];
    const sold = market(p);
    if (sold > 0) {
      out.set(p.id, { lo: Math.round(MARKET_MIN * sold * 100) / 100, hi: Math.round(MARKET_MAX * sold * 100) / 100 });
      continue;
    }
    const low = p.cm?.low > 0 ? p.cm.low : 0;
    const vague = placeholderLow(low) || /\bcoin\b/i.test(p.n);
    const pk = packKindOf(p.t, p.n);
    if (low) lo.push((vague ? PLACEHOLDER_SHARE : LOW_SHARE) * low);
    if (low && pk === "pack" && !vague) hi.push(PACK_MAX_LOW * low);
    const f = family.get(familyKey(p));
    const nearLow = (x, side) => (low && !vague ? side(x) : x);
    if (pk === "box" && f?.pack.length) lo.push(nearLow(BOX_MIN_PACKS * Math.min(...f.pack), (x) => Math.min(x, NEAR_LOW_MIN * low)));
    if (pk === "pack" && f?.box.length) hi.push(nearLow(PACK_MAX_SHARE * Math.max(...f.box), (x) => Math.max(x, NEAR_LOW_MAX * low)));
    // Il tipo di prodotto: con un minimo in vendita vero mai oltre 0,3 volte (una busta da 1 € può costare meno di tutte le altre).
    if (p.e >= 0 && p.j == null && !/\bempty\b/i.test(p.n)) {
      const by = low && !vague ? kindFloorWithLow : kindFloor;
      lo.push(nearLow(by.get(kindKey(p)) ?? by.get(p.t) ?? 0, (x) => Math.min(x, KIND_LOW_SHARE * low)));
    }
    const m = String(p.n).match(RARITY_SET);
    if (m && setId.has(m[1])) {
      const eur = cards.cards.filter((c) => c.s === setId.get(m[1]) && c.r === m[2] && c.en?.[0] > 0).map((c) => c.en[0]);
      if (eur.length) lo.push(SET_TOP_CARD * Math.max(...eur), SET_SHARE * eur.reduce((a, b) => a + b, 0));
    }
    const range = { ...(lo.length ? { lo: Math.round(Math.max(...lo) * 100) / 100 } : {}), ...(hi.length ? { hi: Math.round(Math.min(...hi) * 100) / 100 } : {}) };
    if (range.lo || range.hi) out.set(p.id, range);
  }
  return out;
}

/**
 * Toglie subito dalle voci già pubblicate ([state], in posto) i prezzi scritti con le regole di prima che non possono essere del
 * prodotto: fuori dalla misura plausibile e, per le carte vendute tra i sigillati (il titolo non doveva dire "gigante": erano quasi
 * sempre della carta normale), anche quelli oltre [CARD_MAX] volte la tendenza o il minimo e quelli senza nessuno dei due.
 * Le edizioni asiatiche ([p.al]) senza tendenza erano cercate come inglesi: le inserzioni senza lingua stanno fra le inglesi e nella loro
 * lingua ne restano una o due, che non fanno un prezzo («Standard Battle Pack Vol.17»: 26,54 € su 2, 2,16 € su 6 senza lingua).
 * La voce resta senza quel prezzo finché non si rifà la ricerca. Restituisce i secchi tolti: [{ id, bucket, price, n }].
 */
export function dropImplausible(state, universe) {
  const dropped = [];
  for (const p of universe) {
    const e = state[p.id];
    if (!p.sx || !e?.b || (e.c ?? 1) >= CRITERIO_SEALED) continue;
    const own = `${p.lang}|n`;
    for (const [bucket, [price, n]] of Object.entries(e.b)) {
      const ref = p.value || p.low;
      const few = p.al === 1 && !(p.value > 0) && bucket === own && n <= FEW_LISTINGS && (e.b["en|n"]?.[1] ?? 0) > n;
      if (!few && !outOfRange(price, p) && (p.j == null || p.hi > 0 || (ref > 0 && price >= CARD_MIN * ref && price <= CARD_MAX * ref))) continue;
      delete e.b[bucket];
      dropped.push({ id: p.id, bucket, price, n });
    }
    // Rimasta senza prezzi: [plan] rifà subito solo le voci col criterio di prima che ne hanno uno, quindi qui torna al primo.
    if (!Object.keys(e.b).length && dropped.at(-1)?.id === p.id) e.c = 1;
  }
  return dropped;
}

/** Il titolo parla di questo prodotto: per le carte nome e numero, per i sigillati tutte le parole importanti. */
export function matches(title, p) {
  const ct = compact(title);
  // Per somiglianza (somiglianza.js, 20 novembre 2026): le parole del prodotto simili, non uguali, e qualcuna può mancare.
  if (p.kind === "sealed") return p.need || p.name ? sealedLike(title, p.need ?? sealedNeed(p.name)) : p.must.every((w) => ct.includes(w));
  // Yu-Gi-Oh!: il numero col codice del set ("LOB-005") dice da solo la carta, e su eBay.it il nome è spesso in italiano
  // ("Mago Oscuro LOB-005"): basta il numero, con o senza la regione.
  if (p.yg) return yugiohNumberIn(title, p.number) != null;
  // Il nome per somiglianza (somiglianza.js): una lettera diversa, parole attaccate, il titolo dopo il trattino tradotto da
  // eBay.it. Il numero, sotto, resta esatto: è lui che dice quale carta è.
  if (!p.name || !nameLike(title, p.name)) return false;
  if (p.om && !homonymOk(title, p.om, p.number)) return false;
  // Set numerati col Pokédex: il set nel titolo, niente prodotti che non sono carte, niente "Dark/Light/Shining" se il nome
  // della carta non li ha.
  if (p.setWords && !setWordsIn(title, p.setWords)) return false;
  if (p.dexSet) {
    const t0 = norm(title).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!DEX_SET_WORDS[p.dexSet]?.some((w) => t0.includes(w))) return false;
    if (DEX_SET_NOT[p.dexSet]?.test(t0)) return false;
    if (DEX_NOT_CARDS.test(t0)) return false;
    const own = compact(p.name);
    if (DEX_PREFIXES.some((x) => !own.startsWith(x) && ct.includes(x + own))) return false;
  }
  const n = String(p.number ?? "").trim().toLowerCase().replace(/^0+(?=\d)/, "");
  if (!n) return false;
  const t = norm(title);
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (p.total) return new RegExp(`(^|[^0-9])0*${esc}\\s*/\\s*0*${p.total}([^0-9]|$)`).test(t);
  return new RegExp(`(^|[^0-9a-z])0*${esc}([^0-9a-z]|$)`).test(t);
}

/** Prezzi per secchio dalle inserzioni del prodotto: { "en|n": [prezzo, inserzioni], ... } (mediana delle più economiche). */
/** Parole proprie della carta per [isAccessory]: nome, parole del set nella ricerca e, per i set giapponesi col Pokédex, quelle del set. */
function ownWords(p) {
  return [p.name, p.extra, ...(p.setWords ?? []), ...(DEX_SET_WORDS[p.dexSet] ?? [])].filter(Boolean).join(" ");
}

export function bucketPrices(items, p, before = null) {
  const out = bucketsOf(items, p);
  const ref = refOf(p);
  if (!ref || Object.keys(out).some(isPlain)) return out;
  // Stampe con una regola stretta (`nr`, `om`) o che i titoli non sanno riconoscere (`u`) rimaste senza un prezzo da non gradata: vale
  // quello della regola larga, ma solo se le offerte CardTrader o la tendenza Cardmarket della carta lo confermano (28 dicembre 2026:
  // Broly BT6-060, 73,70 € su 6 inserzioni e un'offerta a 90,55 €; senza, l'app la portava a 7,50 €). Le stampe senza una regola nuova
  // (`u` da solo) solo se un prezzo ce l'avevano già [before]: niente prezzi nuovi per stampe mai riconosciute.
  if (!p.pr?.nr && !p.om && !Object.keys(before?.b ?? {}).some(isPlain)) return out;
  const wide = bucketsOf(items, { ...p, pr: p.pr?.b ?? p.pr, om: undefined });
  const kept = confirmed(wide, ref);
  if (!Object.keys(kept).length) return out;
  return p.pr?.u ? { ...gradedOf(wide), ...kept } : { ...out, ...kept };
}

/** I prezzi della carta con cui si controllano quelli eBay (priceRefs di ebay-stampe.js). */
const refOf = (p) => p.pr?.ref ?? p.om?.ref;
/** Secchio di una copia non gradata ("en|n"). */
const isPlain = (bucket) => !bucket.includes("|g:");
const gradedOf = (b) => Object.fromEntries(Object.entries(b).filter(([k]) => !isPlain(k)));
/** I prezzi non gradati di [b] che le altre fonti della carta confermano ([agrees]). */
const confirmed = (b, ref) => Object.fromEntries(Object.entries(b).filter(([k, e]) => isPlain(k) && agrees(e, k.split("|")[0], ref)));

/** I secchi delle inserzioni [items] con la regola dei titoli del prodotto [p]. */
function bucketsOf(items, p) {
  const by = new Map();
  // Inserzioni di un sigillato fuori misura (sotto il minimo plausibile [p.lo], sopra il massimo [p.hi]), per secchio.
  const off = new Map();
  for (const i of items) {
    if (!(i.price > 0) || i.currency !== "EUR" || !matches(i.title, p)) continue;
    // Più cose in vendita nella stessa inserzione. Per un sigillato "set completo" / "complete set" vuol dire la confezione
    // con tutto dentro (Japan Post Stamp Box "Set Completo"), non una serie di prodotti.
    const title = p.kind === "sealed" ? i.title.replace(/\b(set|serie|collezione)\s+complet[oae]\b|\bcomplete\s+set\b|\bset\s+complete\b/gi, " ") : i.title;
    if (isBundle(title, p.name)) continue;
    // Le carte che sono esse stesse ristampe (Celebrations, Classic Collection) accettano le parole delle ristampe. I sigillati
    // hanno regole loro: "Celebrations" e "25th Anniversary" sono il loro nome, non una ristampa.
    // Giochi CardTrader ([p.ct]): le parole delle ristampe non scartano ("25th Anniversary Rarity Collection" è un set
    // Yu-Gi-Oh!), e tra più stampe dello stesso numero vale solo il titolo che dice quella del prodotto (ebay-stampe.js).
    if (p.pr && !printOk(i.title, p)) continue;
    const b = p.kind === "sealed"
      ? sealedBucket(i.title, i.price, p)
      : bucketOf(i.title, { reprintOk: p.reprint === true || p.ct === 1, annivOk: p.recent === true, jumbo: p.jumbo === true, plain: p.plain ?? NO_LANG, stamps: p.ct !== 1, region: p.yg ? yugiohNumberIn(i.title, p.number)?.lang ?? null : null, name: ownWords(p), ext: p.ext === 1, classic: p.classic30 === true });
    if (!b) continue;
    if (outOfRange(i.price, p)) {
      off.set(b, (off.get(b) ?? 0) + 1);
      continue;
    }
    // Gradate delle carte Pokémon: nel secchio del voto e in quello del voto con la versione ([CRITERIO_GRADATE]).
    for (const k of splitsGrades(p) && !isPlain(b) ? [b, `${b}|${versionOf(i.title)}`] : [b]) {
      if (!by.has(k)) by.set(k, []);
      by.get(k).push({ price: i.price, currency: "EUR", graded: false, bundle: 1, quantity: 1, condition: null });
    }
  }
  // Un voto con le sole inserzioni che non dicono la versione: la divisione sarebbe una copia del secchio, non si scrive.
  for (const k of [...by.keys()]) if (/\|g:[^|]+\|n$/.test(k) && by.get(k).length === by.get(k.slice(0, -2)).length) by.delete(k);
  const out = {};
  for (const [b, offers] of by) {
    // Se le inserzioni fuori misura sono almeno quante le altre, la ricerca parla di un'altra cosa: nessun prezzo.
    if ((off.get(b) ?? 0) >= offers.length) continue;
    const est = estimate(offers, "n");
    if (est) out[b] = est;
  }
  return out;
}

/**
 * I prodotti da cercare stanotte: al massimo [budget], per priorità. [universe]: [{id, value, ...}], [state]: le voci di
 * ieri ({id: {d}}), [owned]: id che ha in collezione qualcuno, [today]: giorno (dal 1970).
 */
/**
 * Ricerche riservate ogni notte ai sigillati senza valore (nessuna tendenza Cardmarket: accessori, confezioni senza vendite,
 * confezioni vuote), dentro il tetto [BUDGET]. Riverifica del 19 novembre 2026, approvato dall'utente: col valore 0 stavano in
 * fondo alla fila (81.704 prodotti dovuti, 3.000 ricerche a notte) e nessuno dei 2.123 era mai stato cercato. Con 100 a notte
 * sono tutti cercati in circa tre settimane, poi ognuno ogni 180 giorni (90 se è in collezione); ai prodotti di valore
 * restano 2.900 ricerche. Le confezioni vuote ci sono: le parole del nome ("Empty") devono stare nel titolo e non fanno
 * scartare l'inserzione (sealedBucket), quindi la ricerca trova proprio la scatola vuota.
 */
export const NO_VALUE_SLOTS = 100;

/** Edizione asiatica cercata finora come inglese: nei posti riservati passa per prima (sono una ventina, 28 dicembre 2026). */
const wrongLang = (p, e) => p.al === 1 && e != null && (e.c ?? 1) < CRITERIO_SEALED;

/** Sigillato senza valore, che ha i posti riservati della fila ([NO_VALUE_SLOTS]). */
const noValue = (p) => p.kind === "sealed" && !(p.value > 0);

export function plan(universe, state, owned, today, budget = BUDGET) {
  const scored = [];
  for (const p of universe) {
    if (p.j === 0) continue; // nessun titolo varrebbe (sealedBucket): niente ricerche
    // Le voci dei giochi CardTrader scritte col criterio di prima davano a tutte le stampe di un numero lo stesso prezzo, quelle
    // dei sigillati avevano carte sciolte e scatole vuote (l'app non le legge): contano come mai cercate.
    const e = state[p.id];
    // Yu-Gi-Oh! col criterio 2: subito solo le carte in collezione e da [YG_REDO_EUR] in su (sono decine di migliaia: tutte
    // insieme toglierebbero per giorni le ricerche agli altri prodotti); le altre al loro turno.
    // Dal criterio 3 (somiglianza) vale per tutti i prodotti: le voci scritte prima contano come mai cercate, le copie in
    // collezione per prime (score 3), poi dalle più care.
    // Sigillati col criterio di prima ([p.sx]): subito solo quelli che un prezzo eBay ce l'hanno.
    // Carte giapponesi col criterio 3: subito quelle in collezione e da [JA_REDO_EUR] in su, le altre al loro turno.
    // Carte Pokémon: col criterio di ricerca di adesso la voce si rifà subito solo per dividere le gradate mescolate di una carta
    // in collezione o da [GRADED_REDO_EUR] in su ([gradesToSplit]); le altre al loro turno.
    const current = splitsGrades(p) && (e?.c ?? 1) >= cardCriterio(p);
    const redo = current ? gradesToSplit(p, e) && p.value >= GRADED_REDO_EUR : p.yg ? (e?.c ?? 1) < CRITERIO - 1 || p.value >= YG_REDO_EUR : p.ja ? (e?.c ?? 1) < CRITERIO || p.value >= JA_REDO_EUR
      : p.sx ? (e?.c ?? 1) < (p.pk ? CRITERIO_PACK : CRITERIO) || Object.keys(e?.b ?? {}).length > 0 : true;
    const old = e && (e.c ?? 1) < criterioOf(p) && (redo || (owned.has(p.id) && (!current || gradesToSplit(p, e))));
    // Numero corretto dal catalogo dopo la ricerca (campo "nf", onepiece.js): la voce senza il segno `n` è di un altro numero.
    const wrongNumber = p.nf === 1 && e?.n !== 1;
    const last = e && !old && !wrongNumber ? e.d : null;
    // Ritardo: 1 = è il suo giorno; i mai cercati valgono 2 (a parità, dai più cari), 3 se qualcuno li ha in collezione: il
    // 20 novembre 2026 i dovuti erano 93.893 (le carte Yu-Gi-Oh! da rifare col criterio nuovo) per 3.000 ricerche e il Vaporeon
    // PSA 8 dell'utente, appena aggiunto alla ricerca, non era stato cercato.
    const score = last == null ? (owned.has(p.id) ? 3 : 2) : (today - last) / intervalFor(p.value, owned.has(p.id));
    if (score >= 1) scored.push({ p, score });
  }
  // A parità di ritardo dai più cari; fra i sigillati senza valore, dai più cari in vendita su Cardmarket (minimo).
  scored.sort((a, b) => b.score - a.score || b.p.value - a.p.value || (b.p.low ?? 0) - (a.p.low ?? 0));
  // I sigillati senza valore per primi nei loro posti riservati, poi tutti gli altri in ordine.
  const noValues = scored.filter((s) => noValue(s.p));
  const first = noValues.filter((s) => wrongLang(s.p, state[s.p.id]));
  const reserved = [...first, ...noValues.filter((s) => !first.includes(s))].slice(0, Math.min(NO_VALUE_SLOTS, budget));
  const taken = new Set(reserved);
  return [...reserved, ...scored.filter((s) => !taken.has(s))].slice(0, budget).map((s) => s.p);
}

/** Chiave nel file di una carta giapponese in collezione, come la legge l'app (EbayPrices.productKey): "ja:" davanti, non per le "tp-". */
export const jaKey = (id) => (id.startsWith("tp-") || id.includes(":") ? id : `ja:${id}`);

/**
 * Set giapponesi vecchi numerati col Pokédex ([asiaDex]): le parole che nei titoli dicono il set, anche come le traduce
 * eBay.it ("Giungla"). Lo stesso numero del Pokédex è di tutte le carte di quel Pokémon (Vaporeon #134: Jungle, Dark Vaporeon
 * di Team Rocket, Light Vaporeon di neo, Carddass Bandai), quindi senza il set il titolo non dice quale carta è.
 */
const DEX_SET_WORDS = {
  PMCG1: ["base set", "base", "expansion pack", "espansione", "no rarity"],
  PMCG2: ["jungle", "giungla", "jungla", "dschungel"],
  PMCG3: ["fossil", "fossile", "fossiles", "fosil", "mystery of the fossils"],
  PMCG4: ["rocket"],
  PMCG5: ["leaders", "leader's", "stadium", "gym", "palestra"],
  // Gym 2: "gym" e "palestra" da soli prendevano anche il mazzo Yamabuki City Gym (Sabrina's Gengar #94 non holo, a 200 €,
  // un'altra carta: 21 novembre 2026); ora le parole del set e niente mazzi (DEX_SET_NOT).
  PMCG6: ["challenge", "darkness", "gym 2", "gym challenge", "palestra 2", "palestra giapponese 2", "sfida", "oscurita", "tenebre"],
  neo1: ["neo", "genesis", "gold silver", "new world"],
  neo2: ["neo", "discovery", "ruins", "rovine"],
  neo3: ["neo", "revelation", "awakening", "legends", "leggende"],
  neo4: ["neo", "destiny", "darkness", "light", "oscurita", "luce"],
};
/** Titoli di un altro prodotto con lo stesso numero del Pokédex: i mazzi delle palestre (Yamabuki City Gym Deck). */
const DEX_SET_NOT = {
  PMCG5: /\b(yamabuki|gym deck|city gym|mazzo)\b/,
  PMCG6: /\b(yamabuki|gym deck|city gym|mazzo)\b/,
};
/** Parole che non dicono quale set è ("Expansion Sheet (Vending)" = "vending", "S-P Promo" = nessuna). */
const GENERIC_SET_WORDS = new Set(["promo", "promos", "set", "expansion", "sheet", "pack", "edition", "special", "the", "of", "to", "senza", "numero", "and"]);
/** Le parole del nome di un set da trovare nei titoli (almeno 3 lettere o cifre). */
function setWordsOf(label) {
  // Gli anni no: molti titoli non li scrivono ("Squirtle 007/018 McDonald's Holo dal Giappone").
  return words(label).filter((w) => !GENERIC_SET_WORDS.has(w) && !/^(19|20)\d\d$/.test(w) && (w.length >= 3 || /\d/.test(w)));
}
/** Tutte le parole del set nel titolo, per somiglianza ("McDonalds" = "McDonald's"). */
function setWordsIn(title, ws) {
  const tw = words(title);
  const tc = tw.join("");
  return ws.every((w) => hasWord(tw, tc, w));
}
/** Prodotti che non sono carte del gioco (Carddass, Topsun...), con lo stesso numero del Pokédex. */
const DEX_NOT_CARDS = /\b(carddass|bandai|topsun|top sun|meiji|vending|sticker|seal)\b/;
/** Prefissi che fanno un'altra carta dello stesso Pokémon (Dark Vaporeon, Light Vaporeon, Shining Gyarados). */
const DEX_PREFIXES = ["dark", "light", "shining"];

/** Testo della ricerca eBay del prodotto. */
export function query(p) {
  // Testi brevi, senza parentesi e simboli (somiglianza.js): eBay cerca tutte le parole, e più ne metti meno trova.
  // Box e buste Pokémon col nome del gioco (1 dicembre 2026): con i nomi generici ("Expansion Pack Booster Box") le 200
  // inserzioni erano per metà scatole di altri giochi, che ora sono scartate (packKindOk).
  // Carte giganti: il nome è solo «Tepig», quindi gioco e «jumbo» nella ricerca (senza, le 200 inserzioni erano della carta normale).
  if (p.kind === "sealed" && p.j === 1) return ["pokemon", searchText(p.name).replace(/_+'s\b|\bjumbo\b/gi, " ").replace(/\s+/g, " ").trim(), "jumbo"].join(" ");
  if (p.kind === "sealed") return [p.extra ?? (p.pk ? "pokemon" : null), searchText(p.name)].filter(Boolean).join(" ");
  // Yu-Gi-Oh!: nome e codice del set ("Blue-Eyes White Dragon YAP1"): eBay non collega "YAP1-001" a "YAP1-JP001" (con quella
  // ricerca 2 inserzioni, col codice 138) e il numero si controlla nei titoli (yugiohNumberIn). "B." per esteso come nei titoli
  // ("Red-Eyes B. Dragon" = "Red-Eyes Black Dragon": con "B." nessuna inserzione). 20 novembre 2026, carte YAP1 dell'utente.
  if (p.yg) {
    const code = String(p.number ?? "").split("-")[0];
    return [String(p.name).replace(/\bB\.\s*/g, "Black "), code].filter(Boolean).join(" ");
  }
  // Carte giapponesi: il numero come lo stampano ("006/024", "008"): con "6/24" eBay trovava 2 inserzioni invece di 101, con
  // "8" altri Magmortar invece di 36 di Dragon Blade.
  const pad = (x, w) => (/^\d+$/.test(String(x)) ? String(x).padStart(w, "0") : String(x));
  const n = p.ja && p.total ? `${pad(p.number, Math.max(3, String(p.total).length))}/${pad(p.total, 3)}`
    : p.ja && p.setWords ? pad(p.number, 3)
      : p.total ? `${p.number}/${p.total}` : p.number;
  // Del nome solo la parte prima del trattino (Lorcana "Elsa - Snow Queen": il resto eBay.it lo traduce).
  return [searchText(String(p.name ?? "").split(/\s+-\s+/)[0]), n, p.extra].filter(Boolean).join(" ");
}

/** Le parole importanti del nome di un sigillato (per riconoscerlo nei titoli). */
export function sealedWords(name) {
  const stop = new Set(["pokemon", "the", "and", "of", "di", "e", "tcg", "card", "game", "english", "japanese"]);
  return norm(name).replace(/[()[\],:]/g, " ").split(" ").map(compact).filter((w) => w.length >= 2 && !stop.has(w));
}

/** Prodotti fatti di carte promozionali: nei titoli giusti c'è spesso il codice di una carta. */
const CARD_PRODUCT = /\b(promos?|promotional|promotion|card (set|collection|selection)|anniversary (set|collection)|premium (card )?collection|championship)\b/i;

/**
 * Prodotti in cui il codice di una carta nel titolo ([CARD_CODE]) dice che si vende la carta: mazzi, box e buste sempre, gli altri
 * solo senza tendenza e se non sono set di carte ([CARD_PRODUCT]).
 */
const noCardCode = (p) => p.j == null && (Boolean(packKindOf(p.t, p.n)) || (!CARD_PRODUCT.test(p.n) && (p.t === "deck" || !(p.cm?.trend > 0))));

/**
 * Campi dei controlli dei titoli e del prezzo di un sigillato: serie di rarità, carta singola, codici, misura plausibile, criterio nuovo.
 * [ready]: il catalogo ha i campi nuovi ([SEALED_RULES]). Con uno di prima nessuna regola nuova e il criterio di prima: senza `j`,
 * `tm` e le lingue giuste la ricerca sarebbe sbagliata, e col criterio nuovo non si rifarebbe per mesi.
 */
const sealedChecks = (p, label, range, ready) => {
  if (!ready) return {};
  const rs = label === "lorcana" && RARITY_SET.test(p.n) ? { rs: 1 } : {};
  const j = p.j == null ? {} : { j: p.j };
  // Le inserzioni che non dicono la lingua contano per quella del prodotto: le edizioni asiatiche che erano segnate inglesi hanno
  // quelle di prima fra le inglesi, quindi si ricercano subito (una sessantina, 28 dicembre 2026).
  const al = ASIA_EDITION.test(p.n) ? { al: 1 } : {};
  return { ...rs, ...j, ...al, ...(noCardCode(p) ? { nc: 1 } : {}), ...range, ...(rs.rs || p.j != null || !(p.cm?.trend > 0) ? { sx: 1 } : {}) };
};

/**
 * Universo dei prodotti dai file del job: carte TCGdex inglesi ([cards]: cache di tcgdex-scan, con [sets] TCGdex per
 * totale e nome), carte giapponesi ([cardsJa], nomi inglesi da asia.json [asiaEn]), giochi CardTrader ([ct]: {prefix,
 * label, data}) e sigillati ([sealed]); valori in euro dal listino Cardmarket ([guide]: idProduct -> euro).
 */
/** Giochi CardTrader con le inserzioni senza lingua decise per carta dalle lingue del catalogo (vedi buildUniverse). */
const CATALOG_PLAIN = new Set(["db:"]);

export function buildUniverse({ cards = {}, cardsJa = {}, sets = {}, setNamesIt = null, asiaEn = {}, asiaDex = {}, asiaTotals = {}, asiaLabels = {}, guide = {}, ct = [], sealed = null, sealedGames = [], tcgplayer = null, owned = [], ownedJa = [] }) {
  const out = [];
  // Set giapponesi vecchi (PMCG, neo, VS...) senza numero stampato: nei titoli eBay c'è il numero del Pokédex ("Vaporeon
  // Jungle #134", "No.134"), non quello del catalogo ("023"). [asiaDex] = { set: { numeroPokédex: idCarta } } di asia.json.
  const dexOf = new Map();
  const dexSet = new Map();
  for (const [set, bySet] of Object.entries(asiaDex || {})) {
    for (const [dex, id] of Object.entries(bySet || {})) {
      dexOf.set(id, dex);
      if (DEX_SET_WORDS[set]) dexSet.set(id, set);
    }
  }
  const dexSetOf = (id) => (dexSet.has(id) ? { dexSet: dexSet.get(id) } : {});
  // Carte giapponesi: senza il set nel titolo "Squirtle 007" è anche Squirtle 007/165 di 151 (21 novembre 2026, misura B1:
  // in 5 carte su 6 il prezzo eBay era di altre carte). Set di TCGdex: il totale ufficiale ([asiaTotals], "SMP2@ja": 24),
  // cercato e confrontato come "006/024". Set presi da CardTrader ("ct-mcd2002"): le parole del loro nome ([asiaLabels]) nel
  // titolo ("McDonald's", "Dragon Blade", "Vending"). Set numerati col Pokédex: le loro parole (DEX_SET_WORDS), come prima.
  const jaSet = (id, set) => {
    if (dexOf.has(id)) return {};
    if (id.startsWith("ct-")) {
      const key = Object.keys(asiaLabels).filter((k) => id.startsWith(k + "-")).sort((a, b) => b.length - a.length)[0];
      const w = key ? setWordsOf(asiaLabels[key]) : [];
      return w.length ? { setWords: w } : {};
    }
    const total = asiaTotals[`${set ?? id.replace(/-[^-]+$/, "")}@ja`];
    return total ? { total } : {};
  };
  const cardValue = (c) => Math.max(0, ...(c.variants ?? [c.cm]).filter(Boolean).map((id) => guide[id] ?? 0));
  for (const c of Object.values(cards)) {
    const v = cardValue(c);
    if (!c.name) continue;
    const s = sets[c.set];
    const reprint = /celebrations|classic collection/i.test(s?.name ?? "") || /^cel25/.test(c.set);
    const recent = !reprint && recentSet(c.set);
    const number = decodeURIComponent(c.localId);
    const total = s?.official ?? null;
    const classic = !reprint && classic30(c.name, number, total, c.set);
    out.push({ id: c.id, kind: "card", name: c.name, number, total, value: v, cm: guide[c.cm] ?? null, ...(reprint ? { reprint } : {}), ...(recent ? { recent } : {}), ...(classic ? { classic30: true } : {}) });
  }
  for (const c of Object.values(cardsJa)) {
    const v = cardValue(c);
    const name = asiaEn[c.set]?.[String(c.localId).replace(/^0+(?=\d)/, "")];
    if (!name) continue;
    const js = jaSet(c.id, c.set);
    out.push({ id: `ja:${c.id}`, kind: "card", name, number: dexOf.get(c.id) ?? decodeURIComponent(c.localId), total: null, extra: js.total ? null : "japanese", value: v, ...dexSetOf(c.id), ...js, ja: 1, ...(recentSet(c.set, true) ? { recent: true } : {}) });
  }
  // Giochi che non hanno carte in italiano (One Piece: nessuna carta del catalogo ha offerte italiane): lì chi non scrive la
  // lingua vende la carta inglese ([plain]); negli altri le inserzioni senza lingua restano a parte ("xx").
  // Dragon Ball ([CATALOG_PLAIN], 17 dicembre 2026): l'italiano esiste, ma solo in 20 set del Super Card Game su 172 (Serie 5-9,
  // TB3, alcuni mazzi e promo del 2018-2020; mai Fusion World). Con le offerte italiane nel catalogo la regola per gioco
  // ("nessuna carta con offerte italiane") avrebbe mandato a "xx" le inserzioni senza lingua di tutto il gioco; si decide quindi
  // dalle lingue del catalogo (campo "l" della carta o del set), e chi non scrive la lingua su eBay.it vende la carta inglese
  // per ogni carta che esiste in inglese, anche in quei 20 set: così i prezzi eBay delle copie inglesi (che usano solo "en")
  // restano quelli di prima (revisione del 17 dicembre 2026: con "xx" per i set italiani 355 carte avrebbero perso le inserzioni
  // inglesi, senza una misura che dica che lì chi non scrive la lingua vende l'italiano). Una carta solo giapponese non prende
  // l'inglese di ripiego. I sigillati del gioco restano "en". Lorcana e Yu-Gi-Oh! tengono la regola per gioco.
  const noItalian = new Set();
  for (const g of ct) {
    const cards = g.data.cards ?? [];
    const setLangs = new Map((g.data.sets ?? []).map((s) => [s.id, s.l]));
    const byCatalog = CATALOG_PLAIN.has(g.prefix) && [...setLangs.values()].some(Array.isArray);
    const plain = byCatalog || !cards.some((c) => c.it) ? { plain: "en" } : {};
    if (plain.plain) noItalian.add(g.label);
    const plainOf = (c) => {
      const l = byCatalog ? (c.l ?? setLangs.get(c.s)) : null;
      if (!Array.isArray(l)) return plain;
      return l.includes("en") ? { plain: "en" } : {};
    };
    // Più stampe con lo stesso nome e numero: una ricerca sola (il numero senza le lettere della stampa di CardTrader,
    // "OP07-051a": con le lettere eBay non trovava nulla) e i titoli divisi con le regole di ebay-stampe.js.
    const rules = printRules(cards, g.data.sets ?? [], { rarity: g.rarity === true });
    const homonyms = g.prefix === "lc:" ? homonymRules(cards, g.data.sets ?? []) : new Map();
    const setById = new Map((g.data.sets ?? []).map((s) => [s.id, s]));
    for (const c of cards) {
      // Yu-Gi-Oh!, set a sola 1ª edizione nella lingua, o unlimited senza stima dove esistono tutte e due le edizioni: il prezzo
      // è in "xx1" (ebayValueEstimate).
      const v = Math.max(0, ...["en", "jp", "it", "fr", "de", "es"].map((l) => ebayValueEstimate(c, l, setById.get(c.s))?.[0] ?? 0));
      const pr = rules.get(c.id);
      // Niente totale del set: quello del catalogo conta anche le carte oltre il numero stampato (Lorcana "41/204" con 217
      // carte nel set) e con "41/217" la ricerca non trovava nulla (10 novembre 2026: 1 carta Lorcana su 439 con un prezzo).
      out.push({ id: `${g.prefix}${c.id}`, kind: "card", name: c.n, number: baseNumber(c.num), total: null, extra: g.label, value: v, ct: 1, ...plainOf(c), ...(c.nf ? { nf: 1 } : {}), ...(pr ? { pr } : {}), ...(homonyms.has(c.id) ? { om: homonyms.get(c.id) } : {}), ...(g.prefix === "yg:" ? { yg: 1 } : {}), ...(/\bextended\b/i.test(`${c.v ?? ""} ${c.r ?? ""}`) ? { ext: 1 } : {}) });
    }
  }
  // Carte solo TCGplayer che ha in collezione qualcuno ("tp-210853" = "Ho-oh - 11/12 (Box Topper)" delle Jumbo Cards, dal
  // catalogo TCGplayer del job): spesso nessun'altra fonte ha un prezzo (8 novembre 2026, richiesto dall'utente). Senza
  // prezzo TCGplayer contano come 20 € (aggiornate ogni settimana).
  for (const id of owned) {
    const row = id.startsWith("tp-") ? tcgplayer?.p?.[id.slice(3)] : null;
    if (!row) continue;
    const card = tpCard(row[0], row[2], tcgplayer?.g?.[row[1]]?.[0]);
    if (card) out.push({ id, kind: "card", ...card, value: row[3] ?? 20 });
  }
  // Carte giapponesi in collezione che non ci sono ancora ([ownedJa]: id, nome inglese e numero della copia, valore): quelle
  // che TCGdex non nomina in inglese, quelle dei set presi da CardTrader ("ct-sp-212") e quelle solo TCGplayer giapponesi
  // ("tp-597392", non nel catalogo TCGplayer del job). Avevano una fonte sola, il listino Cardmarket del prodotto giapponese
  // (19 novembre 2026, B1 della riverifica: Squirtle McDonald's 2002, Karen's Umbreon): i prezzi eBay si raccolgono per
  // confrontarli, l'app per ora non cambia. Senza un numero vero (energie, promo senza numero) nei titoli non si riconoscono.
  const have = new Set(out.map((p) => p.id));
  for (const c of ownedJa) {
    if (!c?.id || c.id.includes(":")) continue;
    const id = jaKey(c.id);
    if (have.has(id)) continue;
    const name = String(c.name ?? "").replace(/\s*\(.*$/, "").split(" - ")[0].trim();
    const number = dexOf.get(c.id) ?? String(c.number ?? "").trim().replace(/^0+(?=\d)/, "");
    if (!name || !/^\d{1,3}[a-z]?$/i.test(number)) continue;
    have.add(id);
    const js = c.id.startsWith("tp-") ? {} : jaSet(c.id);
    out.push({ id, kind: "card", name, number, total: null, extra: js.total ? null : js.setWords ? js.setWords.join(" ") : "japanese", value: c.value > 0 ? c.value : 20, ...dexSetOf(c.id), ...js, ja: 1, ...(/^(ct|tp)-/.test(c.id) || !recentSet(c.id.replace(/-[^-]+$/, ""), true) ? {} : { recent: true }) });
  }
  // Sigillati Pokémon e, con il nome del gioco nella ricerca ([extra]: "Booster Box" da solo è di ogni gioco), quelli di One Piece,
  // Lorcana, Dragon Ball e Yu-Gi-Oh! ([sealedGames]: [{label, data}]; prima solo Pokémon, 8 novembre 2026).
  for (const { label, data } of [{ label: null, data: sealed }, ...sealedGames]) {
    const sibs = packSiblings(data?.p ?? []);
    // Mercato TCGplayer del prodotto collegato, in euro: Pokémon dal catalogo TCGplayer, gli altri giochi dal campo `tm` (dollari).
    const market = (p) => (label ? (p.tm > 0 && tcgplayer?.usdEur > 0 ? p.tm / tcgplayer.usdEur : null) : p.tp ? tcgplayer?.p?.[p.tp[0]]?.[3] ?? null : null);
    const ranges = plausibleRange(data, label === "lorcana" ? ct.find((g) => g.prefix === "lc:")?.data : null, market);
    for (const p of data?.p ?? []) {
      const v = p.cm?.trend ?? 0;
      if (p.t === "object" || !p.n) continue;
      const lang = p.l ? { lang: p.l === "zh-cn" || p.l === "zh-tw" ? "zh" : p.l } : {};
      const plain = label && noItalian.has(label) ? { plain: "en" } : {};
      // Il minimo in vendita su Cardmarket ordina i sigillati senza valore nei loro posti riservati della fila (plan).
      const low = !(v > 0) && p.cm?.low > 0 ? { low: p.cm.low } : {};
      // Box e buste: le regole dei titoli della loro confezione (packKindOk) e il prezzo del fratello (busta del box, box della busta).
      const pk = packKindOf(p.t, p.n);
      const pack = pk ? { pk, ...(sibs.get(p.id) > 0 ? { sib: sibs.get(p.id) } : {}) } : {};
      out.push({ id: `sl:${p.id}`, kind: "sealed", name: p.n, must: sealedWords(p.n), need: sealedNeed(p.n, label ? null : setNamesIt), value: v, ...(label ? { extra: label } : {}), ...lang, ...plain, ...low, ...pack, ...sealedChecks(p, label, ranges.get(p.id), (data?.rv ?? 0) >= SEALED_RULES) });
    }
  }
  return out;
}

/**
 * Nome, numero e totale di una carta TCGplayer dal nome del prodotto ("Ho-oh - 11/12 (Box Topper)") e dal numero
 * ("011/012"): null senza numero (nei titoli eBay non si riconoscerebbe). Le carte del gruppo "Jumbo Cards" o "Box Topper"
 * sono giganti ([jumbo]) e la parentesi del nome va nella ricerca ("box topper").
 */
export function tpCard(fullName, number, groupName = "") {
  const [num, total] = String(number ?? "").split("/").map((x) => x.trim().replace(/^0+(?=\d)/, ""));
  if (!num) return null;
  const name = String(fullName ?? "").replace(/\s*\(.*$/, "").split(" - ")[0].trim();
  if (!name) return null;
  const extra = (String(fullName).match(/\(([^)]*)\)/)?.[1] ?? "").toLowerCase();
  const jumbo = /jumbo|box topper|oversize/i.test(`${fullName} ${groupName}`);
  return { name, number: num, total: /^\d+$/.test(total ?? "") ? Number(total) : null, extra: extra || null, ...(jumbo ? { jumbo } : {}) };
}

/**
 * Le voci da tenere nel file: quelle dei prodotti nell'universo e, per non perderle quando un catalogo stanotte non si è
 * scaricato (i suoi prodotti mancano dall'universo), anche le altre finché hanno meno di [MAX_INTERVAL_DAYS] giorni.
 */
export function keptEntries(state, universe, today) {
  // Le carte che non si cercano ([p.j] 0) tengono il loro ultimo prezzo finché non è troppo vecchio.
  const ids = new Set(universe.filter((p) => p.j !== 0).map((p) => p.id));
  return Object.fromEntries(Object.entries(state).filter(([id, e]) => ids.has(id) || today - (e?.d ?? -Infinity) < MAX_INTERVAL_DAYS));
}

/**
 * Premio di torneo riconoscibile nei titoli, con un prezzo su almeno due inserzioni e non sotto il suo riferimento: resta fino alla
 * ricerca nuova. Le stampe con cui si confonde costano meno, quindi una cifra più bassa non è sua (Law ST03-008, 29,81 € contro
 * 572,86 €) e una più alta può esserlo: Gedatsu OP05-102 e Drum Kingdom OP08-020 «Championship 2024 Top Player» come Perona
 * OP01-077 e Kid ST10-013, che [agrees] teneva già. Mai contro tre o più offerte CardTrader della stessa carta.
 */
const PRIZE_KEYS = ["champ", "finals", "finalist", "winner"];
function prizeKept(b, p) {
  const ref = refOf(p);
  if (p.pr?.u || !(ref?.r > 0) || !PRIZE_KEYS.some((k) => p.pr?.h?.split("+").includes(k))) return {};
  if (Object.values(ref.o).some(([, n]) => n >= 3)) return {};
  return Object.fromEntries(Object.entries(b).filter(([k, [price, n]]) => isPlain(k) && n >= 2 && price >= ref.r));
}

/** Prezzo di un voto che non può essere della carta di riferimento [r]: sotto la metà della non gradata, o oltre 10 volte (da 50 €). */
const wrongGrade = (price, r) => r > 0 && (price < r / 2 || (price > 50 && price > 10 * r));

/**
 * Toglie dalle voci i prezzi che oggi non si scriverebbero più (28 dicembre 2026): stampe con una regola nuova ([CRITERIO_STAMPE])
 * scritte col criterio di prima, e stampe che i titoli non sanno riconoscere (`pr.u`) con un prezzo rimasto da quando la regola le
 * ammetteva. Resta quello che le altre fonti della carta confermano ([confirmed]): era il prezzo giusto, e senza l'app perdeva una
 * fonte o l'unico valore. I voti restano fino alla ricerca nuova se la stampa si riconosce e la cifra è possibile ([wrongGrade]); per
 * le stampe non riconoscibili solo insieme a un prezzo confermato. Il criterio resta quello vecchio, quindi [plan] le mette tra le
 * prime da rifare. Restituisce quante voci ha cambiato.
 */
export function dropWrongPrints(universe, state) {
  let n = 0;
  for (const p of universe) {
    if (!p.ct || p.yg) continue;
    const e = state[p.id];
    if (!e?.b || !Object.keys(e.b).length) continue;
    if (p.pr?.u !== 1 && !((p.pr?.nr || p.om) && (e.c ?? 1) < CRITERIO_STAMPE)) continue;
    const prize = prizeKept(e.b, p);
    const raw = { ...confirmed(e.b, refOf(p)), ...prize };
    // I voti di un premio che tiene il suo prezzo si misurano su quello, non sulla tendenza che lo smentisce.
    const base = Math.max(refOf(p)?.r ?? 0, ...Object.values(prize).map(([price]) => price));
    const graded = p.pr?.u
      ? Object.keys(raw).length ? gradedOf(e.b) : {}
      : Object.fromEntries(Object.entries(gradedOf(e.b)).filter(([, x]) => !wrongGrade(x[0], base)));
    const b = Object.fromEntries(Object.entries(e.b).filter(([k]) => k in raw || k in graded));
    if (Object.keys(b).length === Object.keys(e.b).length) continue;
    state[p.id] = { ...e, b };
    n++;
  }
  return n;
}

/**
 * Ricerche della notte: aggiorna [state] (in posto) e restituisce le righe del registro. In [stats]: `calls` = chiamate a eBay
 * (anche quelle andate in errore, che contano per la quota), `quotaOut` = eBay ha risposto che la quota del giorno è finita.
 */
export async function run({ ebay, universe, state, owned, today, budget = BUDGET, pauseMs = 120, deadline = Infinity, log = [], stats = {} }) {
  const dropped = dropImplausible(state, universe);
  if (dropped.length) log.push(`sigillati: ${dropped.length} prezzi di prima tolti perché di un'altra cosa (${new Set(dropped.map((x) => x.id)).size} prodotti senza tendenza Cardmarket o carte giganti)`);
  const wrongPrints = dropWrongPrints(universe, state);
  if (wrongPrints) log.push(`stampe dei giochi CardTrader: ${wrongPrints} voci senza più i prezzi di un'altra stampa (si rifanno con la regola nuova)`);
  // Tutti i dovuti in ordine di priorità: le ricerche sono al massimo [budget], ma ognuna aggiorna tutte le stampe che la
  // condividono (stesso nome e numero), che così non ne spendono un'altra.
  const due = plan(universe, state, owned, today, Infinity);
  const sharing = new Map();
  for (const p of universe) {
    const k = searchKey(p);
    if (!sharing.has(k)) sharing.set(k, []);
    sharing.get(k).push(p);
  }
  const fresh = new Set();
  let done = 0;
  let calls = 0;
  let errorsInARow = 0;
  let withPrices = 0;
  stats.calls = 0;
  stats.quotaOut = false;
  for (const p of due) {
    if (calls >= budget) break;
    if (fresh.has(p.id)) continue;
    if (Date.now() > deadline) { log.push(`tempo finito dopo ${done} ricerche`); break; }
    let items;
    calls++;
    stats.calls = calls;
    try {
      items = await ebay.search(query(p), 200);
    } catch (err) {
      if (isQuotaError(err)) {
        // Nessuna voce toccata: i prezzi dei giorni prima restano tutti come sono.
        stats.quotaOut = true;
        log.push(`! quota eBay finita dopo ${done} ricerche: i prodotti non cercati tengono i prezzi dei giorni prima`);
        break;
      }
      log.push(`! ${p.id}: ${err.message}`);
      // eBay che non risponde (token rifiutato, servizio fermo): dopo MAX_ERRORS_IN_A_ROW errori di fila ci si ferma, invece
      // di provare tutti i prodotti del tetto. Le voci non toccate tengono i prezzi dei giorni prima.
      if (++errorsInARow >= MAX_ERRORS_IN_A_ROW) {
        log.push(`! eBay non risponde: ${errorsInARow} errori di fila dopo ${done} ricerche, mi fermo (i prezzi dei giorni prima restano)`);
        break;
      }
      continue;
    }
    errorsInARow = 0;
    for (const s of sharing.get(searchKey(p))) {
      const b = bucketPrices(items, s, state[s.id]);
      state[s.id] = { d: today, c: criterioOf(s), b, ...(s.nf ? { n: 1 } : {}) };
      fresh.add(s.id);
      if (Object.keys(b).length) withPrices++;
    }
    done++;
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  log.push(`eBay: ${universe.length} prodotti, ${dailyDemand(universe, owned)} ricerche al giorno per tenerli al loro ritmo, ${due.length} dovuti stanotte, ${done} ricerche, ${fresh.size} prodotti aggiornati, ${withPrices} con prezzi`);
  return log;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [universeFile, stateFile, budgetArg] = process.argv.slice(2);
  if (!universeFile || !stateFile) {
    console.log("uso: node prezzi/src/ebay-prezzi.js <universo.json> <ebay.json> [budget]");
    process.exit(1);
  }
  if (!process.env.EBAY_APP_ID || !process.env.EBAY_CERT_ID) {
    console.log("EBAY_APP_ID/EBAY_CERT_ID non impostati: prezzi eBay non aggiornati");
    process.exit(0);
  }
  const { universe, owned } = JSON.parse(await fs.readFile(universeFile, "utf8"));
  const old = await fs.readFile(stateFile, "utf8").then(JSON.parse).catch(() => ({ p: {} }));
  const state = old.p ?? {};
  const ebay = new Ebay({ appId: process.env.EBAY_APP_ID, certId: process.env.EBAY_CERT_ID, marketplace: "EBAY_IT" });
  const today = Math.floor(Date.now() / DAY_MS);
  // Tetto per giorno di eBay, non per giro (ebay-quota.js): EBAY_BUDGET meno le ricerche già fatte oggi da altri giri (contatore
  // `quota` del file pubblicato) e mai oltre quelle che eBay dice rimaste meno il margine per foto, oggetti e variant-photo.
  const cap = Number(budgetArg ?? process.env.EBAY_BUDGET ?? BUDGET);
  const window = quotaWindow();
  const used = usedInWindow(old.quota, window);
  const prelog = [];
  const quota = await remainingQuota(ebay, prelog);
  const budget = dailyBudget({ cap, used, remaining: quota?.remaining, reserve: QUOTA_RESERVE.prezzi });
  prelog.push(quotaLine("prezzi", { window, cap, used, quota, reserve: QUOTA_RESERVE.prezzi, budget }));
  const stats = {};
  const log = await run({ ebay, universe, state, owned: new Set(owned ?? []), today, budget, deadline: Date.now() + 50 * 60_000, log: prelog, stats });
  if (budget === 0 && !stats.quotaOut) log.push(`! quota eBay: stanotte nessuna ricerca (${used >= cap ? `già fatte ${used} oggi` : "le chiamate rimaste sono per foto, oggetti e foto delle varianti"}): i prezzi dei giorni prima restano`);
  const kept = keptEntries(state, universe, today);
  await fs.writeFile(stateFile, JSON.stringify({ v: 1, updated: new Date().toISOString(), quota: addCalls(old.quota, window, stats.calls ?? 0), p: kept }));
  console.log(log.join("\n"));
}
