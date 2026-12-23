// I testi che l'app dà a una carta scelta dal catalogo di calcio e Formula 1 (ToppsSport.CardTexts in shared/.../data/ToppsSport.kt)
// provati con la regola dei titoli eBay delle carte Topps scritte a mano (reject, usata dal job e dal servizio topps-price).
// Persone, prodotti e codici inventati, forme vere. Se una regola di reject cambia e un titolo giusto non passa più, si rivedono
// i testi nell'app (e viceversa).
import assert from "node:assert/strict";
import test from "node:test";
import { nomeBreve } from "../src/collectosk-regole.js";
import { reject, wantsOf } from "../src/topps-libere-regole.js";

const CHROME = "2030-31 Topps Chrome Bundesliga";
const FINEST = "2030 Topps Finest Formula 1";
const ATTAX = "Topps Bundesliga Match Attax 2030/31";
const esito = (set, num, name, ver, titolo) => reject(titolo, wantsOf({ set, num, name, ver }));
const prova = (carta, giusti, altre) => {
  for (const t of giusti) assert.equal(esito(...carta, t), null, `doveva passare: ${t}`);
  for (const [t, perche] of altre) assert.equal(esito(...carta, t), perche, `doveva essere scartato: ${t}`);
};

test("nome breve: senza le parole generiche, MLS, al massimo 80 caratteri", () => {
  const casi = {
    "2030-31 Topps Chrome Bundesliga Soccer Cards": CHROME,
    "2030 Topps Finest Formula 1 Racing Cards": FINEST,
    "Topps Bundesliga Match Attax 2030/31 Trading Card Game": ATTAX,
    "2030 Topps Chrome Major League Soccer Cards": "2030 Topps Chrome MLS",
    "2030 Topps Chrome Major League Soccer": "2030 Topps Chrome MLS",
    "2030/31 Topps Prova FC Official Team Set": "2030/31 Topps Prova FC Official Team Set",
    "Topps Prova League 2030/31 Sticker": "Topps Prova League 2030/31 Sticker",
    "2030 Topps Soccer Cards": "2030 Topps Soccer Cards",
  };
  for (const [intero, breve] of Object.entries(casi)) assert.equal(nomeBreve(intero), breve);
  const lungo = nomeBreve(`2030/31 Topps ${"Parola ".repeat(20)}Soccer Cards`);
  assert.ok(lungo.length <= 80 && lungo.endsWith("Parola"), lungo);
  assert.equal(nomeBreve(nomeBreve("2030-31 Topps Chrome Bundesliga Soccer Cards")), CHROME);
});

test("carta base di un Chrome: niente parallele, firme, altri numeri o altri prodotti", () => {
  prova([CHROME, "12", "Mario Prova", ""], [
    "2030-31 Topps Chrome Bundesliga Mario Prova #12 FC Esempio",
    "Topps Chrome Bundesliga 2030/31 - Mario Prova - 12 - Base Card",
    "2030/31 Topps Chrome Bundesliga Nr. 12 Mario Prova Basiskarte",
  ], [
    ["2030-31 Topps Chrome Bundesliga Mario Prova #12 Refractor", "parallela"],
    ["2030-31 Topps Chrome Bundesliga Mario Prova #12 Purple /299", "parallela"],
    ["2030-31 Topps Chrome Bundesliga Mario Prova Auto #BCA-MP", "numero"],
    ["2030-31 Topps Chrome Bundesliga Mario Prova #13", "numero"],
    ["2029-30 Topps Chrome Bundesliga Mario Prova #12", "anno"],
    ["2030-31 Topps Finest Bundesliga Mario Prova #12", "set"],
  ]);
});

test("parallela con la tiratura", () => {
  prova([CHROME, "12", "Mario Prova", "Purple /299"], [
    "2030-31 Topps Chrome Bundesliga Mario Prova #12 Purple Refractor /299",
    "Mario Prova 2030/31 Topps Chrome Bundesliga 12 Purple 044/299 FC Esempio München",
  ], [
    ["2030-31 Topps Chrome Bundesliga Mario Prova #12", "versione"],
    ["2030-31 Topps Chrome Bundesliga Mario Prova #12 Gold /50", "versione"],
    ["2030-31 Topps Chrome Bundesliga Mario Prova #12 Purple /150", "numerazione"],
  ]);
  prova([CHROME, "12", "Mario Prova", "SuperFractor /1"], ["2030-31 Topps Chrome Bundesliga Mario Prova #12 SuperFractor 1/1"], []);
});

test("inserto con la sua sigla numerata, e uno con lo stesso numero di una carta base", () => {
  prova([CHROME, "TT-01", "Mario Prova", ""], ["2030-31 Topps Chrome Bundesliga Mario Prova Time Travelers #TT-01"],
    [["2030-31 Topps Chrome Bundesliga Mario Prova Titans #TI-1", "numero"], ["2030-31 Topps Chrome Bundesliga Mario Prova Time Travelers #TT-01 Gold /50", "parallela"]]);
  prova([FINEST, "3", "Pilota Uno", "The Grail"], ["2030 Topps Finest Formula 1 Pilota Uno The Grail #3"],
    [["2030 Topps Finest Formula 1 Pilota Uno #3", "versione"]]);
});

test("autografo con la sigla di sole lettere: la sigla nella versione, il numero vuoto", () => {
  prova([CHROME, "", "Mario Prova", "BCA-MP"], [
    "2030-31 Topps Chrome Bundesliga Mario Prova Auto #BCA-MP",
    "Topps Chrome Bundesliga 2030/31 Mario Prova Autogramm BCA-MP FC Esempio",
    "2030-31 Topps Chrome Bundesliga Mario Prova Autograph BCA-MP",
  ], [
    ["2030-31 Topps Chrome Bundesliga Mario Prova Gold Auto /50 #BCA-MP", "numerata"],
    ["2030-31 Topps Chrome Bundesliga Mario Prova 1963 Auto #TANA-MP", "versione"],
    ["2030-31 Topps Chrome Bundesliga Mario Prova #12", "versione"],
  ]);
  prova([CHROME, "", "Mario Prova", "BCA-MP Gold /50"], ["2030-31 Topps Chrome Bundesliga Mario Prova Gold Auto 12/50 #BCA-MP"],
    [["2030-31 Topps Chrome Bundesliga Mario Prova Auto #BCA-MP", "versione"]]);
  // Perché non nella casella del numero: nessun titolo passerebbe.
  assert.equal(esito(CHROME, "BCA-MP", "Mario Prova", "Auto", "2030-31 Topps Chrome Bundesliga Mario Prova Auto #BCA-MP"), "numero");
});

test("Match Attax: base, Limited Edition, Chrome, colore scritto nell'elenco, autografo senza numero", () => {
  prova([ATTAX, "320", "Mario Prova", ""], [
    "Topps Match Attax Bundesliga 2030/31 Nr. 320 Mario Prova Matchwinner",
    "Match Attax Bundesliga 30/31 - 320 - Mario Prova - FC Esempio",
  ], [["Topps Match Attax Extra Bundesliga 2030/31 320 Mario Prova", "altra linea"], ["Topps Match Attax Bundesliga 2030/31 Limited Edition LE1 Mario Prova", "numero"]]);
  prova([ATTAX, "LE1", "Mario Prova", "Limited Edition"], ["Topps Match Attax Bundesliga 2030/31 Limited Edition LE1 Mario Prova"],
    [["Topps Match Attax Bundesliga 2030/31 Limited Edition LE2 Mario Prova", "numero"]]);
  prova([ATTAX, "C-20", "Mario Prova", "Chrome Spektrum"], ["Topps Match Attax Bundesliga 2030/31 Chrome Spektrum C20 Mario Prova"], []);
  prova([ATTAX, "421", "Mario Prova", "Bronze"], ["Topps Match Attax Bundesliga 2030/31 Icons Bronze 421 Mario Prova"],
    [["Topps Match Attax Bundesliga 2030/31 Icons Silver 422 Mario Prova", "numero"]]);
  prova([ATTAX, "", "Mario Prova", "Chrome Spektrum Auto"], ["Topps Match Attax Bundesliga 2030/31 Chrome Spektrum Auto Mario Prova"],
    [["Topps Match Attax Bundesliga 2030/31 Chrome Spektrum C20 Mario Prova", "versione"]]);
});

test("Formula 1: base, reliquia, doppia firma", () => {
  prova([FINEST, "1", "Pilota Uno", ""], ["2030 Topps Finest F1 Pilota Uno #1 Scuderia Prova", "2030 Topps Finest Formula 1 Pilota Uno Common #1"],
    [["2030 Topps Finest F1 Pilota Uno Refractor #1", "parallela"], ["2030 Topps Chrome F1 Pilota Uno #1", "set"]]);
  prova([FINEST, "", "Pilota Uno", "F1R-PU"], ["2030 Topps Finest F1 Pilota Uno F1 Relic #F1R-PU"], [["2030 Topps Finest F1 Pilota Uno Raceday Relic #RR-PU", "versione"]]);
  prova([FINEST, "", "Pilota Uno / Pilota Due", "FDS-UD /5"], ["2030 Topps Finest F1 Pilota Uno Pilota Due Dual Auto 2/5 #FDS-UD"],
    [["2030 Topps Finest F1 Pilota Uno Pilota Due Dual Auto 2/5 #FDS-UT", "versione"]]);
});

test("limiti conosciuti della regola (per accorgersene se cambiano)", () => {
  // Il numero attaccato alla tiratura si legge come «12/299»: scartata anche la carta giusta.
  assert.equal(esito(CHROME, "12", "Mario Prova", "Purple /299", "2030-31 Topps Chrome Bundesliga Mario Prova Purple #12 /299"), "numero");
  // Una parallela dal nome che la regola non conosce passa per la carta normale.
  assert.equal(esito(CHROME, "12", "Mario Prova", "", "2030-31 Topps Chrome Bundesliga Mario Prova Checkerboard #12"), null);
  // Due parallele con la stessa parola e la stessa tiratura non si distinguono.
  assert.equal(esito(CHROME, "12", "Mario Prova", "Purple /299", "2030-31 Topps Chrome Bundesliga Mario Prova #12 Purple Wave /299"), null);
});
