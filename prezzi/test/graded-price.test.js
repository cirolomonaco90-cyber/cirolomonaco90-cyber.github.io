// Il nucleo delle gradate impacchettato per il servizio graded-price (scripts/pacchetto-graded-price.sh) è quello dei sorgenti
// Kotlin di adesso. Nella copia pubblica del job i sorgenti Kotlin non ci sono: lì il test si salta.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";

const here = new URL(".", import.meta.url);
const sources = [
  "../../shared/src/commonMain/kotlin/it/cartella/tcg/data/GradedCore.kt",
  "../../shared/src/commonMain/kotlin/it/cartella/tcg/data/GradedListino.kt",
  "../../shared/src/commonMain/kotlin/it/cartella/tcg/data/ListinoText.kt",
  "../../listino-js/src/jsMain/kotlin/it/cartella/tcg/nucleo/Esporta.kt",
].map((p) => new URL(p, here));
const bundle = new URL("../../supabase/functions/graded-price/nucleo.js", here);
const present = sources.every((s) => fs.existsSync(s)) && fs.existsSync(bundle);

test("il pacchetto del servizio graded-price ha il nucleo delle gradate di adesso", { skip: !present && "sorgenti Kotlin assenti (copia pubblica)" }, async () => {
  const sum = crypto.createHash("md5").update(Buffer.concat(sources.map((s) => fs.readFileSync(s)))).digest("hex");
  const text = fs.readFileSync(bundle, "utf8");
  assert.equal(text.match(/Impronta: ([0-9a-f]{32})/)?.[1], sum, "rilancia scripts/pacchetto-graded-price.sh e ripubblica graded-price");
  assert.ok(!/node:|(?<![A-Za-z])Buffer\.|process\./.test(text), "niente di Node nel pacchetto (gira su Deno)");
  const m = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
  assert.equal(m.linguaEbay("zh-tw"), "zh");
  assert.equal(m.pptVecchi("2026-11-16", "2026-12-16"), true);
  assert.equal(m.pptVecchi("2026-11-17", "2026-12-16"), false);
  assert.equal(m.pptUsabili("2026-09-17", "2026-12-16"), true);
  assert.equal(m.pptUsabili("2026-09-16", "2026-12-16"), false);
  // Una carta senza righe: il prodotto dall'indice, i voti di PokemonPriceTracker in ordine (il PSA 10 a 100 € sotto il PSA 9 a
  // 200 € con più vendite vale come il PSA 9, segnato: GradeOrder).
  const indice = "#tcgplayer\tv=1\tgiorno=2026-12-16\tregole=x\n@base1\n4\tH\t\t42382\n";
  const idx = indice + `#fine\trighe=1\tbyte=${Buffer.byteLength(indice)}\n`;
  assert.equal(m.prodotto(idx, "base1-4", "H", ""), 42382);
  assert.equal(m.prodotto(idx, "base1-4", "R", ""), -1);
  const out = m.rifai(null, idx, "base1-4", 42382, "PSA 10\t100\t2\nPSA 9\t200\t5", "2026-12-16", "en", "2026-12-16", "x");
  const rows = out.split("\n").filter((l) => l && !l.startsWith("#") && !l.startsWith("@"));
  assert.deepEqual(rows, [
    "4\tH\t\tPSA\t10\t2000000\tp\tb=2000000,n=5,d=2026-12-16,fo=PSA%209,ff=1000000,tp=42382",
    "4\tH\t\tPSA\t9\t2000000\tp\tb=2000000,n=5,d=2026-12-16,tp=42382",
  ]);
  assert.equal(m.rifai(null, idx, "base1-4", 1, "", "", "en", "2026-12-16", "x"), null);
  const agg = m.aggiunte("2026-12-16", 1, ["gradate-pokemon-en"], [out]);
  assert.equal(m.carteAggiunte(agg), 1);
  assert.equal(m.carteAggiunte(agg.slice(0, -3)), -1);
});

test("topps-price ha le copie di nucleo, aggiunte e r2 di graded-price", { skip: !present && "sorgenti Kotlin assenti (copia pubblica)" }, () => {
  for (const f of ["nucleo.js", "aggiunte.ts", "r2.ts"]) {
    const a = fs.readFileSync(new URL(`../../supabase/functions/graded-price/${f}`, here), "utf8");
    const b = fs.readFileSync(new URL(`../../supabase/functions/topps-price/${f}`, here), "utf8");
    assert.equal(b, a, `${f}: rilancia scripts/pacchetto-graded-price.sh`);
  }
});

test("Topps scritte a mano: righe col prezzo, le eccezioni delle condizioni e i voti in ordine", { skip: !present && "sorgenti Kotlin assenti (copia pubblica)" }, async () => {
  const m = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync(bundle, "utf8")).toString("base64")}`);
  const out = m.toppsLibere("tt:-412788", 223.755 / 0.55, 2, "PSA 10\t100\t1\nPSA 9\t300\t2", "2026-12-16", "x");
  const rows = out.split("\n").filter((l) => l && !l.startsWith("#") && !l.startsWith("@"));
  assert.equal(rows.length, 3);
  assert.match(rows[0], /^-412788\t-\t\t-\t-\t4068273\te\t/);
  assert.match(rows[1], /^-412788\t-\t\tPSA\t10\t3000000\te\t.*fo=PSA%209/);
  assert.match(out, /^#gradate\tv=1\tgioco=gradate-topps-libere\t/);
  // Con l'impronta dei testi: su ogni riga (l'app usa le righe delle aggiunte solo se è quella della sua copia).
  const signed = m.toppsLibere("tt:-412788", 10, 2, "PSA 10\t100\t1", "2026-12-16", "x", "da193d3ebdc0a262778939a67e2c8337");
  const signedRows = signed.split("\n").filter((l) => l && !l.startsWith("#") && !l.startsWith("@"));
  assert.equal(signedRows.length, 2);
  for (const r of signedRows) assert.match(r, /(^|,|\t)h=da193d3ebdc0a262778939a67e2c8337$/);
});

test("aggiunte delle Topps scritte a mano: l'unione tiene il prefisso tt: degli id", { skip: !present && "sorgenti Kotlin assenti (copia pubblica)" }, async () => {
  const m = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync(bundle, "utf8")).toString("base64")}`);
  const a = m.toppsLibere("tt:-1130584111", 302.8, 15, "PSA 10\t838.54\t7", "2026-12-15", "x", "12057af9e1fe2404bddd3a2c927a1802");
  const b = m.toppsLibere("tt:-1000", 10, 2, "", "2026-12-15", "x", "da193d3ebdc0a262778939a67e2c8337");
  const merged = m.unisci([a, b]);
  assert.match(merged, /\tprefisso=tt:\n/);
  assert.match(merged, /\n-1130584111\t-\t\t-\t-\t3028000\t/);
  assert.match(merged, /\n-1000\t-\t\t-\t-\t100000\t/);
  const all = m.aggiunte("2026-12-15", 1, ["gradate-topps-libere"], [merged]);
  assert.equal(m.carteAggiunte(all), 2);
});
