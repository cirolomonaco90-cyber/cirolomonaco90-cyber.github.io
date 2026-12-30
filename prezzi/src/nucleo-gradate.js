// Il nucleo delle gradate (supabase/functions/graded-price/nucleo.js: i file Kotlin del calcolo compilati in JavaScript da
// scripts/pacchetto-graded-price.sh) caricato dal job. Letto come testo e importato da un indirizzo "data:": nella copia pubblica
// del job sopra quella cartella non c'è un package.json, e un Node più vecchio del 22.7 leggerebbe il file come CommonJS.
import fs from "node:fs/promises";

let loaded = null;

/** Le funzioni del nucleo (prodotto, rifai, pptVecchi, pptUsabili, ...). */
export async function nucleo() {
  if (loaded) return loaded;
  const text = await fs.readFile(new URL("../../supabase/functions/graded-price/nucleo.js", import.meta.url), "utf8");
  loaded = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
  return loaded;
}
