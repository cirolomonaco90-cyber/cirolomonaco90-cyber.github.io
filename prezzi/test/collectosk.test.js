// Test del lettore di Collectosk. Le pagine qui sotto sono INVENTATE (stessa struttura HTML del sito, nomi di fantasia): i
// contenuti veri del sito non vanno mai nel repository. Nessuna richiesta vera: rete, orologio e attese sono finti.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import {
  AGENTE, MAPPA, PAUSA_MS, ROBOTS, ambito, berlino, confermaSport, entita, fileIndice, fileNomi, fileProdotto, inFinestra, haTitolo, leggiCarta,
  leggiMappa, leggiNota, leggiPagina, leggiParallela, leggiRobots, mappeArticoli, nomePulito, numerazione, paginaDi, paginaDiVerifica, piano, slugDi, stagione,
} from "../src/collectosk-regole.js";
import { chiudi, impronta, leggiStato, locale, notte, numeri, rifai, statoSenza } from "../src/collectosk.js";

// --- Pagine inventate ---------------------------------------------------------------------------------------------------

let prossimo = 5000;
const carta = (testo, extra = "", id = prossimo++) => `<span class="sac-card-entry" data-sac-card-id="${id}" data-sac-product-ids="1,2">${testo}${extra}</span><br>`;
const icona = (alt) => `<img decoding="async" src="https://www.collectosk.com/x.avif" class="sac-card-badge-icon" alt=" ${alt}" />`;
const conto = (n) => `<div class="sac-card-count"><strong data-sac-card-count data-sac-card-count-original-text="${n} Card${n === 1 ? "" : "s"}" data-sac-card-label-single="Card">${n} Cards</strong> <span class="sac-pack-meta">(<span class="sac-pack-odds-value">1:100</span> packs)</span></div>`;
const foto = (nome) => `<div class="sac-sample-image"><picture><source type="image/avif" srcset="https://www.collectosk.com/wp-content/uploads/soccer/${nome}-68x96.avif 68w"><img src="https://www.collectosk.com/wp-content/uploads/soccer/${nome}-275x384.avif" width="275" height="384" alt="Prova > esempio" loading="lazy"></picture></div>`;
const parallele = (...v) => `<div class="sac-parallel-block"><div class="sac-parallel-title">Parallels</div><div class="sac-parallel-empty" hidden>No parallels for the selected products.</div><div class="sac-parallel-list">${v.map((x) => `<span class="sac-parallel-item" data-sac-product-ids="1">•<strong>${x}</strong></span> <span class="sac-parallel-odds">(<span class="sac-pack-odds-value">HO 1:24</span> packs)</span><br>`).join("")}</div></div>`;
const insieme = (titolo, dentro, h = "h3") => `<div class="sac-checklist-set" data-sac-product-ids="1"><${h}>${titolo}</${h}>${dentro}</div>`;
const lista = (...c) => `<div class="sac-cardlist">${c.join("")}</div>`;
const scheda = (nome, dentro) => `<div class="sac-checklist-tab-content" data-tab="${nome}" id="sac-tab-${nome}" style="">${dentro}</div>`;

function pagina({ slug = "2030-31-topps-prova-soccer-cards", titolo = "2030-31 TOPPS Prova Lega Soccer Cards", sezione = "Soccer Season 2030/31",
  tag = ["Soccer", "Topps"], id = 9001, uscita = "2031-02-03", schede, prodotti = ["2030-31 TOPPS Prova Lega Soccer Cards Hobby Box", "Mini-Tin &#8211; Blu"] }) {
  return `<!DOCTYPE html><html lang="en-US"><head><title>${titolo} &#8211; collectosk</title><link rel="canonical" href="${paginaDi(slug)}">
<meta property="article:section" content="${sezione}">${tag.map((t) => `<meta property="article:tag" content="${t}">`).join("")}
<style>.sac-card-entry{color:red}</style><script>if (1 < 2) document.querySelectorAll(".sac-card-entry").forEach(e => "</div>");</script></head>
<body><!-- <span class="sac-card-entry" data-sac-card-id="1">99 Commento</span> --><h1 class="entry-title" itemprop="headline">${titolo}</h1>
<span class="ast-terms-link"><a href="#">${sezione}</a></span>
<span class="sac-release-meta"><span class="sac-release-label">Release Date:</span> <time datetime="${uscita}">x</time></span>
<article class="sac-collection-fact sac-collection-fact--category"><strong class="sac-collection-fact__value">${sezione.split(" ")[0]}</strong></article>
<p>Testo descrittivo che non deve uscire.
${prodotti.map((p) => `<div class="sac-product-item"><h3 class="sac-product-title">${p}</h3><p class="sac-product-msrp">RRP: 9.99 €</p></div>`).join("")}
<div class="sac-checklist checkliste notranslate" data-collection-id="${id}"><details><p>Filtri</p></details>${schede}</div></body></html>`;
}

/** Tutte le forme viste nelle pagine vere, con nomi di fantasia. */
function paginaCompleta() {
  prossimo = 5000;
  return pagina({
    schede:
      scheda("base", insieme("Base Set", conto(5) + foto("base") + parallele("Refractor", "Purple &ndash; /299", "SuperFractor – 1/1") +
        insieme("Common", conto(3) + parallele("Aqua – /1.000") + lista(
          carta("1 Ugo D&#8217;Esempio (FC Prova)"), carta("2 Ivo Finto (1. FC Finta 1846)", icona("RC")), carta("3 Ada Campione")), "h4") +
        insieme("Rare", conto(2) + lista(carta("4 Leo Auto (Scuderia) - Cars", icona("RC")), carta("5 Ozan&nbsp;Vero&nbsp; (FC Prova)")), "h4"))) +
      scheda("inserts", insieme("Titani", conto(3) + lista(carta("TI-1 Ugo D’Esempio (FC Prova)"), carta("TI_AL Ivo Finto (FC Prova)"), carta("TI-McX Ada Campione / Leo Auto (FC Prova)")))) +
      scheda("auto", insieme("Firme", conto(2) + lista(carta("Zed Senzanumero (FC Prova)"), carta("Al Terzo (AC Fantasia)", icona("MA Debut")))) +
        insieme("Fulmine", conto(1) + lista(carta("FULMINE Rino Fulmine (FC Prova)")))) +
      scheda("rel", insieme("Maglie", conto(4) + lista(carta("JR-AS Al Terzo (AC Fantasia) – /250"), carta("JR-UD Ugo D’Esempio (FC Prova) – 1/1", icona("MA Debut")),
        carta("JR-AB Ada Campione (FC Prova) / Ivo Finto (AC Fantasia) – /25"), carta("JR-ZZ Ada Campione – /10")))) +
      scheda("limited", insieme("Edizioni limitate", conto(9) + lista(
        carta('LE1 Rino Fulmine (FC Prova) <span class="sac-card-product-excl">Starterpack only</span>'),
        carta('LE2 Al Terzo (AC Fantasia) <span class="sac-card-note"><span translate="yes">Rivista Prova 12/25 - EVT 01.02.2031</span></span>')))),
  });
}

/** Il gioco di carte: gruppi con h3, sottoinsiemi con h4, squadre a blocchi, parallele di più sottoinsiemi scritte una volta. */
function paginaGioco() {
  prossimo = 7000;
  return pagina({
    slug: "topps-prova-match-attax-2030-31-trading-card-game", titolo: "TOPPS Prova Match Attax 2030/31 Trading Card Game", id: 9002, tag: ["Topps"],
    schede: scheda("base",
      `<h3>Carte base & speciali</h3><div class="sac-summary-block"><ul><li class="sac-summary-parent"><strong>Loghi</strong> (4 Cards)</li><li class="sac-summary-parent"><strong>Giocatori</strong> (5 Cards – 1:2 packs)</li></ul></div>
      <div class="sac-parallel-group">${parallele("Blue – /150", "Gold FoilFractor – 1/1").replace('<div class="sac-parallel-empty"', '<div class="sac-parallel-sources"><em>Loghi · Giocatori · Mai Vista</em></div><div class="sac-parallel-empty"')}</div>` +
      insieme("Loghi", conto(4) + lista(carta("1 FC Prova"), carta("2 1. FC Finta 1846"), carta("3 TSG 1899 Inventata"), carta("4 AC Fantasia")), "h4") +
      `<div class="sac-checklist-set"><h3>Squadre</h3>${conto(5)}<div class="sac-cardlist"><div class="sac-sticker-team"><h4><img src="x.svg" alt="" class="sac-team-logo" /> FC Prova</h4><p><strong>3 Cards</strong></p>${carta("5 Ugo D’Esempio")}${carta("6 Ivo Finto", icona("MA Debut"))}${carta("7 Leo Auto (AC Fantasia)")}</div><div class="sac-sticker-team"><h4>AC Fantasia</h4>${carta("8 Al Terzo")}${carta("9 Ada Campione")}</div></div></div>` +
      '<div class="sac-parallel-group"></div>' +
      insieme("Icone", conto(2) + lista(carta("10 Ugo D’Esempio (FC Prova) - Bronze", icona("MA Debut")), carta("11 Ugo D’Esempio (FC Prova) - Silver")), "h4") +
      "<h3>Carte extra</h3>" + insieme("Tattica", conto(1) + lista(carta("T1 Carta Tattica")), "h4")),
  });
}
const tutte = (p) => p.sottoinsiemi.flatMap((s) => s.carte);
const una = (p, numero) => tutte(p).find((c) => c.numero === numero);

// --- Lettura --------------------------------------------------------------------------------------------------------------

test("una pagina completa: titolo, date, confezioni, sottoinsiemi, parallele e carte di ogni forma", () => {
  const p = leggiPagina(paginaCompleta(), "2030-31-topps-prova-soccer-cards");
  assert.equal(p.id, 9001);
  assert.equal(p.nome, "2030-31 Topps Prova Lega Soccer Cards");
  assert.equal(p.sport, "calcio");
  assert.equal(p.stagione, "2030-31");
  assert.equal(p.uscita, "2031-02-03");
  assert.deepEqual(p.confezioni, ["Hobby Box", "Mini-Tin – Blu"]);
  assert.equal(p.copertina, "https://www.collectosk.com/wp-content/uploads/soccer/base-275x384.avif");
  assert.deepEqual(p.sottoinsiemi.map((s) => [s.scheda, s.titolo, s.dichiarate, s.carte.length]), [
    ["base", "Base Set · Common", 3, 3], ["base", "Base Set · Rare", 2, 2], ["inserts", "Titani", 3, 3], ["auto", "Firme", 2, 2],
    ["auto", "Fulmine", 1, 1], ["rel", "Maglie", 4, 4], ["limited", "Edizioni limitate", 9, 2],
  ]);
  // Le parallele del sottoinsieme di fuori valgono anche per quelli dentro.
  assert.deepEqual(p.sottoinsiemi[0].parallele, [{ nome: "Aqua", tiratura: 1000 }, { nome: "Refractor", tiratura: null }, { nome: "Purple", tiratura: 299 }, { nome: "SuperFractor", tiratura: 1 }]);
  assert.equal(p.sottoinsiemi[1].parallele.length, 3);
  assert.equal(p.paralleleLette, 4);
  const c = (n) => { const { id, ...x } = una(p, n); assert.ok(id > 0); return x; };
  const base = { rookie: false, tiratura: null, testo: "" };
  assert.deepEqual(c("1"), { ...base, numero: "1", nome: "Ugo D’Esempio", squadra: "FC Prova" });
  assert.deepEqual(c("2"), { ...base, numero: "2", nome: "Ivo Finto", squadra: "1. FC Finta 1846", rookie: true });
  assert.deepEqual(c("3"), { ...base, numero: "3", nome: "Ada Campione", squadra: "" });
  assert.deepEqual(c("4"), { ...base, numero: "4", nome: "Leo Auto", squadra: "Scuderia", rookie: true, testo: "Cars" });
  assert.equal(c("5").nome, "Ozan Vero");
  assert.equal(c("TI_AL").nome, "Ivo Finto");
  assert.equal(c("TI-McX").nome, "Ada Campione / Leo Auto");
  assert.equal(c("FULMINE").nome, "Rino Fulmine");
  assert.deepEqual(p.sottoinsiemi[3].carte.map((x) => [x.numero, x.nome, x.squadra, x.testo]), [["", "Zed Senzanumero", "FC Prova", ""], ["", "Al Terzo", "AC Fantasia", "MA Debut"]]);
  assert.equal(c("JR-AS").tiratura, 250);
  assert.deepEqual([c("JR-UD").tiratura, c("JR-UD").testo], [1, "MA Debut"]);
  assert.deepEqual([c("JR-AB").nome, c("JR-AB").squadra, c("JR-AB").tiratura], ["Ada Campione / Ivo Finto", "FC Prova / AC Fantasia", 25]);
  assert.deepEqual([c("JR-ZZ").nome, c("JR-ZZ").tiratura], ["Ada Campione", 10]);
  assert.equal(c("LE1").testo, "Starterpack only");
  assert.deepEqual([c("LE2").testo, c("LE2").tiratura], ["Rivista Prova 12/25 - EVT 01.02.2031", null]);
  // Un totale che non torna si segnala (9 dichiarate, 2 lette) e il prodotto resta.
  assert.equal(p.avvisi.totaliDiversi, 1);
  assert.ok(tutte(p).every((x) => x.nome));
  assert.equal(new Set(tutte(p).map((x) => x.id)).size, tutte(p).length);
});

test("il gioco di carte: gruppi, squadre a blocchi, loghi dei club, parallele in comune", () => {
  const p = leggiPagina(paginaGioco(), "topps-prova-match-attax-2030-31-trading-card-game");
  assert.deepEqual(p.sottoinsiemi.map((s) => [s.gruppo, s.titolo, s.carte.length, s.parallele.length]), [
    ["Carte base & speciali", "Loghi", 4, 2],
    ["Carte base & speciali", "Giocatori", 5, 2], // titolo «Squadre» sulla pagina: il nome vero è nel riepilogo (5 carte, solo lui)
    ["Carte base & speciali", "Icone", 2, 0],
    ["Carte extra", "Tattica", 1, 0],
  ]);
  assert.equal(p.avvisi.paralleleSenzaSottoinsieme, 1); // «Mai Vista»
  assert.deepEqual(p.sottoinsiemi[0].carte.map((c) => [c.numero, c.nome, c.squadra]), [["1", "FC Prova", ""], ["2", "1. FC Finta 1846", ""], ["3", "TSG 1899 Inventata", ""], ["4", "AC Fantasia", ""]]);
  assert.deepEqual(p.sottoinsiemi[1].carte.map((c) => c.squadra), ["FC Prova", "FC Prova", "AC Fantasia", "AC Fantasia", "AC Fantasia"]);
  assert.equal(una(p, "10").testo, "Bronze · MA Debut");
  assert.equal(una(p, "T1").nome, "Carta Tattica");
  assert.equal(p.avvisi.totaliDiversi, 0);
});

const nota = (n, testo) => conto(n).replace("</div>", `<br><span translate="yes">${testo}</span></div>`);

test("note sulla versione normale: tiratura del sottoinsieme, solo parallele, note mai viste contate", () => {
  assert.deepEqual(["Standard version numbered to /5", "Standard version numbered to 1/1", "Standard version numbered to /1,000.", "No standard version, only Parallels",
    "Standard version differently numbered", "Standard version comes with a twist"].map(leggiNota), [{ tiratura: 5 }, { tiratura: 1 }, { tiratura: 1000 }, { assente: true }, {}, null]);
  prossimo = 6000;
  const p = leggiPagina(pagina({ schede: scheda("rel",
    insieme("Pezzi unici", nota(1, "Standard version numbered to 1/1") + lista(carta("PU-UD Ugo Dato (FC Prova)"))) +
    insieme("Doppie", nota(2, "Standard version numbered to /5") + lista(carta("DO-UD Ugo Dato (FC Prova)"), carta("DO-IF Ivo Finto (FC Prova) – /3"))) +
    insieme("Solo colori", nota(1, "No standard version, only Parallels") + parallele("Gold – /50") + lista(carta("SC-UD Ugo Dato (FC Prova)"))) +
    insieme("Diverse", nota(1, "Standard version differently numbered") + lista(carta("DI-UD Ugo Dato (FC Prova) – /7"))) +
    insieme("Strana", nota(1, "Something else") + lista(carta("ST-UD Ugo Dato (FC Prova)")))) +
    scheda("base", insieme("Fuori", nota(1, "Standard version numbered to /99") + insieme("Dentro", conto(1) + lista(carta("1 Ugo Dato (FC Prova)")), "h4"))) }), "2030-31-topps-prova-soccer-cards");
  assert.deepEqual(fileProdotto(p).b.map((b) => [b.n, b.r, b.x, b.q]), [["Pezzi unici", 1, undefined, 1], ["Doppie", 5, undefined, 2], ["Solo colori", undefined, 1, 1],
    ["Diverse", undefined, undefined, 1], ["Strana", undefined, undefined, 1], ["Fuori · Dentro", 99, undefined, 1]]);
  assert.deepEqual(p.sottoinsiemi[1].carte.map((c) => c.tiratura), [null, 3]); // la sua vince su quella del sottoinsieme
  assert.equal(p.avvisi.noteNonRiconosciute, 1);
});

test("riquadri per squadra: il titolo vero viene dal riepilogo solo se è uno solo, mai da una voce che ne raccoglie altre", () => {
  const squadre = (titolo, a) => `<div class="sac-checklist-set"><h3>${titolo}</h3>${conto(2)}<div class="sac-sticker-team"><h4>FC Prova</h4>${carta(`${a} Ugo Dato`)}${carta(`${a + 1} Ivo Finto`)}</div></div>`;
  const voce = (n, q, c = "parent") => `<li class="sac-summary-${c}"><strong>${n}</strong> (${q} Cards)</li>`;
  const titoli = (riepilogo, corpo) => leggiPagina(pagina({ schede: scheda("base", `<ul>${riepilogo}</ul>${corpo}`) }), "2030-31-topps-prova-soccer-cards").sottoinsiemi.map((x) => x.titolo);
  assert.deepEqual(titoli(voce("Giocatori", 2) + voce("Altro", 9), squadre("Squadre", 1)), ["Giocatori"]);
  assert.deepEqual(titoli(voce("Giocatori", 2) + voce("Stelle", 2), squadre("Squadre", 1)), ["Squadre"]); // due nomi possibili
  assert.deepEqual(titoli(voce("Giocatori", 2), squadre("Squadre", 1) + squadre("Club", 3)), ["Squadre", "Club"]); // due sottoinsiemi possibili
  assert.deepEqual(titoli(voce("Squadre", 2) + voce("Stelle", 2), squadre("Squadre", 1)), ["Squadre"]); // il titolo è già giusto
  assert.deepEqual(titoli(voce("Raccolta", 2) + voce("Una", 1, "child") + voce("Due", 1, "child"), squadre("Squadre", 1)), ["Squadre"]);
});

test("carte: casi difficili", () => {
  const l = (t, modo = "codice") => { const c = leggiCarta(t, modo); return [c.numero, c.nome, c.squadra, c.tiratura, c.testo]; };
  assert.deepEqual(l("12 Paco (Pancho) Finto (FC Prova (Donne))"), ["12", "Paco (Pancho) Finto", "FC Prova (Donne)", null, ""]);
  assert.deepEqual(l("1. FC Finta 1846", ""), ["", "1. FC Finta 1846", "", null, ""]);
  assert.deepEqual(l("Jan-Niklas Prova (FC Prova)"), ["", "Jan-Niklas Prova", "FC Prova", null, ""]);
  assert.deepEqual(l("7 Ugo Aperta (FC Prova"), ["7", "Ugo Aperta (FC Prova", "", null, ""]);
  assert.deepEqual(l("9 Ugo Prova (FC Prova) - Gold – /50"), ["9", "Ugo Prova", "FC Prova", 50, "Gold"]);
  assert.deepEqual(l("9 (FC Prova)"), ["9", "(FC Prova)", "", null, ""]); // mai un nome vuoto
  assert.deepEqual(l("ITA 5 Ugo Prova", "doppio"), ["ITA 5", "Ugo Prova", "", null, ""]);
  // Più persone: squadre diverse nell'ordine delle persone, doppioni compresi; squadre uguali una volta sola.
  assert.deepEqual(l("1 Uno (FC Prova) / Due (AC Fantasia) / Tre (FC Prova) – /10"), ["1", "Uno / Due / Tre", "FC Prova / AC Fantasia / FC Prova", 10, ""]);
  assert.deepEqual(l("1 Uno (FC Prova) / Due (FC Prova)"), ["1", "Uno / Due", "FC Prova", null, ""]);
  // Un nome composto in maiuscolo non è il numero della carta; una sigla vera sì.
  assert.deepEqual(l("JAN-NIKLAS PROVA (SC Prova)", ""), ["", "JAN-NIKLAS PROVA", "SC Prova", null, ""]);
  assert.deepEqual(l("LUC-ANDRE PROVA (SC Prova)", ""), ["", "LUC-ANDRE PROVA", "SC Prova", null, ""]);
  assert.deepEqual(l("DBCRA-UD Ugo Dato (SC Prova)", ""), ["DBCRA-UD", "Ugo Dato", "SC Prova", null, ""]);
  assert.deepEqual(l("AUTOGRAFI-12 UGO DATO", ""), ["AUTOGRAFI-12", "UGO DATO", "", null, ""]);
  assert.equal(numerazione(["JAN-NIKLAS PROVA (SC Prova)"]), "");
  assert.equal(numerazione(["AB-UD UGO DATO", "AB-IF IVO FINTO"]), "codice");
  assert.equal(numerazione(["ITA 5 Ugo Prova", "ITA 6 Ivo Finto"]), "doppio");
  assert.equal(numerazione(["FC Prova", "SV 98 Inventata", "AC Fantasia"]), "");
  assert.equal(numerazione(["JJ Prova (FC Prova)"]), "");
  assert.equal(numerazione(["UD Ugo Dato", "IF Ivo Finto"]), "sigla");
  assert.equal(numerazione(["UD Prova Calcio", "IF Fantasia Club"]), "");
  assert.deepEqual(leggiParallela("•Gold /50"), { nome: "Gold", tiratura: 50 });
  assert.deepEqual(leggiParallela("X-Fractor"), { nome: "X-Fractor", tiratura: null });
  assert.deepEqual(leggiParallela("Lastre – 4x 1/1"), { nome: "Lastre – 4x", tiratura: 1 });
  assert.deepEqual(leggiParallela("Pacchetto 12/25"), { nome: "Pacchetto 12/25", tiratura: null });
});

test("carte senza id o con un id ripetuto; carte fuori da ogni sottoinsieme", () => {
  const h = pagina({ schede: scheda("base", `<h3>Sciolte</h3>${lista(carta("1 Ugo Uno", "", ""), carta("2 Ivo Due", "", 77), carta("3 Ada Tre", "", 77))}`) });
  const p = leggiPagina(h, "2030-topps-prova-soccer-cards");
  assert.equal(p.sottoinsiemi[0].titolo, "Sciolte");
  assert.ok(p.sottoinsiemi[0].carte[0].id < 0);
  assert.equal(p.sottoinsiemi[0].carte.length, 2);
  assert.deepEqual([p.avvisi.senzaId, p.avvisi.idRipetuti], [1, 1]);
  assert.equal(leggiPagina(h, "2030-topps-prova-soccer-cards").sottoinsiemi[0].carte[0].id, p.sottoinsiemi[0].carte[0].id);
});

test("pagine senza elenco o rotte: null, nessun errore", () => {
  for (const h of ["", "<", "<div", "<h1 class='entry-title'>X</h1>", "<div a=\"<b <<< >", null]) assert.equal(leggiPagina(h, "x"), null);
  assert.deepEqual(["", "<h1 class='entry-title'> </h1>", "<h1 class='entry-title'>X</h1>"].map(haTitolo), [false, false, true]);
  assert.equal(entita("&amp;#8211; &#x2013; &euml; &boh; &#0;"), "&#8211; – ë &boh; ");
  assert.equal(nomePulito("2030 TOPPS NOW Prova – collectosk"), "2030 Topps NOW Prova");
});

test("lo sport lo conferma la pagina", () => {
  const s = (x) => confermaSport({ slug: "", titolo: "", ...x }).sport;
  assert.equal(s({ categoria: ["Soccer Season 2030/31"] }), "calcio");
  assert.equal(s({ categoria: ["Racing Season 2030", "Formula 1"] }), "f1");
  assert.equal(s({ categoria: ["Racing Season 2030"], titolo: "2030 Topps F1 Turbo Attax" }), "f1");
  assert.equal(s({ categoria: ["Racing Season 2030"], titolo: "2030 Topps Williams Racing Cards" }), "f1");
  assert.equal(s({ categoria: ["Racing Season 2030"], titolo: "2030 Topps Nascar" }), null);
  assert.equal(s({ categoria: ["Football Season 2030"], titolo: "2030 Topps Chrome" }), null);
  assert.equal(s({ categoria: [], titolo: "2030 Topps Soccer" }), null);
});

// --- Ambito, mappa, robots, orari -----------------------------------------------------------------------------------------------

test("quali pagine: solo prodotti Topps di calcio e Formula 1, e si dice perché", () => {
  const dentro = (s, cartella) => { const a = ambito(s, cartella); return a.dentro ? a.sport : a.motivo; };
  assert.equal(dentro("2030-31-topps-chrome-prova-soccer-cards"), "calcio");
  assert.equal(dentro("topps-bundesliga-match-attax-extra-2030-31-trading-card-game"), "calcio");
  assert.equal(dentro("topps-uefa-euro-2032-sticker"), "calcio");
  assert.equal(dentro("2030-31-topps-paris-saint-germain-official-fan-set"), "calcio");
  assert.equal(dentro("topps-on-demand-uefa-2030-31-football-festival-by-prova-soccer-cards"), "calcio");
  assert.equal(dentro("topps-f1-turbo-attax-2030-trading-card-game"), "f1");
  assert.equal(dentro("2030-topps-bwt-alpine-formula-one-team-season-review-racing-cards"), "f1");
  assert.deepEqual(ambito("2030-topps-williams-racing-cards"), { dentro: true, sport: "f1", motivo: "scuderia di Formula 1", dubbio: true });
  assert.equal(dentro("2030-topps-nascar-racing-cards"), "corse, non Formula 1");
  assert.equal(dentro("2030-31-topps-nft-prova-digital-soccer-cards"), "carte digitali");
  assert.equal(dentro("2030-topps-boh-racing-cards"), "corse, Formula 1 non scritta");
  assert.equal(dentro("2030-topps-prova-team-set-cards", "soccer"), "calcio");
  assert.equal(dentro("2030-topps-prova-team-set-cards"), "sport non riconosciuto");
  assert.equal(dentro("2030-topps-chrome-nfl-football-cards"), "football americano");
  assert.equal(dentro("2030-topps-chrome-tennis-cards"), "tennis");
  assert.equal(dentro("2030-topps-chrome-star-wars-trading-cards"), "spettacolo");
  assert.equal(dentro("2030-topps-team-gb-multisport-cards"), "olimpiadi o più sport");
  assert.equal(dentro("topps-sichert-sich-die-bundesliga-rechte-bis-2030"), "notizia, non un prodotto");
  assert.equal(dentro("2030-31-panini-prizm-premier-league-soccer-cards"), "non è Topps");
  assert.equal(slugDi("https://www.collectosk.com/2030-topps-prova/"), "2030-topps-prova");
  for (const u of ["https://www.collectosk.com/", "https://www.collectosk.com/a/b/", "https://altro.com/2030-topps/", "https://www.collectosk.com/2030-topps/?a=1", "http://www.collectosk.com/2030-topps/"]) assert.equal(slugDi(u), null);
});

test("stagione dall'indirizzo, poi dalla categoria", () => {
  assert.equal(stagione("2030-31-topps-prova"), "2030-31");
  assert.equal(stagione("topps-prova-2030-31-sticker"), "2030-31");
  assert.equal(stagione("2030-topps-prova"), "2030");
  assert.equal(stagione("2024-topps-prova-triplete-2008-09-soccer-cards"), "2024");
  assert.equal(stagione("topps-prova-22-soccer-cards", "Soccer Season 2029/30"), "2029-30");
  assert.equal(stagione("topps-1999-00-prova"), "1999-00");
  assert.equal(stagione("topps-prova"), null);
});

const PAGINE = (voci) => `<?xml version="1.0"?><urlset xmlns="x">${voci.map(([s, lm, c]) => `<url>\n<loc>https://www.collectosk.com/${s}/</loc>\n${lm ? `<lastmod>${lm}</lastmod>` : ""}${c ? `<image:image><image:loc><![CDATA[https://www.collectosk.com/wp-content/uploads/${c}/x.avif]]></image:loc></image:image>` : ""}</url>`).join("")}</urlset>`;
const INDICE = (lm, altre = "") => `<?xml version="1.0"?><sitemapindex xmlns="x"><sitemap><loc>https://www.collectosk.com/post-sitemap1.xml</loc><lastmod>${lm}</lastmod></sitemap><sitemap><loc>https://www.collectosk.com/page-sitemap1.xml</loc></sitemap>${altre}</sitemapindex>`;

test("mappa del sito: indice, pagine, cartella dell'immagine, mappa troncata", () => {
  assert.deepEqual(mappeArticoli(leggiMappa(INDICE("A")).voci), [{ loc: "https://www.collectosk.com/post-sitemap1.xml", lastmod: "A" }]);
  const m = leggiMappa(PAGINE([["2030-topps-a", "2030-01-01", "soccer"], ["b", ""]]));
  assert.deepEqual(m, { indice: false, voci: [{ loc: "https://www.collectosk.com/2030-topps-a/", lastmod: "2030-01-01", cartella: "soccer" }, { loc: "https://www.collectosk.com/b/", lastmod: "", cartella: "" }] });
  assert.equal(leggiMappa("<html>no</html>"), null);
  assert.equal(leggiMappa(PAGINE([["a-b-c", "x"]]).replace("</urlset>", "")), null);
});

test("robots.txt: gruppi, jolly, fine dell'indirizzo, regola più lunga", () => {
  const r = leggiRobots("User-agent: Altro\nDisallow: /\n\nUser-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\nDisallow: /*/view/ # vista\nDisallow: /*?*sac_ref=\nDisallow: /*.pdf$\nDisallow:\n\nSitemap: https://x/s.xml");
  assert.equal(r("/2030-topps-prova/"), true);
  assert.equal(r("/wp-admin/x"), false);
  assert.equal(r("/wp-admin/admin-ajax.php"), true);
  assert.equal(r("/a/view/"), false);
  assert.equal(r("/a/?x=1&sac_ref=2"), false);
  assert.equal(r("/a.pdf"), false);
  assert.equal(r("/a.pdf?x"), true);
  // Un gruppo per noi vale al posto di quello generale; due agenti sullo stesso gruppo.
  const n = leggiRobots("User-agent: *\nDisallow:\nUser-agent: GPTBot\nUser-agent: CollectorOneBot/1.0\nDisallow: /");
  assert.equal(n("/2030-topps-prova/"), false);
  assert.equal(leggiRobots("")("/x"), true);
});

test("orario concordato: 04:00-05:50 a Berlino, inverno ed estate", () => {
  const f = (t) => inFinestra(Date.parse(t));
  assert.deepEqual(["2026-12-23T02:59:59Z", "2026-12-23T03:00:00Z", "2026-12-23T04:49:59Z", "2026-12-23T04:50:00Z"].map(f), [false, true, true, false]);
  assert.deepEqual(["2027-07-01T01:59:59Z", "2027-07-01T02:00:00Z", "2027-07-01T03:49:59Z", "2027-07-01T03:50:00Z"].map(f), [false, true, true, false]);
  assert.deepEqual(berlino(Date.parse("2026-12-22T23:30:00Z")), { giorno: "2026-12-23", minuti: 30 });
});

test("piano: prima le mai lette dalla più recente, poi le cambiate, nei posti che ci sono", () => {
  const p = { "2029-topps-a": { lm: "1" }, "2030-topps-b": { lm: "1" }, "2030-topps-a": { lm: "1" }, "2028-topps-c": { lm: "9", letto: "1" }, "2028-topps-d": { lm: "5", letto: "1" },
    "2028-topps-e": { lm: "1", letto: "1" }, "2031-topps-via": { lm: "1", via: true } };
  assert.deepEqual(piano(p), ["2030-topps-a", "2030-topps-b", "2029-topps-a", "2028-topps-d", "2028-topps-c"]);
  assert.deepEqual(piano(p, 2), ["2030-topps-a", "2030-topps-b"]);
  assert.deepEqual(piano(p, -3), []);
});

test("pagina di verifica riconosciuta", () => {
  assert.equal(paginaDiVerifica("<title>Just a moment...</title>"), true);
  assert.equal(paginaDiVerifica(paginaCompleta()), false);
  assert.equal(paginaDiVerifica(paginaCompleta(), new Headers({ "cf-mitigated": "challenge" })), true);
});

// --- File pubblici ----------------------------------------------------------------------------------------------------------------

test("file pubblico del prodotto: il formato scritto in testa a collectosk-regole.js, e niente di più", () => {
  const f = fileProdotto(leggiPagina(paginaCompleta(), "2030-31-topps-prova-soccer-cards"));
  assert.deepEqual(Object.keys(f), ["v", "id", "n", "s", "a", "u", "d", "f", "t", "b"]);
  assert.deepEqual(f.t, ["FC Prova", "1. FC Finta 1846", "Scuderia", "AC Fantasia", "FC Prova / AC Fantasia"]);
  assert.deepEqual(f.b[0].c, [[5000, "1", "Ugo D’Esempio", 0], [5001, "2", "Ivo Finto", 1, 1], [5002, "3", "Ada Campione"]]);
  assert.deepEqual(f.b[0].p, [["Aqua", 1000], ["Refractor"], ["Purple", 299], ["SuperFractor", 1]]);
  assert.deepEqual(f.b[5].c.at(-1).slice(1), ["JR-ZZ", "Ada Campione", -1, 0, 10]);
  const testo = JSON.stringify(f);
  for (const no of ["descrittivo", "1:24", "9.99", "RRP", "TOPPS", "<", "avif"]) assert.ok(!testo.includes(no), no);
});

test("indice e nomi", () => {
  const i = fileIndice([{ id: 2, n: "B", s: "f1" }, { id: 1, n: "A", s: "calcio", a: "2029-30" }, { id: 3, n: "A", s: "calcio", a: "2030" }], "2030-01-01");
  assert.deepEqual(i.p.map((x) => x.id), [3, 1, 2]);
  assert.equal(i.fonte.n, "Collectosk");
  const n = fileNomi([{ id: 30, nomi: ["Zoé Prova", "__proto__"] }, { id: 7, nomi: ["Zoe Prova", "constructor"] }, { id: 9, nomi: ["Zoé Prova"] }]);
  assert.deepEqual(n, { v: 1, p: [7, 9, 30], n: ["__proto__", "constructor", "Zoé Prova"], r: [[2], [0], [0, 1, 2]] });
});

// --- La notte: rete, orologio e attese finti -----------------------------------------------------------------------------------------

const ROBOTS_OK = "User-agent: *\nDisallow: /wp-admin/\n";
const QUATTRO = Date.parse("2030-01-10T03:00:00Z"); // 04:00 a Berlino
const slugN = (i) => `2030-topps-prova-${String(i).padStart(3, "0")}-soccer-cards`;
const paginaN = (i, extra = {}) => pagina({ slug: slugN(i), titolo: `2030 TOPPS Prova ${i} Soccer Cards`, id: 100 + i, sezione: "Soccer Season 2030",
  schede: scheda("base", insieme("Base Set", conto(1) + foto(`foto-${i}`) + lista(carta(`1 Nome ${i} (FC Prova)`, "", 10_000 + i)))), ...extra });

/** Un sito finto con [n] pagine. [risposte] = { indirizzo: () => Response } sostituisce quelle normali. */
async function banco(n, { inizio = QUATTRO, risposte = {}, lentezza = 300 } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "collectosk-"));
  const b = { dir: path.join(dir, "privata"), out: path.join(dir, "pubblica"), ora: inizio, richieste: [], voci: [], risposte, lm: "M1", robots: ROBOTS_OK };
  b.voci = Array.from({ length: n }, (_, i) => [slugN(i), "L1", "soccer"]);
  b.nowFn = () => b.ora;
  b.sleepFn = async (ms) => { b.ora += ms; };
  const html = (x) => new Response(x, { headers: { "content-type": "text/html; charset=UTF-8" } });
  b.fetchFn = async (url, init) => {
    b.richieste.push({ url, t: b.ora, ua: init.headers["User-Agent"] });
    b.ora += lentezza;
    if (b.risposte[url]) return b.risposte[url]();
    if (url === ROBOTS) return new Response(b.robots);
    if (url === MAPPA) return new Response(INDICE(b.lm));
    if (url.endsWith("/post-sitemap1.xml")) return new Response(PAGINE([...b.voci, ["2030-panini-prova-soccer-cards", "L1"], ["2030-topps-prova-nfl-football-cards", "L1"]]));
    const m = /prova-(\d+)-soccer-cards\/$/.exec(url);
    if (m) return html(paginaN(Number(m[1])));
    if (url.endsWith(".avif")) return new Response("immagine", { headers: { "content-type": "image/avif" } });
    return new Response("no", { status: 404 });
  };
  b.giro = (x = {}) => notte({ ...b, ...x });
  b.stato = () => leggiStato(b.dir);
  b.pagineChieste = () => b.richieste.filter((r) => /soccer-cards\/$/.test(r.url)).length;
  return b;
}

test("prima notte: robots, mappe, pagine, copertine; ritmo, user-agent e file scritti", async () => {
  const b = await banco(3);
  const r = await b.giro();
  assert.deepEqual([r.esito, r.codice, r.richieste, r.lette, r.copertineLette], ["ok", 0, 9, 3, 3]);
  assert.deepEqual(b.richieste.slice(0, 4).map((x) => x.url), [ROBOTS, MAPPA, "https://www.collectosk.com/post-sitemap1.xml", paginaDi(slugN(0))]);
  assert.ok(b.richieste.every((x) => x.ua === AGENTE && AGENTE === "CollectorOneBot/1.0 (+https://collectorone.app)"));
  for (let i = 1; i < b.richieste.length; i++) assert.ok(b.richieste[i].t - b.richieste[i - 1].t >= PAUSA_MS);
  assert.ok(!b.richieste.some((x) => /panini|nfl/.test(x.url)));
  // Niente indice finché i file dei prodotti non sono davvero nello spazio pubblico.
  const n = await chiudi({ ...b, pubblicati: ["100", "101"], copertine: ["100"] });
  assert.deepEqual([n.prodotti, n.prodottiPubblici, n.daLeggere, n.copertine.pronte], [3, 2, 0, 1]);
  const indice = JSON.parse(await fs.readFile(path.join(b.out, "indice.json"), "utf8"));
  assert.deepEqual(indice.p.map((x) => [x.id, x.i ?? null]), [[100, "https://dati.collectorone.app/immagini/topps/sport/100.webp"], [101, null]]);
  assert.equal(indice.aggiornato, "2030-01-10");
  assert.ok((await fs.readdir(path.join(b.dir, "pagine"))).every((f) => f.endsWith(".html.gz")));
});

test("la notte dopo: mappa invariata = due richieste; una pagina cambiata = solo quella", async () => {
  const b = await banco(3);
  await b.giro();
  await chiudi({ ...b, pubblicati: ["100", "101", "102"] });
  b.richieste = [];
  b.ora = QUATTRO + 86_400_000;
  assert.equal((await b.giro()).richieste, 2);
  assert.deepEqual(b.richieste.map((x) => x.url), [ROBOTS, MAPPA]);
  await chiudi({ ...b });
  assert.equal(JSON.parse(await fs.readFile(path.join(b.out, "indice.json"), "utf8")).aggiornato, "2030-01-10"); // contenuto uguale
  b.richieste = [];
  b.ora = QUATTRO + 2 * 86_400_000;
  b.lm = "M2";
  b.voci[1][1] = "L2";
  b.voci.pop();
  assert.equal((await b.giro()).lette, 1);
  assert.equal(b.richieste.at(-1).url, paginaDi(slugN(1)));
  const s = await b.stato();
  assert.equal(s.pagine[slugN(1)].pub, true); // resta nell'indice mentre si ricarica
  assert.equal(s.pagine[slugN(1)].arr, true);
  assert.equal(numeri(s).avvisi.tolteDallaMappa, 1);
  assert.equal(numeri(s).prodotti, 3); // una pagina tolta dal sito non toglie il prodotto dal catalogo
});

test("mai più di 150 richieste a notte, nemmeno con un secondo giro; il resto la notte dopo", async () => {
  const b = await banco(200);
  const r = await b.giro();
  assert.deepEqual([r.richieste, r.lette, b.richieste.length, r.codice], [150, 147, 150, 0]);
  assert.ok(b.richieste.every((x) => inFinestra(x.t)));
  await b.giro();
  assert.equal(b.richieste.length, 150);
  b.ora = QUATTRO + 86_400_000;
  const d = await b.giro();
  // 53 pagine rimaste, poi le copertine coi posti che restano: 150 in tutto anche così (2 richieste: robots e indice).
  assert.deepEqual([d.richieste, d.lette, d.copertineLette], [150, 53, 95]);
  assert.equal(b.pagineChieste(), 200);
});

test("nessuna richiesta fuori orario, e alle 05:50 ci si ferma", async () => {
  for (const t of ["2030-01-10T02:59:00Z", "2030-01-10T04:50:00Z", "2030-01-10T12:00:00Z"]) {
    const b = await banco(3, { inizio: Date.parse(t) });
    const r = await b.giro();
    assert.deepEqual([b.richieste.length, r.codice, r.esito], [0, 0, "niente letto"]);
  }
  const b = await banco(200, { inizio: Date.parse("2030-01-10T04:45:00Z") });
  const r = await b.giro();
  assert.equal(r.motivo, "fuori dall'orario concordato");
  assert.ok(b.richieste.length > 20 && b.richieste.length < 32);
  assert.ok(b.richieste.every((x) => x.t < Date.parse("2030-01-10T04:50:00Z")));
});

test("al primo errore del sito ci si ferma senza riprovare; quello già letto resta; due notti di fila = errore", async () => {
  const guasti = {
    "HTTP 403": () => new Response("no", { status: 403 }), "HTTP 429": () => new Response("no", { status: 429 }), "HTTP 503": () => new Response("no", { status: 503 }),
    "pagina di verifica": () => new Response("<title>Just a moment...</title>"),
    "tempo scaduto": () => { throw new DOMException("x", "TimeoutError"); }, "rete assente": () => { throw new TypeError("fetch failed"); },
  };
  for (const [motivo, risposta] of Object.entries(guasti)) {
    const b = await banco(5, { risposte: { [paginaDi(slugN(2))]: risposta } });
    const r = await b.giro();
    assert.deepEqual([r.esito, r.motivo, r.codice, r.lette, b.richieste.length], ["fermato", motivo, 0, 2, 6], motivo);
    // Un altro giro la stessa notte non fa nessuna richiesta.
    const ancora = await b.giro();
    assert.deepEqual([b.richieste.length, ancora.esito, ancora.motivo, ancora.codice], [6, "fermato", motivo, 0]);
    b.ora = QUATTRO + 86_400_000;
    const seconda = await b.giro();
    assert.deepEqual([seconda.codice, seconda.nottiFallite, seconda.lette], [1, 2, 0]); // riparte da quella non letta
    b.ora = QUATTRO + 2 * 86_400_000;
    b.risposte = {};
    const terza = await b.giro();
    assert.deepEqual([terza.codice, terza.nottiFallite, terza.lette], [0, 0, 3]);
    assert.equal(b.pagineChieste(), 7);
  }
});

test("robots.txt: se non si legge, non è lui o vieta, nessun'altra richiesta", async () => {
  for (const f of [() => new Response("no", { status: 404 }), () => new Response("no", { status: 500 }), () => new Response("<html>ciao</html>"), () => new Response("User-agent: *\nDisallow: /\n"),
    () => new Response("User-agent: CollectorOneBot\nDisallow: /\n\nUser-agent: *\nDisallow:\n")]) {
    const b = await banco(3, { risposte: { [ROBOTS]: f } });
    const r = await b.giro();
    assert.deepEqual([b.richieste.length, r.esito], [1, "fermato"]);
  }
});

test("mappa rotta o troppo corta: ci si ferma e lo stato non perde le pagine", async () => {
  const b = await banco(6);
  await b.giro();
  b.ora = QUATTRO + 86_400_000;
  b.lm = "M2";
  b.voci = b.voci.slice(0, 2);
  assert.equal((await b.giro()).motivo, "mappa del sito troppo corta");
  assert.equal(Object.values((await b.stato()).pagine).filter((v) => v.via).length, 0);
});

test("pagina tolta (404) o spostata: si va avanti e non si richiede; senza carte o di un altro sport: fuori dal catalogo", async () => {
  const b = await banco(5, { risposte: {
    [paginaDi(slugN(0))]: () => new Response("no", { status: 404 }), [paginaDi(slugN(1))]: () => new Response(null, { status: 301, headers: { location: "https://altro.com/" } }),
    [paginaDi(slugN(2))]: () => new Response(paginaN(2, { schede: "" })), [paginaDi(slugN(3))]: () => new Response(paginaN(3, { sezione: "Tennis Season 2030", tag: ["Topps"] })),
  } });
  const r = await b.giro();
  assert.equal(r.esito, "ok");
  const n = numeri(await b.stato());
  assert.deepEqual([n.prodotti, n.daLeggere, n.avvisi.sparite, n.avvisi.senzaCarte, n.avvisi.nonConfermate], [1, 0, 2, 1, 1]);
  assert.ok(!b.richieste.some((x) => x.url.includes("altro.com")));
});

test("tre pagine di fila non riconosciute: il sito è cambiato, ci si ferma; una pagina letta prima non si perde", async () => {
  const strana = () => new Response("<html><h1>Altro</h1></html>");
  const b = await banco(6);
  await b.giro();
  b.ora = QUATTRO + 86_400_000;
  b.lm = "M2";
  b.voci.forEach((v) => { v[1] = "L2"; });
  for (let i = 0; i < 6; i++) b.risposte[paginaDi(slugN(i))] = strana;
  const r = await b.giro();
  assert.deepEqual([r.esito, r.lette], ["fermato", 3]);
  assert.equal(numeri(await b.stato()).prodotti, 6);
});

const dopo = (b, notti) => { b.ora = QUATTRO + notti * 86_400_000; b.richieste = []; };

test("articoli senza elenco di carte (uscite annunciate): si va avanti; venti di fila = il sito è cambiato, e la notte dopo si prosegue", async () => {
  const vuota = () => new Response("<html><h1 class='entry-title'>2030 Topps Prova Soccer Cards</h1><p>Checklist in arrivo</p></html>");
  const b = await banco(6);
  for (let i = 0; i < 4; i++) b.risposte[paginaDi(slugN(i))] = vuota;
  const r = await b.giro();
  assert.deepEqual([r.esito, r.nottiFallite, r.lette], ["ok", 0, 6]);
  assert.deepEqual([numeri(await b.stato()).prodotti, numeri(await b.stato()).avvisi.senzaCarte, numeri(await b.stato()).avvisi.illeggibili], [2, 4, 0]);
  // Una pagina che aveva le sue carte e perde l'elenco non toglie il prodotto dal catalogo.
  dopo(b, 1);
  b.lm = "M2"; b.voci[5][1] = "L2"; b.risposte[paginaDi(slugN(5))] = vuota;
  await b.giro();
  assert.deepEqual([numeri(await b.stato()).prodotti, numeri(await b.stato()).avvisi.nonRilette], [2, 1]);

  const c = await banco(30);
  for (let i = 0; i < 25; i++) c.risposte[paginaDi(slugN(i))] = vuota;
  const u = await c.giro();
  assert.deepEqual([u.esito, u.motivo, u.lette], ["fermato", "20 pagine di fila senza elenco di carte", 20]);
  dopo(c, 1);
  assert.deepEqual([(await c.giro()).lette, numeri(await c.stato()).prodotti], [10, 5]);
});

test("robots.txt vieta una pagina o le immagini: si saltano e il resto si legge; se poi le permette si leggono", async () => {
  const b = await banco(5);
  b.robots = `User-agent: *\nDisallow: /${slugN(1)}/\nDisallow: /*foto-2-\n`;
  const r = await b.giro();
  assert.deepEqual([r.esito, r.codice, r.nottiFallite, r.lette, r.copertineLette], ["ok", 0, 0, 4, 3]);
  assert.ok(!b.richieste.some((x) => x.url.includes(slugN(1)) || x.url.includes("foto-2-")));
  let n = numeri(await b.stato());
  assert.deepEqual([n.avvisi.vietate, n.daLeggere, n.copertine.daCopiare], [2, 0, 0]);
  dopo(b, 1);
  b.robots = ROBOTS_OK;
  assert.deepEqual([(await b.giro()).lette, b.pagineChieste()], [1, 1]);
  n = numeri(await b.stato());
  assert.deepEqual([n.avvisi.vietate, n.prodotti, n.copertine.daConvertire], [0, 5, 5]);
});

test("rimandi o 404 ovunque: tre richieste, poi ci si ferma, e quelle pagine si riprovano", async () => {
  const b = await banco(10);
  const altrove = () => new Response(null, { status: 302, headers: { location: "https://altrove.example/accesso" } });
  for (let i = 0; i < 10; i++) b.risposte[paginaDi(slugN(i))] = altrove;
  const r = await b.giro();
  assert.deepEqual([r.esito, r.nottiFallite, b.pagineChieste()], ["fermato", 1, 3]);
  assert.deepEqual([numeri(await b.stato()).avvisi.sparite, numeri(await b.stato()).daLeggere], [0, 10]);
  dopo(b, 1);
  b.risposte = {};
  assert.deepEqual([(await b.giro()).lette, numeri(await b.stato()).prodotti, numeri(await b.stato()).avvisi.daConfermare], [10, 10, 0]);
});

test("tre pagine davvero tolte non fermano la lettura ogni notte", async () => {
  const b = await banco(6);
  for (let i = 0; i < 3; i++) b.risposte[paginaDi(slugN(i))] = () => new Response("no", { status: 404 });
  assert.deepEqual([(await b.giro()).esito, b.pagineChieste()], ["fermato", 3]);
  dopo(b, 1); // prima le altre: il sito va, quindi quelle tre mancano davvero
  const r = await b.giro();
  assert.deepEqual([r.esito, r.nottiFallite, r.lette, numeri(await b.stato()).avvisi.sparite, numeri(await b.stato()).daLeggere], ["ok", 0, 3, 3, 0]);
  // Restano solo loro da leggere: alla terza notte si segnano lo stesso.
  const c = await banco(3);
  for (let i = 0; i < 3; i++) c.risposte[paginaDi(slugN(i))] = () => new Response("no", { status: 404 });
  const esiti = [];
  for (let g = 0; g < 4; g++) { dopo(c, g); esiti.push([(await c.giro()).esito, c.pagineChieste()]); }
  assert.deepEqual(esiti, [["fermato", 3], ["fermato", 3], ["ok", 3], ["ok", 0]]);
});

test("copertine: pagina di verifica con HTTP 200 o immagini che mancano tutte = ci si ferma senza segnarle; una sola che manca si segna", async () => {
  const html = (x) => () => new Response(x, { headers: { "content-type": "text/html; charset=UTF-8" } });
  for (const [risposta, chieste, motivo] of [[html("<title>Just a moment...</title>"), 1, "pagina di verifica"], [html("<p>altro</p>"), 3, "3 risposte di fila senza la pagina chiesta"]]) {
    const b = await banco(5);
    const vera = b.fetchFn;
    b.fetchFn = async (u, i) => { const r = await vera(u, i); return u.endsWith(".avif") ? risposta() : r; };
    const r = await b.giro();
    assert.deepEqual([r.esito, r.motivo, b.richieste.filter((x) => x.url.endsWith(".avif")).length], ["fermato", motivo, chieste]);
    assert.deepEqual((await b.stato()).copertine, {});
    dopo(b, 1);
    b.fetchFn = vera;
    assert.equal((await b.giro()).copertineLette, 5);
  }
  const b = await banco(3, { risposte: { "https://www.collectosk.com/wp-content/uploads/soccer/foto-1-275x384.avif": () => new Response("no", { status: 404 }) } });
  assert.equal((await b.giro()).copertineLette, 2);
  assert.equal((await b.stato()).copertine[101], "manca");
});

test("stato senza i file privati non salvati: conto e errore restano, quelle pagine tornano da leggere", async () => {
  const b = await banco(3);
  await b.giro();
  const s = await b.stato();
  s.notte.err = "HTTP 429"; s.fallite = ["2030-01-10"];
  const x = statoSenza(s, [`${slugN(1)}.html.gz`, "102.avif", "__proto__.html.gz", "boh"]);
  assert.deepEqual([x.notte, x.fallite], [s.notte, s.fallite]);
  assert.deepEqual(piano(x.pagine), [slugN(1)]);
  assert.deepEqual(Object.keys(x.copertine), ["100", "101"]);
  assert.equal(s.pagine[slugN(1)].letto, "L1"); // quello di partenza non si tocca
});

test("lo script: se una pagina non si salva nello spazio privato lo stato si carica lo stesso", async () => {
  const radice = fileURLToPath(new URL("../../", import.meta.url));
  const testo = await fs.readFile(path.join(radice, "scripts/collectosk-notte.sh"), "utf8");
  const funzione = /^salva_privato\(\) \{\n[\s\S]*?^\}/m.exec(testo)[0];
  const b = await banco(3);
  await b.giro();
  await fs.mkdir(path.join(b.dir, ".caricati"));
  const t = await fs.mkdtemp(path.join(os.tmpdir(), "collectosk-"));
  // «privato» finto: rifiuta la pagina 1, il resto lo copia in una cartella.
  const prova = `${funzione}\nprivato() { case "$3" in *${slugN(1)}*) return 1 ;; *stato.json) cp "$2" "$T/arrivato.json" ;; esac; }\nsalva_privato dopo; echo "esito $?"`;
  const { stdout } = await promisify(execFile)("bash", ["-c", prova], { cwd: radice, env: { ...process.env, T: t, COLLECTOSK_DIR: b.dir, PROG: "prezzi/src/collectosk.js" } });
  assert.equal(stdout, "spazio privato: 1 file non salvati\nesito 1\n");
  const arrivato = JSON.parse(await fs.readFile(path.join(t, "arrivato.json"), "utf8"));
  assert.equal(arrivato.notte.n, 9);
  assert.deepEqual(piano(arrivato.pagine), [slugN(1)]);
  assert.deepEqual(piano((await b.stato()).pagine), []);
});

test("prova: al massimo 5 richieste, e quello che legge vale", async () => {
  const b = await banco(20);
  assert.deepEqual([(await b.giro({ avvio: "prova" })).richieste, b.richieste.length], [5, 5]);
  const r = await b.giro();
  assert.equal(r.richieste, 5 + 2 + 18 + 20); // niente mappa da rileggere, 2 pagine già lette, 20 copertine
});

test("senza prodotti pubblici niente indice vuoto", async () => {
  const b = await banco(1);
  await b.giro();
  await chiudi(b);
  await assert.rejects(fs.access(path.join(b.out, "indice.json")));
});

test("stato rovinato: ci si ferma invece di rileggere tutto; giro ucciso a metà: si riparte da dove era", async () => {
  const b = await banco(4);
  let n = 0;
  await assert.rejects(b.giro({ fetchFn: async (u, i) => { if (++n === 6) throw Object.assign(new Error("ucciso"), { name: "Ucciso" }); return b.fetchFn(u, i); }, sleepFn: async (ms) => { if (n === 5) throw new Error("ucciso"); b.ora += ms; } }));
  assert.equal(Object.values((await b.stato()).pagine).filter((v) => v.letto).length, 2);
  b.richieste = [];
  const r = await b.giro();
  assert.equal(r.lette, 2);
  await fs.writeFile(path.join(b.dir, "stato.json"), "{}");
  await assert.rejects(b.giro());
});

test("rifai: tutto il catalogo dalle pagine salvate, senza rete; arretrati rifatti da soli", async () => {
  const b = await banco(3);
  await b.giro();
  await chiudi({ ...b, pubblicati: ["100", "101"] });
  await fs.rm(path.join(b.out, "p"), { recursive: true });
  b.richieste = [];
  b.ora = QUATTRO + 86_400_000;
  await b.giro(); // la 102 non era arrivata nello spazio pubblico: il suo file si rifà
  assert.deepEqual(await fs.readdir(path.join(b.out, "p")), ["102.json"]);
  b.richieste = [];
  const r = await rifai(b);
  assert.deepEqual([r.rifatte, r.senzaPagina, b.richieste.length], [3, 0, 0]);
  assert.equal((await fs.readdir(path.join(b.out, "p"))).length, 3);
  const n = await chiudi({ ...b, pubblicati: ["100", "101", "102"] });
  assert.deepEqual([n.prodottiPubblici, n.carte], [3, 3]);
  // Un'immagine che non si apre non si riprova ogni notte; una già pronta non torna indietro.
  await chiudi({ ...b, copertine: ["100"] });
  const c = await chiudi({ ...b, rotte: ["100", "101"] });
  assert.deepEqual(c.copertine, { pronte: 1, daConvertire: 1, daCopiare: 0 });
});

test("nome breve deciso una volta sola, impronta di ogni file nell'indice", async () => {
  const b = await banco(2);
  await b.giro();
  await chiudi({ ...b, pubblicati: ["100", "101"] });
  const leggi = async (f) => fs.readFile(path.join(b.out, f), "utf8");
  const primo = JSON.parse(await leggi("indice.json"));
  assert.deepEqual(primo.p.map((x) => x.n).sort(), ["2030 Topps Prova 0", "2030 Topps Prova 1"]);
  for (const x of primo.p) {
    const file = await leggi(`p/${x.id}.json`);
    assert.equal(x.h, impronta(file));
    assert.equal(JSON.parse(file).n, x.n);
  }
  for (const s of ["calcio", "f1"]) assert.equal(primo.nomi[s], impronta(await leggi(`nomi-${s}.json`)));
  // Il sito cambia titolo e carte: il nome pubblicato resta (è il «set» delle carte nelle collezioni), l'impronta cambia.
  b.lm = "M2";
  b.voci[0][1] = "L2";
  b.risposte[paginaDi(slugN(0))] = () => new Response(paginaN(0, { titolo: "2030 TOPPS Prova Zero Soccer Cards", schede: scheda("base", insieme("Base Set", conto(1) + lista(carta("1 Altro Nome (FC Prova)", "", 10_000)))) }));
  b.ora += 86_400_000;
  await b.giro();
  await chiudi({ ...b, pubblicati: ["100", "101"] });
  const dopo = JSON.parse(await leggi("indice.json"));
  const [a, c] = [primo, dopo].map((i) => i.p.find((x) => x.id === 100));
  assert.equal(c.n, "2030 Topps Prova 0");
  assert.notEqual(c.h, a.h);
  assert.equal(c.h, impronta(await leggi("p/100.json")));
  assert.equal(dopo.p.find((x) => x.id === 101).h, primo.p.find((x) => x.id === 101).h);
});

test("indirizzo e titolo cambiati, stesso id: stesso nome breve, impronta del file, prodotto sempre nell'indice", async () => {
  // Il nuovo indirizzo prima e dopo il vecchio in ordine alfabetico.
  for (const nuovo of ["2030-topps-aaa-soccer-cards", "2030-topps-zzz-soccer-cards"]) {
    const b = await banco(2);
    await b.giro();
    await chiudi({ ...b, pubblicati: ["100", "101"] });
    b.lm = "M2";
    b.voci[0] = [nuovo, "L1", "soccer"];
    b.risposte[paginaDi(nuovo)] = () => new Response(paginaN(0, { titolo: "2030 Topps Tutto Nuovo Soccer Cards", schede: scheda("base", insieme("Base Set", conto(1) + lista(carta("1 Altro Nome (FC Prova)", "", 10_000)))) }));
    const controlla = async (pubblicati) => {
      await chiudi({ ...b, pubblicati });
      const x = JSON.parse(await fs.readFile(path.join(b.out, "indice.json"), "utf8")).p.filter((y) => y.id === 100);
      const file = await fs.readFile(path.join(b.out, "p/100.json"), "utf8");
      assert.equal(x.length, 1);
      assert.deepEqual([x[0].n, x[0].h, x[0].c], ["2030 Topps Prova 0", impronta(file), 1]);
      assert.match(file, /Altro Nome/);
    };
    b.ora += 86_400_000;
    await b.giro();
    assert.equal(numeri(await b.stato()).avvisi.idDoppi, 0);
    await controlla([]); // non ancora ricaricato: resta nell'indice, come ogni prodotto cambiato
    b.ora += 86_400_000;
    await b.giro(); // gli arretrati non rimettono l'elenco vecchio
    await controlla(["100"]);
    await rifai(b);
    await controlla(["100"]);
  }
});

test("locale: catalogo da una cartella di pagine", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "collectosk-"));
  await fs.mkdir(path.join(dir, "in"));
  await fs.writeFile(path.join(dir, "in", "a.html"), paginaCompleta());
  await fs.writeFile(path.join(dir, "in", "b.html"), paginaGioco());
  const stato = await locale({ cartella: path.join(dir, "in"), out: path.join(dir, "out"), nowFn: () => QUATTRO });
  assert.equal(numeri(stato).prodottiPubblici, 2);
  const nomi = JSON.parse(await fs.readFile(path.join(dir, "out", "nomi-calcio.json"), "utf8"));
  assert.deepEqual(nomi.r[nomi.n.indexOf("Ugo D’Esempio")], [0, 1]);
  assert.ok(nomi.n.includes("Leo Auto")); // dalla carta con due persone
});
