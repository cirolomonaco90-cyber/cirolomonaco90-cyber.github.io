import test from "node:test";
import assert from "node:assert/strict";
import { plan, gradedCopies } from "../src/gradate-piano.js";
import { nucleo } from "../src/nucleo-gradate.js";

const fine = (t) => t + `#fine\trighe=${t.split("\n").filter((l) => l && !"#@".includes(l[0])).length}\tbyte=${Buffer.byteLength(t)}\n`;
const INDEX = fine("#tcgplayer\tv=1\tgiorno=2026-12-15\tregole=x\n@base1\n4\tH\t\t42382\n2\tH\t\t42380\n@neo1\n9\tH\t\t42500\n");
const LISTINO = "#listino\tv=1\tgioco=pokemon\tgiorno=2026-12-15\tregole=x\tvaluta=EUR\tdec=4\n@base1\n4\tH!\t\t5000000\n2\tH!\t\t1000000\n@neo1\n9\tH!\t\t3000000\n";

test("piano delle gradate: prima le copie in collezione, poi per valore; niente asiatiche né dati recenti", async () => {
  const chiavi = "#chiavi v1\nbase1-2\t\tit\tHOLO\t\tPSA\t9\nPMCG2-023\t\tja\tHOLO\t\tPSA\t8\nbase1-4\t\ten\tHOLO\t\t\t\nop:1\tonepiece\ten\tNORMAL\t\tPSA\t10\n";
  assert.deepEqual(gradedCopies(chiavi), [{ card: "base1-2", lang: "it", variant: "H", detail: "" }]);
  const p = plan({
    indexes: { en: INDEX, it: INDEX }, listinoEn: LISTINO, chiavi, today: "2026-12-16", nucleoFns: await nucleo(),
    snapshot: { 42500: { at: "2026-12-10T00:00:00Z" } },
  });
  assert.deepEqual(p.items, [
    { tp: 42380, reason: "collezione", card: "base1-2", lang: "it" },
    { tp: 42382, reason: "valore", card: "base1-4", lang: "en" },
  ]);
  assert.equal(p.alreadyFresh, 1);
});
