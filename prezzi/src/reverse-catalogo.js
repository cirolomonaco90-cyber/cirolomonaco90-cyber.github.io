// Reverse delle carte Pokémon dal catalogo, non dai prezzi (punto 5 della verifica del 15 dicembre 2026; regola dell'utente:
// "prima devi definire se il prodotto esiste in quella variante e se esiste cerchi il prezzo").
//
// TCGdex dice quali versioni ha una carta in due modi: "variants_detailed" scritte a mano (dati veri) oppure ricavate dai flag
// "variants" (ogni voce con variantId "generated"). Nei set di Sole e Luna, XY, Generations e Double Crisis TCGdex ha solo dati
// ricavati e quasi sempre senza la reverse, che invece esiste per quasi tutte le carte: fino a qui l'app la aggiungeva quando
// TCGplayer o Cardmarket ne avevano un prezzo (Variants.marketReverse). Ora per un elenco chiuso di set vale la regola B qui
// sotto, controllata carta per carta contro TCGplayer (verifica del 15 dicembre: 4.229 carte, uguale in tutte tranne le
// versioni con lettera, dove la regola è giusta) e contro i due set dove TCGdex ha dati veri (sm3 e xy12: 252 carte su 252).
//
// Il file dei prezzi (cm-prezzi.js) scrive la lettera "b" sulle carte dei set dell'elenco per cui la regola dice reverse, la
// lettera "u" sulle carte di quei set senza i dati per decidere (lette da uno script di prima: si rileggono al più tardi il
// lunedì) e il campo "rb" (quante carte valutate). L'app usa la regola solo con "rb" (CardDetail.reverseRule); per una carta
// con "u" resta la reverse dai prezzi, solo per lei (prima della revisione del 17 dicembre bastava una carta senza dati per
// far tornare tutto il file alla regola dai prezzi).

/** I set dove TCGdex ha solo dati ricavati e la reverse esiste davvero: elenco chiuso, mai altri set (TCG Pocket, tk-, xy0, det1...). */
export const RULE_B_SETS = new Set([
  "sm1", "sm2", "sm3.5", "sm4", "sm5", "sm6", "sm7", "sm7.5", "sm8", "sm9", "sm10", "sm11", "sm115", "sm12",
  "xy1", "xy2", "xy3", "xy4", "xy5", "xy6", "xy7", "xy8", "xy9", "xy10", "xy11",
  "g1", "dc1",
]);

/**
 * Carte senza reverse che la regola non riconosce dal nome: Energie base di XY (TCGplayer solo Normal) e Team Flare Hyper Gear
 * di Phantom Forces (TCGplayer solo Normal/Holo).
 */
export const NO_REVERSE_CARDS = new Set([
  ...Array.from({ length: 9 }, (_, i) => `xy1-${132 + i}`),
  "xy4-97",
  "xy4-98",
]);

/** Rarità senza reverse (come le scrive TCGdex in inglese). */
const NO_REVERSE_RARITY = new Set(["Ultra Rare", "Secret Rare", "Rare Secret", "Rare Ultra", "Rare Rainbow"]);

/** Nomi senza reverse: GX, EX, BREAK, Mega ("M "), Prism Star (◇), Shining, Radiant. */
const NO_REVERSE_NAME = /(\bGX$|\bEX$|\bBREAK$|^M |◇|Prism Star|^Shining |^Radiant )/;

/** true se la carta compatta (tcgdex-scan.js) ha i dati per decidere: gv, ra, of. */
export function ruleBReady(c) {
  return typeof c?.gv === "boolean" && "ra" in (c ?? {}) && Number.isFinite(c?.of);
}

/**
 * Regola B: la carta compatta [c] ha la reverse. Solo per le carte dei set dell'elenco con le varianti tutte ricavate (le carte
 * con dati veri seguono TCGdex: sm6-1, sm9-4, sm10-23, sm11-120, sm11-121). Reverse sì se il numero è tutto in cifre e non
 * supera il totale ufficiale del set (le segrete e le versioni con lettera no), la rarità non è Ultra/Secret Rare, il nome non è
 * di una GX, EX, BREAK, Mega, Prism Star, Shining o Radiant e la carta non è in [NO_REVERSE_CARDS].
 */
export function ruleB(c) {
  if (!c || !RULE_B_SETS.has(c.set) || !ruleBReady(c) || !c.gv) return false;
  const lid = String(c.localId ?? "");
  if (!/^\d+$/.test(lid) || Number(lid) > c.of) return false;
  if (typeof c.ra === "string" && NO_REVERSE_RARITY.has(c.ra)) return false;
  if (NO_REVERSE_NAME.test(String(c.name ?? ""))) return false;
  return !NO_REVERSE_CARDS.has(c.id);
}

/**
 * Le carte dei set dell'elenco: { ids: carte per cui la regola dice reverse, unknown: carte senza i dati per decidere,
 * evaluated: carte valutate, missing: quante senza dati }. [cards]: carte compatte del catalogo inglese.
 */
export function ruleBCards(cards) {
  const ids = new Set();
  const unknown = new Set();
  let evaluated = 0;
  for (const c of cards) {
    if (!RULE_B_SETS.has(c?.set)) continue;
    if (!ruleBReady(c)) {
      unknown.add(c.id);
      continue;
    }
    evaluated++;
    if (ruleB(c)) ids.add(c.id);
  }
  return { ids, unknown, evaluated, missing: unknown.size };
}
