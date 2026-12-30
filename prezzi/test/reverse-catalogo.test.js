import { test } from "node:test";
import assert from "node:assert/strict";
import { ruleB, ruleBCards, RULE_B_SETS } from "../src/reverse-catalogo.js";
import { compactCard } from "../src/tcgdex-scan.js";
import { buildCmPrices } from "../src/cm-prezzi.js";

// Risposte vere di TCGdex del 15 dicembre 2026, ridotte ai campi che servono.
const generated = [{ type: "normal", size: "standard", variantId: "generated" }];
function tcgdex(id, name, rarity, official, variants_detailed = generated, reverse = false) {
  const [set, localId] = [id.slice(0, id.lastIndexOf("-")), id.slice(id.lastIndexOf("-") + 1)];
  return compactCard({
    id, localId, name, rarity, set: { id: set, cardCount: { official } },
    variants: { firstEdition: false, holo: false, normal: true, reverse, wPromo: false },
    variants_detailed,
  });
}
const farfetchd = tcgdex("sm115-45", "Farfetch’d", "Uncommon", 68);
const legendaryGx = tcgdex("sm115-44", "Moltres & Zapdos & Articuno GX", "Ultra Rare", 68);
const fireEnergy = tcgdex("xy1-133", "Fire Energy", "Common", 146);
const headRinger = tcgdex("xy4-97", "Head Ringer Team Flare Hyper Gear", "Rare", 119);
const blacksmithA = tcgdex("xy2-88a", "Blacksmith", "Uncommon", 106);
const grassEnergy = tcgdex("sm1-164", "Grass Energy", "Common", 149);
const exeggcute = tcgdex("sm6-1", "Exeggcute", "Common", 131, [
  { type: "normal", size: "standard", variantId: "endfynwn4n10gzq" },
  { type: "reverse", size: "standard", variantId: "cm4kqul3x1bwlz1f" },
], true);
const gengar = compactCard({
  id: "ex12-5", localId: "5", name: "Gengar", rarity: "Rare", set: { id: "ex12", cardCount: { official: 92 } },
  variants: { firstEdition: false, holo: true, normal: false, reverse: false, wPromo: false },
  variants_detailed: [
    { type: "holo", size: "standard", variantId: "jr7oetx1mqug9" },
    { type: "holo", size: "standard", stamp: ["set-logo"], variantId: "555jb0efopmyclvkikic41" },
  ],
});

test("compactCard scrive i dati per la regola B", () => {
  assert.equal(farfetchd.gv, true);
  assert.equal(farfetchd.ra, "Uncommon");
  assert.equal(farfetchd.of, 68);
  assert.equal(exeggcute.gv, false);
  assert.equal(gengar.gv, false);
});

test("regola B: reverse sì e no", () => {
  assert.equal(ruleB(farfetchd), true, "Farfetch'd di Hidden Fates ha la reverse");
  assert.equal(ruleB(legendaryGx), false, "GX");
  assert.equal(ruleB(fireEnergy), false, "Energia base di XY");
  assert.equal(ruleB(headRinger), false, "Team Flare Hyper Gear");
  assert.equal(ruleB(blacksmithA), false, "versione con lettera");
  assert.equal(ruleB(grassEnergy), false, "oltre il totale ufficiale");
  assert.equal(ruleB(exeggcute), false, "dati veri di TCGdex: la reverse arriva già dalla lettera r");
  assert.equal(ruleB(gengar), false, "serie EX: non è nell'elenco");
  assert.equal(RULE_B_SETS.has("A1"), false);
  assert.equal(RULE_B_SETS.has("det1"), false);
});

test("cm-prezzi: lettera b, lettera u per le carte senza dati, campo rb", () => {
  const cards = [farfetchd, legendaryGx, exeggcute, gengar];
  const { out } = buildCmPrices(cards, { priceGuides: [] });
  const flags = (id) => (out.c[id] ?? out.ct[id]).split(";").find((x) => x.startsWith(":")) ?? "";
  assert.match(flags("sm115-45"), /b/);
  assert.doesNotMatch(flags("sm115-44"), /b/);
  assert.doesNotMatch(flags("sm6-1"), /b/);
  assert.doesNotMatch(flags("ex12-5"), /b/);
  assert.equal(out.rb, 3, "valutate le tre carte dei set della regola B");
  // Una carta letta da uno script vecchio (senza gv/ra/of): lettera "u" solo per lei (l'app tiene per lei la reverse dai
  // prezzi), "rb" resta e le altre carte seguono la regola.
  const old = { ...farfetchd, id: "sm115-46" };
  delete old.gv;
  const missing = buildCmPrices([...cards, old], { priceGuides: [] }).out;
  const flagsOf = (o, id) => (o.c[id] ?? o.ct[id]).split(";").find((x) => x.startsWith(":")) ?? "";
  assert.equal(missing.rb, 3);
  assert.match(flagsOf(missing, "sm115-46"), /u/);
  assert.doesNotMatch(flagsOf(missing, "sm115-46"), /b/);
  assert.match(flagsOf(missing, "sm115-45"), /b/);
  assert.doesNotMatch(flagsOf(missing, "sm115-45"), /u/);
  assert.doesNotMatch(flagsOf(missing, "ex12-5"), /u/);
  assert.equal(ruleBCards([...cards, old]).missing, 1);
  // Nessuna carta valutata: niente rb.
  assert.equal(buildCmPrices([old, gengar], { priceGuides: [] }).out.rb, undefined);
});
