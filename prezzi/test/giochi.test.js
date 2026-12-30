import test from "node:test";
import assert from "node:assert/strict";
import {
  BANDS, CHALLENGES, SINGLE_GAMES, buildGames, singleRules, challengeRounds, ctCards, epochDay, pokemonCards, priceOptions, sample, sealedCards, seeded, weekIndex,
} from "../src/giochi.js";
import { openListino, openingCents, parseListino } from "../src/listino-valori.js";
import crypto from "node:crypto";

/**
 * Un file del listino come lo scrive il programma del listino (listino/LEGGIMI.md): intestazione, sezioni "@<set>", righe
 * (id corto, variante e segni, dettaglio, Near Mint in decimillesimi di euro, eccezioni, etichette) e l'ultima riga "#fine".
 */
function listinoText({ game, prefix = "", byId = false, onlyNm = false, day = "2026-12-16", sections }) {
  let body = `#listino\tv=1\tgioco=${game}\tgiorno=${day}\tregole=0.9.266+abc\tvaluta=EUR\tdec=4\tpct=105,100,85,70,55,40,25\tcondizioni=${onlyNm ? "NM" : "tutte"}\tprefisso=${prefix}\tsezioni=${byId ? "id" : "set"}\n`;
  let rows = 0;
  for (const [name, lines] of Object.entries(sections)) {
    body += `@${name}\n`;
    for (const l of lines) { body += `${l}\n`; rows++; }
  }
  return `${body}#fine\trighe=${rows}\tbyte=${Buffer.byteLength(body)}\n`;
}
const eur = (x) => String(Math.round(x * 10000));

/** 400 carte per gioco, da 1 € a oltre 1.000 €. */
const cards = (prefix, n = 400) => Array.from({ length: n }, (_, i) => [`${prefix}${i}`, `Carta ${i}`, "Set", String(i), "foto", Math.round(100 * 1.018 ** i) + i]);
const pools = () => ({ pokemon: cards("pk"), ct: { op: cards("op:"), lc: cards("lc:"), db: cards("db:"), yg: cards("yg:") }, sealed: cards("sl:") });

test("settimana da lunedì, come nell'app", () => {
  assert.equal(epochDay("2026-11-11"), 20768);
  assert.equal(weekIndex("2026-11-11"), 2967);
  assert.equal(weekIndex("2026-11-15"), 2967); // domenica
  assert.equal(weekIndex("2026-11-16"), 2968); // lunedì
});

test("carte Pokémon: foto e valore Near Mint inglese del listino", () => {
  const listino = parseListino(listinoText({
    game: "pokemon", byId: true, sections: {
      base1: [
        `4\tH!\tsubtype:unlimited\t${eur(742.56)}\tm2016681`, `4\tF\tsubtype:1st\t${eur(9000)}`,
        `5\tN!\t\t${eur(5)}`, // senza foto
        `6\tH!\t\t${eur(30)}\t\t2`, // «2 offerte»: fuori
        `7\tN!\t\t${eur(0.4)}`, // sotto 1 €
        "8\tH!", // senza prezzo
        `10\tH\t\t${eur(80)}`, `10\tN!x\t\t${eur(5000)}`, // la variante col segno "x" non c'è nel catalogo: vale la prima proposta
      ],
      "base1-%25": [], // sezioni con caratteri speciali
    },
  }));
  const out = pokemonCards({
    cards: {
      "base1-4": { id: "base1-4", name: "Charizard", set: "base1", localId: "4" },
      "base1-5": { id: "base1-5", name: "Clefairy", set: "base1", localId: "5" },
      "base1-6": { id: "base1-6", name: "Gyarados", set: "base1", localId: "6" },
      "base1-7": { id: "base1-7", name: "Hitmonchan", set: "base1", localId: "7" },
      "base1-8": { id: "base1-8", name: "Machamp", set: "base1", localId: "8" },
      "base1-9": { id: "base1-9", name: "Magneton", set: "base1", localId: "9" }, // non nel listino
      "base1-10": { id: "base1-10", name: "Mewtwo", set: "base1", localId: "10" },
    },
    images: [
      { id: "base1-4", image: "https://assets.tcgdex.net/en/base/base1/4" }, { id: "base1-5" },
      ...[6, 7, 8, 9, 10].map((n) => ({ id: `base1-${n}`, image: "x" })),
    ],
    sets: [{ id: "base1", name: "Base Set" }],
    listino,
  });
  // Il valore è quello dell'app: il Near Mint della variante con cui si apre la scheda ("!"), così com'è nel listino.
  assert.deepEqual(out, [
    ["base1-4", "Charizard", "Base Set", "4", "https://assets.tcgdex.net/en/base/base1/4", 74256],
    ["base1-10", "Mewtwo", "Base Set", "10", "x", 8000],
  ]);
});

test("lettore del listino: file intero, chiavi, etichette", () => {
  const text = listinoText({ game: "yugioh", prefix: "yg:", sections: { 1010: ["66671\tN!", "66671\tFx", `66672\tN!\t\t${eur(12.34)}\t\t1c`, `66673\tF!\t\t${eur(56.785)}`] } });
  const f = parseListino(text);
  assert.equal(f.day, "2026-12-16");
  assert.equal(openingCents(f, "yg:66671"), null); // senza prezzo
  assert.equal(openingCents(f, "yg:66672"), null); // «1 offerta»
  assert.equal(f.opening("yg:66672").nm, 12.34);
  assert.equal(openingCents(f, "yg:66673"), 5679);
  assert.equal(openingCents(f, "yg:66673", 6000), null); // sotto il minimo
  assert.equal(f.opening("yg:1"), null);
  // Un file troncato, anche a fine riga, o rovinato non si legge (come Listino.parse dell'app).
  assert.equal(parseListino(text.slice(0, text.indexOf("66673"))), null);
  assert.equal(parseListino(text.replace("#fine\trighe=4", "#fine\trighe=3")), null);
  assert.equal(parseListino(text.replace("valuta=EUR", "valuta=USD")), null);
  assert.equal(parseListino("{}"), null);
  // Una riga che non si legge (segno o valore sconosciuti) si salta da sola, come Listino.parseRowOrNull dell'app: quella
  // carta resta senza riga, le altre valgono (prima il file intero si scartava e il job non scriveva nulla).
  const bad = parseListino(text.replace("66672\tN!", "66672\tQ!"));
  assert.equal(bad.opening("yg:66672"), null);
  assert.equal(openingCents(bad, "yg:66673"), 5679);
  const badNumber = parseListino(text.replace(`\t${eur(12.34)}\t`, `\t${eur(12.34).slice(0, -1)}z\t`)) // stessa lunghezza: i byte tornano;
  assert.equal(badNumber.opening("yg:66672"), null);
  assert.equal(openingCents(badNumber, "yg:66673"), 5679);
  // Sigillati e carte solo TCGplayer: chiavi col prefisso e sezioni "tp~".
  const s = parseListino(listinoText({ game: "sealed-pokemon", prefix: "sl:", onlyNm: true, sections: { "-4920": [`924653\tN\t\t${eur(150)}`] } }));
  assert.equal(openingCents(s, "sl:924653"), 15000);
  const tp = parseListino(listinoText({ game: "pokemon", byId: true, sections: { "tp~210": [`210853\tN!\t\t${eur(363.7)}`], "exu": [`%3F\tN!\t\t${eur(20)}`] } }));
  assert.equal(openingCents(tp, "tp-210853"), 36370);
  assert.equal(openingCents(tp, "exu-?"), 2000);
  assert.equal(openingCents(tp, "exu-%3F"), 2000); // l'id come lo scrive il file delle carte TCGdex
});

test("listino pubblicato: manifesto, rimandi, md5 e listino troppo vecchio", async () => {
  const text = listinoText({ game: "pokemon", byId: true, sections: { base1: [`4\tH!\t\t${eur(700)}`] } });
  const md5 = crypto.createHash("md5").update(text).digest("hex");
  const manifest = { v: 1, giorno: "2026-12-16", regole: "0.9.266+abc", valuta: "EUR", file: { "pokemon-nl": { md5 } }, rimandi: { "pokemon-pl": "pokemon-nl" } };
  const asked = [];
  const fetchText = async (url) => {
    asked.push(url.replace(/\?.*$/, ""));
    if (url.includes("manifesto.json")) return JSON.stringify(manifest);
    if (url.includes("pokemon-nl.txt")) return text;
    throw new Error(`${url}: HTTP 404`);
  };
  const l = await openListino("https://x/listino/v1", "2026-12-17", { fetchText });
  assert.equal(l.day, "2026-12-16");
  assert.equal(l.age, 1); // quello pubblicato è della notte prima: il registro lo dice
  assert.equal(openingCents(await l.file("pokemon-pl"), "base1-4"), 70000); // rimando
  await l.file("pokemon-nl");
  assert.deepEqual(asked, ["https://x/listino/v1/manifesto.json", "https://x/listino/v1/pokemon-nl.txt"]); // letto una volta sola
  assert.equal(await l.file("pokemon-xx"), null); // non nel manifesto: quel gioco resta senza carte
  assert.equal(l.why("pokemon-xx"), "non nel manifesto");
  assert.equal(l.why("pokemon-pl"), null);
  // Un file «tenuto» dal giro di prima ha il suo giorno: oltre 3 giorni non vale, come nell'app (ListinoStore.valid), e
  // conta come mancante anche se il manifesto è di oggi.
  const kept = { ...manifest, giorno: "2026-12-20", file: { "pokemon-nl": { md5, giorno: "2026-12-16" }, "pokemon-en": { md5, giorno: "2026-12-17" } } };
  const keptFetch = async (url) => (url.includes("manifesto.json") ? JSON.stringify(kept) : text);
  const k = await openListino("https://k", "2026-12-20", { fetchText: keptFetch });
  assert.equal(await k.file("pokemon-nl"), null);
  assert.equal(await k.file("pokemon-pl"), null); // anche attraverso il rimando
  assert.equal(k.why("pokemon-nl"), "scaduto (del 2026-12-16)");
  assert.equal(openingCents(await k.file("pokemon-en"), "base1-4"), 70000); // 3 giorni: vale ancora
  // Manifesto nel futuro (oltre domani): errore, come nell'app.
  await assert.rejects(openListino("https://k", "2026-12-18", { fetchText: keptFetch }), /futuro/);
  // md5 diverso, manifesto vecchio o che non si legge: errore, il job non scrive nulla.
  manifest.file["pokemon-nl"].md5 = "0".repeat(32);
  await assert.rejects((await openListino("https://y", "2026-12-17", { fetchText })).file("pokemon-nl"), /md5/);
  await assert.rejects(openListino("https://y", "2026-12-20", { fetchText }), /più vecchio/);
  await assert.rejects(openListino("https://y", "2026-12-17", { fetchText: async () => { throw new Error("HTTP 404"); } }));
  await assert.rejects(openListino("https://y", "2026-12-17", { fetchText: async () => JSON.stringify({ ...manifest, valuta: "USD" }) }), /manifesto/);
});

test("carte degli altri giochi e sigillati col valore del listino", () => {
  const data = {
    sets: [{ id: 9, name: "Romance Dawn" }],
    cards: [
      { id: 1, n: "Luffy", num: "OP01-003", r: "Leader", v: "Alternate Art", s: 9, img: "/uploads/a.jpg", en: [12.5, 8] },
      { id: 2, n: "Zoro", num: "OP01-001", s: 9, img: "/uploads/b.jpg", en: [40, 2] }, // poche offerte
      { id: 3, n: "Nami", num: "OP01-016", s: 9, en: [9, 10] }, // senza foto
      { id: 4, n: "Sanji", num: "OP01-013", s: 9, img: "/uploads/c.jpg", jp: [9, 10] }, // senza offerte inglesi
      { id: 5, n: "Ace", num: "OP13-119", v: 'Pre-Errata Card | "[On Play]..." wrong text', s: 9, img: "/uploads/d.jpg", en: [375, 5] }, // errore di stampa
      { id: 6, n: "Shanks", num: "OP01-120", s: 9, img: "/uploads/e.jpg", en: [30000, 5] }, // oltre 20.000 €
      { id: 7, n: "Usopp", num: "OP01-004", s: 9, img: "/uploads/f.jpg", en: [3, 5] }, // il listino non ce l'ha
    ],
  };
  const listino = parseListino(listinoText({
    game: "onepiece", prefix: "op:", sections: {
      9: [1, 2, 3, 4, 5].map((id) => `${id}\tN!\t\t${eur(14.9)}`).concat([`6\tN!\t\t${eur(30000)}`]),
    },
  }));
  // Il prezzo è quello del listino (14,90 €), non la stima del catalogo (12,50 €).
  assert.deepEqual(ctCards(data, "op", listino), [["op:1", "Luffy", "Romance Dawn · Alternate Art", "OP01-003", "ct:/uploads/a.jpg", 1490]]);
  assert.deepEqual(ctCards(null, "op", listino), []);
  assert.deepEqual(ctCards(data, "op", null), []); // file del listino che manca: nessuna carta
  const en = parseListino(listinoText({
    game: "sealed-pokemon", prefix: "sl:", onlyNm: true, sections: {
      1521: [1, 2, 3, 4, 6].map((id) => `${id}\tN\t\t${eur(120)}`).concat([`5\tN`, `8\tN\t\t${eur(9.99)}`]),
    },
  }));
  const ja = parseListino(listinoText({ game: "sealed-pokemon", prefix: "sl:", onlyNm: true, sections: { 7: [`7\tN\t\t${eur(80)}`] } }));
  const sealed = sealedCards([[{
    p: [
      { id: 1, n: "Booster Box", img: "/uploads/x.jpg", cm: { trend: 100 } },
      { id: 2, n: "ETB", img: "tp:55" },
      { id: 3, n: "Foto eBay", img: "https://i.ebayimg.com/x.jpg" },
      { id: 4, n: "Medaglia", t: "object", img: "https://x/y.jpg" },
      { id: 5, n: "Senza prezzo", img: "/uploads/z.jpg" },
      { id: 6, n: "Foto di un fratello", img: "/uploads/k.jpg", ia: "case" },
      { id: 7, n: "Box giapponese", img: "/uploads/j.jpg", l: "ja" }, // il valore del file giapponese
      { id: 8, n: "Busta", img: "/uploads/b.jpg" }, // sotto 10 €
    ],
  }, (lang) => ({ en, ja })[lang] ?? null], [null, () => null]].filter(([d]) => d));
  assert.deepEqual(sealed, [
    ["sl:1", "Booster Box", "", "", "ct:/uploads/x.jpg", 12000], ["sl:2", "ETB", "", "", "tp:55", 12000],
    ["sl:7", "Box giapponese", "", "", "ct:/uploads/j.jpg", 8000],
  ]);
});

test("lo stesso numero di carte per fascia di prezzo", () => {
  const out = sample(cards("pk"), 20, seeded(1));
  const perBand = BANDS.map((b, i) => out.filter((c) => c[5] < b && c[5] >= (BANDS[i - 1] ?? 0)).length);
  // La prima fascia (sotto 1 €) resta vuota: le carte partono da 1 €.
  assert.deepEqual(perBand, [0, 20, 20, 20, 20, 20, 20]);
  // Stesso seme = stesso campione; un altro giorno, un altro.
  assert.deepEqual(sample(cards("pk"), 20, seeded(1)), out);
  assert.notDeepEqual(sample(cards("pk"), 20, seeded(2)), out);
});

test("quattro prezzi, uno giusto, tondi quanto il giusto", () => {
  const rand = seeded(5);
  for (const price of [1, 100, 123, 1999, 15000, 35378, 250000]) {
    for (let i = 0; i < 50; i++) {
      const o = priceOptions(price, rand);
      assert.equal(new Set(o).size, 4, `${price} ${o}`);
      assert.equal(o.filter((x) => x === price).length, 1);
      assert.ok(o.every((x) => x > 0));
      if (price % 100 === 0) assert.ok(o.every((x) => x % 100 === 0), `${price} ${o}`);
    }
  }
  for (let i = 0; i < 50; i++) {
    const o = priceOptions(10000, rand, CHALLENGES.w.step);
    assert.ok(Math.max(...o) <= Math.min(...o) * 1.45 ** 3 * 1.01, String(o));
  }
});

test("domande delle sfide: quelle della settimana sono più difficili", () => {
  const p = pools();
  const all = { pk: p.pokemon, ...p.ct, sl: p.sealed };
  const daily = challengeRounds(all, seeded(1), CHALLENGES.d);
  const weekly = challengeRounds(all, seeded(1), CHALLENGES.w);
  assert.equal(daily.length, 10);
  assert.equal(weekly.length, 15);
  const ratio = (r) => Math.max(r.a[5], r.b[5]) / Math.min(r.a[5], r.b[5]);
  for (const [rounds, rules] of [[daily, CHALLENGES.d], [weekly, CHALLENGES.w]]) {
    const ids = [];
    for (const r of rounds) {
      if (r.t === "hl") {
        assert.ok(ratio(r) >= rules.ratio[0] && ratio(r) <= rules.ratio[1], `${ratio(r)}`);
        assert.equal(r.a[0].split(/\d/)[0], r.b[0].split(/\d/)[0]); // stesso gioco
        ids.push(r.a[0], r.b[0]);
      } else {
        assert.equal(r.o.length, 4);
        assert.ok(r.o.includes(r.c[5]));
        ids.push(r.c[0]);
      }
      for (const c of r.t === "hl" ? [r.a, r.b] : [r.c]) assert.ok(c[5] >= rules.min);
    }
    assert.equal(new Set(ids).size, ids.length); // mai due volte la stessa carta
    assert.ok(rounds.some((r) => r.t === "hl") && rounds.some((r) => r.t === "gp"));
  }
  assert.ok(weekly.some((r) => (r.c ?? r.a)[0].startsWith("sl:"))); // con i sigillati
  assert.ok(!daily.some((r) => (r.c ?? r.a)[0].startsWith("sl:")));
});

test("le sfide già pubblicate restano come sono", () => {
  const p = pools();
  const first = buildGames({ day: "2026-11-11", ...p, listino: "2026-11-10" });
  assert.equal(first.listino, "2026-11-10"); // di che giorno sono i prezzi del campione
  assert.deepEqual(Object.keys(first.d), ["20767", "20768", "20769"]); // ieri, oggi, domani
  assert.deepEqual(Object.keys(first.w), ["2967"]);
  assert.equal(first.g.pk.length > 0 && first.g.sl.length > 0, true);
  assert.ok(first.g.sl.every((c) => c[5] >= 1000)); // sigillati da 10 € in su
  // Il giorno dopo, con altri prezzi: le sfide di oggi e domani non cambiano, nasce quella di dopodomani.
  const other = { pokemon: cards("pk").map((c) => [...c.slice(0, 5), c[5] * 2]), ct: p.ct, sealed: p.sealed };
  const next = buildGames({ day: "2026-11-12", ...other, previous: first });
  assert.deepEqual(Object.keys(next.d), ["20768", "20769", "20770"]);
  assert.deepEqual(next.d[20768], first.d[20768]);
  assert.deepEqual(next.d[20769], first.d[20769]);
  assert.deepEqual(next.w[2967], first.w[2967]);
  assert.notDeepEqual(next.g.pk, first.g.pk); // il campione delle carte cambia ogni notte
  // Domenica nasce anche la sfida della settimana dopo.
  const sunday = buildGames({ day: "2026-11-15", ...p, previous: next });
  assert.deepEqual(Object.keys(sunday.w), ["2967", "2968"]);
  // Senza il file di prima (primo giro): tutto nuovo, ma lo stesso giorno dà le stesse sfide.
  assert.deepEqual(buildGames({ day: "2026-11-11", ...p }).d, first.d);
});

test("sfide con un gioco solo: stesse regole, tutte le domande di quel gioco", () => {
  const p = pools();
  const first = buildGames({ day: "2026-11-11", ...p });
  assert.deepEqual(Object.keys(first.dg), ["20767", "20768", "20769"]);
  assert.deepEqual(Object.keys(first.wg), ["2967"]);
  for (const game of SINGLE_GAMES) {
    const prefix = game === "pk" ? "pk" : `${game}:`;
    const daily = first.dg[20768][game], weekly = first.wg[2967][game];
    assert.equal(daily.length, 10, game);
    assert.equal(weekly.length, 15, game);
    for (const r of [...daily, ...weekly]) for (const c of r.t === "hl" ? [r.a, r.b] : [r.c]) assert.ok(c[0].startsWith(prefix), `${game} ${c[0]}`);
    assert.notDeepEqual(daily, first.dg[20769][game]); // ogni giorno le sue
  }
  assert.deepEqual(singleRules("d", "yg").games, { yg: 10 });
  assert.deepEqual(singleRules("w", "pk").games, { pk: 15 });
  // Diverse da quella con tutti i giochi, che resta com'era (le app 0.9.175 leggono solo "d" e "w").
  assert.equal(first.d[20768].length, 10);
  assert.notDeepEqual(first.dg[20768].pk, first.d[20768]);
  // Il giorno dopo restano ferme; un gioco senza carte non ha la sua sfida.
  const next = buildGames({ day: "2026-11-12", pokemon: p.pokemon, ct: { op: p.ct.op }, sealed: [], previous: first });
  assert.deepEqual(next.dg[20768], first.dg[20768]);
  assert.deepEqual(next.wg[2967], first.wg[2967]);
  assert.deepEqual(Object.keys(next.dg[20770]), ["pk", "op"]);
  // Un file di prima senza le sfide per gioco (quello della 0.9.175): nascono, e le altre non cambiano.
  const { dg, wg, ...old } = first;
  const upgraded = buildGames({ day: "2026-11-11", ...p, previous: old });
  assert.deepEqual(upgraded.d, first.d);
  assert.deepEqual(upgraded.dg, first.dg);
});
