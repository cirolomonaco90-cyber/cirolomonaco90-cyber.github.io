#!/bin/bash
# Job notturno di CollectorOne: prezzi per lingua, cataloghi, date dei set, correzioni Cardmarket,
# immagini di riserva il lunedì. Carica i file nello spazio "dati" di Supabase, da cui l'app li scarica,
# e aggiorna i branch di riserva "prezzi" e "immagini" del repo pubblico (usati dall'app se Supabase non risponde).
#
# Gira su GitHub Actions (repo pubblico, workflow prezzi.yml, ogni notte: non dipende dal Mac) e,
# volendo, anche sul Mac (launchd, scripts/installa-job-notte.sh). I segreti arrivano dalle variabili
# CARDTRADER_TOKEN, SUPABASE_SECRET_KEY, EBAY_APP_ID/EBAY_CERT_ID (secret del repo) o, sul Mac, dai file
# in ~/CollectorOne-chiave (cardtrader-token.txt, supabase-secret-key.txt, ebay-keys.txt "APPID:CERTID").
#
#   bash scripts/job-notte.sh [prezzi|yugioh|cardmarket|asia|immagini|tutto|storico]
#
# Le parti sono indipendenti (su GitHub girano in parallelo); senza argomento si fanno tutte in fila.
# "storico" si lancia solo a mano: lo storico Cardmarket da solo, con tutti i giorni passati che mancano.
# Ripresa: le risposte CardTrader del giorno restano in ~/.collectorone/ct-cache/<data>: un job interrotto
# e ripartito lo stesso giorno continua da dove era arrivato. Le richieste riprovano da sole se manca la rete.
# Tempo: GitHub annulla una parte dopo 350 minuti senza pubblicare nulla. La parte "prezzi" ha una scadenza interna
# (PREZZI_MINUTI dall'inizio, 290; 0 = senza): oltre, le offerte CardTrader non ancora lette si prendono dall'ultima
# lettura dei giorni prima e i file si pubblicano comunque. Yu-Gi-Oh! ha la sua (YG_MINUTI), le carte TCGdex SCAN_MINUTI.
# Esito: alla fine (anche in caso di errore) si carica stato/<parte>.json con data, esito e le ultime righe
# del registro: https://dati.collectorone.app/stato/prezzi.json (Cloudflare R2; su Supabase fino al 19 novembre 2026)
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/dati-supabase.sh
export PATH=/opt/homebrew/bin:$PATH
CHIAVI="$HOME/CollectorOne-chiave"
# Il token CardTrader dal file sul Mac solo se c'è: le parti che non lo usano (listino, indice) girano senza.
[ -n "${CARDTRADER_TOKEN:-}" ] || [ ! -f "$CHIAVI/cardtrader-token.txt" ] || export CARDTRADER_TOKEN=$(tr -d '[:space:]' < "$CHIAVI/cardtrader-token.txt")
if [ -z "${EBAY_APP_ID:-}" ] && [ -f "$CHIAVI/ebay-keys.txt" ]; then
  K=$(tr -d '[:space:]' < "$CHIAVI/ebay-keys.txt"); export EBAY_APP_ID="${K%%:*}" EBAY_CERT_ID="${K#*:}"
fi
PARTE=${1:-tutto}
INIZIO_S=$(date +%s)
DATI="$HOME/.collectorone"
mkdir -p "$DATI/ct-cache"
# Copia dei file dello storico già pubblicati (resta nella memoria di Actions insieme al resto di ~/.collectorone):
# storico.js li legge da qui quando sono identici a quelli pubblicati, invece di riscaricarli tutti ogni notte
# (140 MB a notte = quasi tutto il traffico "non in cache" del piano gratuito di Supabase, 12 novembre 2026).
export STORICO_COPIA="$DATI/storico-copia"
# copia_storico <cartella di uscita di storico.js> <registro di storico.js>: dopo i caricamenti. Un file non caricato
# la notte dopo risulta diverso da quello pubblicato (etag) e si riscarica.
copia_storico() {
  mkdir -p "$STORICO_COPIA" && cp -R "$1/." "$STORICO_COPIA/" 2>/dev/null
  grep -E "^file dello storico: " "$2" 2>/dev/null
  true
}
# Cache CardTrader del giorno; quelle dei giorni prima restano per qualche giorno, poi si buttano. Yu-Gi-Oh! legge le
# offerte a rotazione (CT_REUSE_DAYS, vedi la parte yugioh): 8 giorni. La parte "prezzi" le legge tutte ogni notte, ma
# oltre la scadenza (PREZZI_MINUTI) prende quelle non ancora lette dall'ultima lettura dei giorni prima: 2 giorni.
# Si decide dal nome della cartella (la data), non dall'ora di modifica, che la cache di GitHub può cambiare.
export CT_CACHE="$DATI/ct-cache/$(date +%F)"
# Giorni di letture CardTrader tenuti: oltre la scadenza della notte le offerte non ancora lette si prendono dall'ultima
# lettura dei giorni prima (fino a 30, cardtrader.js), ma con 2 giorni tenuti il ripiego arrivava solo a 2: il 18 novembre
# 2026, partita tardi, la parte "prezzi" ha pubblicato 1.313 letture di offerte (espansione e lingua) senza nessun dato
# ("rimandate alla prossima notte"). Con 6 giorni la memoria della parte passa da circa 110 a circa 300 MB (Actions: 10 GB).
GIORNI_CACHE=6
if [ "$PARTE" = yugioh ] || [ "$PARTE" = tutto ]; then GIORNI_CACHE=8; fi
LIMITE_CACHE=$(python3 -c "import datetime, sys; print((datetime.date.today() - datetime.timedelta(days=int(sys.argv[1]))).isoformat())" "$GIORNI_CACHE")
for d in "$DATI"/ct-cache/*/; do
  [ -d "$d" ] && [ "$d" != "$CT_CACHE/" ] || continue
  g=$(basename "$d")
  # Tenute: le cartelle con una data da LIMITE_CACHE in poi (confronto di testo: AAAA-MM-GG).
  if [[ "$g" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && [[ ! "$g" < "$LIMITE_CACHE" ]]; then continue; fi
  rm -rf "${d:?}"
done; true
OUT=$(mktemp -d)
INIZIO=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
REGISTRO="$OUT/registro.txt"
exec > >(tee -a "$REGISTRO") 2>&1
export NON_CARICATI="$OUT/non-caricati.txt"
: > "$NON_CARICATI"
# Listino Cardmarket (prezzi/src/listino.js, 2 dicembre 2026): CloudFront a volte dà ancora quello di ieri dopo l'uscita di
# quello nuovo. Ogni programma della parte lo legge da lì: il listino scaricato resta in LISTINO_DIR (di solito lo stesso per
# tutta la parte, mai uno più vecchio di quello già usato; un programma dopo le 03:05 può avere quello di oggi se il primo
# ha finito l'attesa con quello di ieri), l'attesa del listino di oggi (al massimo LISTINO_ATTESA_MIN minuti per tutta la
# parte, e solo nella finestra dopo l'uscita, fino alle 03:05 UTC: uscita 01:50, un'ora di memoria di CloudFront misurata il
# 2 dicembre, 15 minuti di margine) si fa una volta sola, e ogni lettura scrive una riga in LISTINO_REGISTRO, che fine()
# mette in stato/<parte>.json (campo "listino" e in cima a "righe"). Immagini: dopo il listino restano fino a 150 minuti di
# impronte (timeout 240); storico (a mano): timeout 120 con il recupero dell'archivio.
export LISTINO_DIR="$OUT/listini" LISTINO_REGISTRO="$OUT/listino.txt"
case "$PARTE" in
  immagini) export LISTINO_ATTESA_MIN=${LISTINO_ATTESA_MIN:-30} ;;
  storico) export LISTINO_ATTESA_MIN=${LISTINO_ATTESA_MIN:-20} ;;
esac
# Cartella del listino unico su R2 (spiegata più giù, prima di listino_notte): esportata qui, prima di ogni parte, perché la
# leggono anche i programmi che girano prima del calcolo del listino (giochi.js nella parte "cardmarket": le sfide prendono i
# prezzi dal listino pubblicato in questa cartella). Per spegnere il listino si cambia qui.
export LISTINO_CARTELLA=${LISTINO_CARTELLA:-listino/v1}
echo "=== $(date '+%Y-%m-%d %H:%M') $PARTE"

# Alla fine, comunque vada: file di stato su Supabase (esito, orari, ultime righe), poi pulizia.
fine() {
  local esito=$1 codice=$1 nc=0
  # File che non si sono potuti caricare (dopo 4 tentativi): il giro non è "ok", e GitHub manda l'email.
  [ -s "$NON_CARICATI" ] && nc=$(wc -l < "$NON_CARICATI" | tr -d ' ')
  if [ "$esito" = 0 ] && [ "$nc" -gt 0 ]; then
    echo "file non caricati: $nc ($(head -5 "$NON_CARICATI" | tr '\n' ' '))"
    esito="errore: $nc file non caricati"
    codice=1
  fi
  if [ "$esito" = 0 ]; then esito=ok; elif [ "$esito" = "$codice" ]; then esito="errore $esito"; fi
  python3 - "$PARTE" "$INIZIO" "$esito" "$REGISTRO" "$OUT/stato.json" "$LISTINO_REGISTRO" "$OUT/stato-extra.json" <<'PY'
import json, sys, datetime, os
parte, inizio, esito, registro, out, listino, extra = sys.argv[1:]
righe = [l.rstrip("\n") for l in open(registro, encoding="utf-8", errors="replace")]
righe = [l for l in righe if l.strip() and not l.startswith("    at ")]
# Listini Cardmarket letti (listino.js): sempre nello stato, anche quando i programmi scrivono il loro registro a parte.
# Per ogni gioco l'ultima lettura e tutti gli avvisi ("!": listino non di oggi o non letto).
letti = []
try:
    letti = [l.rstrip("\n") for l in open(listino, encoding="utf-8", errors="replace") if l.strip()]
except OSError:
    pass
# Per ogni gioco l'ultima lettura, tutti gli avvisi ("!") e le letture arrivate dopo un'attesa ("minuti di attesa": nella
# parte cardmarket l'attesa la fa il primo programma, l'ultima riga è di solito "copia già scaricata"). In cima a "righe",
# così l'ultima riga resta quella di chiusura della parte.
gioco = lambda l: l.lstrip("! ").split(":")[0]
ultima = {}
for l in letti:
    ultima[gioco(l)] = l
scelte = []
for l in letti:
    if (l.startswith("!") or "minuti di attesa" in l or ultima.get(gioco(l)) == l) and l not in scelte:
        scelte.append(l)
scelte = scelte[-20:]
# Le altre righe dei listini (annuncio dell'attesa, letture ripetute) restano solo nel campo "listino".
tutte = set(letti)
righe = scelte + [l for l in righe if l not in tutte][-(40 - len(scelte)):]
stato = {
    "parte": parte, "esito": esito, "inizio": inizio,
    "fine": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "dove": "github" if os.environ.get("GITHUB_ACTIONS") else "mac",
    "righe": righe,
    "listino": letti,
}
# Dettagli di una parte oltre alle righe (parte "listino": ingredienti, motore, confronto con ieri per file).
try:
    stato["dettaglio"] = json.load(open(extra, encoding="utf-8"))
except (OSError, ValueError):
    pass
json.dump(stato, open(out, "w"), ensure_ascii=False, indent=1)
PY
  # Indice dei file per l'app (dati-supabase.sh, 19 novembre 2026): dopo i caricamenti di ogni parte. Nelle prove
  # (SENZA_CARICARE=1) non è cambiato niente: nessun elenco di R2.
  [ "${SENZA_CARICARE:-}" = 1 ] || { NON_CARICATI=/dev/null indice_r2 2>&1 | tail -1 || true; }
  NON_CARICATI=/dev/null carica "$OUT/stato.json" "stato/$PARTE.json" >/dev/null 2>&1 || true
  # Prove sul Mac: TIENI_USCITA=<cartella> tiene una copia di tutto quello che la parte ha scritto (stato compreso).
  [ -z "${TIENI_USCITA:-}" ] || { mkdir -p "$TIENI_USCITA" && cp -R "$OUT/." "$TIENI_USCITA/"; }
  rm -rf "$OUT"
  [ "$codice" = 0 ] || exit "$codice"
}
trap 'fine $?' EXIT

# Storico delle tendenze Cardmarket (grafico nella scheda di ogni prodotto e variazione delle 24 ore): il giorno di oggi
# dal listino ufficiale per tutti i prodotti (carte e sigillati Pokémon, sigillati degli altri giochi dal listino del loro
# gioco, oggetti col prezzo eBay), un file per espansione e, per i prodotti senza espansione, uno ogni 5.000 id; più, al
# massimo $1 per volta, i giorni passati che mancano dalle copie del listino nell'archivio di Internet (web.archive.org).
# Storico dei prezzi TCGplayer (grafico nella scheda di ogni prodotto): gli archivi giornalieri di tcgcsv.com che mancano
# (i lunedì dal 2024 e gli ultimi due mesi giorno per giorno), al massimo $1 per volta, un file per gruppo.
storico_tcgplayer() {
  local max=$1 n=0 f
  [ "${SENZA_CARICARE:-}" = 1 ] && max=1
  if node prezzi/src/storico.js tp "$OUT/storico" "$max" > "$OUT/storico-tp.log" 2>&1; then
    for f in "$OUT"/storico/tp/*.json; do carica "$f" "storico/v1/tp/$(basename "$f")" | grep -q caricato && n=$((n+1)); done
    carica "$OUT/storico/variazioni-tp.json" storico/v1/variazioni-tp.json > /dev/null
    copia_storico "$OUT/storico" "$OUT/storico-tp.log"
    echo "$(tail -1 "$OUT/storico-tp.log"), $n file caricati"
  else
    echo "storico TCGplayer non aggiornato: $(tail -3 "$OUT/storico-tp.log" | tr '\n' ' ')"
  fi
}

# Storico dei prezzi gradati per ente e voto (prezzi/src/storico-gradate.js, 0.9.214): i prezzi per voto delle inserzioni eBay
# appena cercate ($1 = ebay.json) e quelli di PokemonPriceTracker letti dal servizio graded-price (tabella graded_prices, con
# la chiave segreta); un punto nel giorno di ogni lettura vera, file storico/v1/gr/<n>.json.
storico_gradate() {
  local n=0 gp="$OUT/graded_prices.json"
  curl -sS --fail -H "apikey: ${SUPABASE_SECRET_KEY:-}" -H "Authorization: Bearer ${SUPABASE_SECRET_KEY:-}" \
    "https://lafgthxgasunkxrgwqng.supabase.co/rest/v1/graded_prices?select=tcgplayer_id,data,fetched_at" -o "$gp" 2>/dev/null || { echo "storico gradate: prezzi PokemonPriceTracker non letti, oggi solo eBay"; echo '[]' > "$gp"; }
  if node prezzi/src/storico-gradate.js "$OUT/storico" "$1" "$gp" > "$OUT/storico-gr.log" 2>&1; then
    for f in "$OUT"/storico/gr/*.json; do [ -e "$f" ] || continue; carica "$f" "storico/v1/gr/$(basename "$f")" | grep -q caricato && n=$((n+1)); done
    copia_storico "$OUT/storico" "$OUT/storico-gr.log"
    echo "$(tail -1 "$OUT/storico-gr.log"), $n file caricati"
  else
    echo "storico dei gradati non aggiornato: $(tail -3 "$OUT/storico-gr.log" | tr '\n' ' ')"
  fi
}

storico_cardmarket() {
  local max=$1 n=0 f
  [ "${SENZA_CARICARE:-}" = 1 ] && [ "$max" -gt 2 ] && max=2
  if node prezzi/src/storico.js cm "$OUT/storico" "$max" > "$OUT/storico-cm.log" 2>&1; then
    carica "$OUT/storico/variazioni-cm.json" storico/v1/variazioni-cm.json > /dev/null
    for f in "$OUT"/storico/cm/*.json; do carica "$f" "storico/v1/cm/$(basename "$f")" | grep -q caricato && n=$((n+1)); done
    copia_storico "$OUT/storico" "$OUT/storico-cm.log"
    grep -E "^storico (Cardmarket, |degli oggetti)|archivio di Internet interrotto|^listino del " "$OUT/storico-cm.log"
    echo "$(tail -1 "$OUT/storico-cm.log"), $n file caricati"
  else
    echo "storico Cardmarket non aggiornato: $(tail -3 "$OUT/storico-cm.log" | tr '\n' ' ')"
  fi
}
# I test girano senza i segreti (non li usano: niente rete).
SENZA_SEGRETI=(env -u SUPABASE_SECRET_KEY -u R2_ACCESS_KEY_ID -u R2_SECRET_ACCESS_KEY -u CARDTRADER_TOKEN -u EBAY_APP_ID -u EBAY_CERT_ID)
# I test provano il lavoro com'è di partenza: gli interruttori qui sotto non devono arrivare a loro.
(cd prezzi && "${SENZA_SEGRETI[@]}" env -u PREZZI_FINTI -u PREZZI_CONDIZIONI -u EBAY_GRADATE_VERSIONE npm test --silent >/dev/null 2>&1) || { (cd prezzi && npm test 2>&1 | grep -E "✖|Error" | head -10) || true; echo "test del job falliti: niente pubblicazione"; exit 1; }

# Interruttori del lavoro notturno (29 dicembre 2026), tutti spenti di partenza: spenti, i file pubblicati sono quelli di prima. Li
# accende l'utente, cambiando 0 in 1 qui (o nell'ambiente, per una prova).
# PREZZI_FINTI: toglie dai file di lingua Pokémon i prezzi finti smentiti da un'altra condizione (withoutFakeHigh in stats.js; l'app li
#   toglie già da sé, PriceFixes.fakeHighPrice).
# PREZZI_CONDIZIONI: prezzi per condizione della 1ª edizione e delle foil nei cataloghi ("c1", onepiece.js) e delle offerte giapponesi in
#   asia.json ("cond", asia.js); yugioh.json cresce di 3,6 MB per ogni telefono. Da accendere una notte prima di
#   PriceFixes.ctFirstConditions e jaConditions, che senza non cambiano nulla.
# EBAY_GRADATE_VERSIONE: gradate Pokémon divise per versione (reverse, 1ª edizione...), circa 1.200 ricerche eBay in più nelle prime notti.
export PREZZI_FINTI=${PREZZI_FINTI:-0} PREZZI_CONDIZIONI=${PREZZI_CONDIZIONI:-0} EBAY_GRADATE_VERSIONE=${EBAY_GRADATE_VERSIONE:-0}

# Prezzi in vendita per condizione dei giochi CardTrader (29 dicembre 2026): servono solo alla misura «listino vendita», quindi in un
# file per gioco a parte, misura/v1/<gioco>.json, che nessun telefono scarica: fuori dai cataloghi, da DataUpdates.FILES
# nell'app e dalle cartelle dell'indice (INDICE_CARTELLE). ct-giochi.js li scrive in MISURA_DIR. Un caricamento fallito non è un
# errore della notte.
export MISURA_DIR="$OUT/misura"
carica_misura() {
  local f
  for f in "$MISURA_DIR"/*.json; do
    [ -e "$f" ] || continue
    NON_CARICATI=/dev/null carica "$f" "misura/v1/$(basename "$f")" || true
  done
}

# Carte libere Topps (prezzi/src/topps-libere.js, 26 novembre 2026): le Topps che gli utenti aggiungono a mano perché un
# catalogo non c'è (calcio, Formula 1, baseball...). Le carte si leggono dalle collezioni (solo set, numero, nome e versione
# delle copie "tt:-…"), i prezzi dalle inserzioni eBay del Regno Unito e degli Stati Uniti; nel file pubblicato solo id e
# prezzi. Lo stato delle ricerche è il file stesso: si parte da quello pubblicato (per uno nuovo TOPPS_LIBERE_NUOVO=1).
# Ogni notte nella parte "cardmarket" dopo le Topps, e a richiesta da sola (parte "topps-libere").
topps_libere() {
  local TL="$OUT/topps-libere"; mkdir -p "$TL"
  local LMAX=${TOPPS_LIBERE_MAX:-200}; [ "${SENZA_CARICARE:-}" = 1 ] && LMAX=0; [ -z "${EBAY_APP_ID:-}" ] && LMAX=0
  if scarica prezzi/v1/topps-libere.json "$TL/topps-libere.json" > /dev/null 2>&1 || [ "${TOPPS_LIBERE_NUOVO:-}" = 1 ]; then
    if node prezzi/src/topps-libere.js "$TL/topps-libere.json" "$LMAX" > "$TL/log.txt" 2>&1; then
      [ "$LMAX" -gt 0 ] && carica "$TL/topps-libere.json" prezzi/v1/topps-libere.json > /dev/null
      carica "$TL/log.txt" prezzi/topps-libere-log.txt text/plain > /dev/null
      grep -E '^! ' "$TL/log.txt" || true
      echo "$(tail -1 "$TL/log.txt")"
    else
      echo "Topps libere non aggiornate: $(tail -3 "$TL/log.txt" | tr '\n' ' ')"
    fi
  else
    echo "! Topps libere non aggiornate: prezzi/v1/topps-libere.json pubblicato non scaricato (per uno stato nuovo TOPPS_LIBERE_NUOVO=1)"
  fi
}

if [ "$PARTE" = prezzi ] || [ "$PARTE" = tutto ]; then
  # Catalogo TCGplayer completo (ultima fonte per le righe di Collectr che mancano altrove, e foto dei sigillati
  # che CardTrader non fotografa): ogni notte, prima dei prezzi.
  node prezzi/src/tcgplayer-all.js "$OUT/tcgplayer.json" > "$OUT/tcgplayer.log" &&
    carica "$OUT/tcgplayer.json" prezzi/v1/tcgplayer.json && echo "catalogo TCGplayer: $(tail -1 "$OUT/tcgplayer.log")" &&
    export TCGPLAYER_JSON="$OUT/tcgplayer.json" ||
    echo "catalogo TCGplayer non aggiornato"
  # Storico dei prezzi TCGplayer (grafico nella scheda delle carte): gli archivi di tcgcsv.com che mancano, al massimo
  # STORICO_MAX per notte (il passato dal 2024 si riempie in qualche notte), un file per gruppo (prezzi/src/storico.js).
  storico_tcgplayer "${STORICO_MAX:-40}"
  # Yu-Gi-Oh! gira nella parte "yugioh" (job parallelo su GitHub): qui i suoi file così come sono pubblicati (di stanotte
  # o della notte prima, secondo chi finisce prima), per le date dei set e le foto eBay dei suoi sigillati (il file dei
  # sigillati che ne esce non si carica: lo carica l'altra parte). Lo storico e le variazioni 24h di Yu-Gi-Oh! li fa la
  # sua parte, col catalogo appena costruito.
  export CT_GAMES_SKIP=yugioh
  # Scadenza della notte (9 novembre 2026: la parte durava 287 minuti su 350, e oltre il limite GitHub la annulla senza
  # pubblicare nulla): dopo PREZZI_MINUTI minuti dall'inizio della parte build.js non chiede più offerte a CardTrader,
  # prende quelle non ancora lette dall'ultima lettura dei giorni prima (cartelle ct-cache/<data>) e scrive comunque i
  # file. Dopo restano i blueprint dei giochi rimasti, i caricamenti, lo storico e la riserva: 15-20 minuti.
  PREZZI_MINUTI=${PREZZI_MINUTI:-290}
  if [ "$PREZZI_MINUTI" -gt 0 ] 2>/dev/null; then export CT_SCADENZA=$(( (INIZIO_S + PREZZI_MINUTI * 60) * 1000 )); fi
  node prezzi/src/build.js "$OUT/prezzi" || exit 1
  unset CT_SCADENZA
  mkdir -p "$OUT/yg"
  scarica prezzi/v1/yugioh.json "$OUT/yg/yugioh.json" > /dev/null 2>&1 || echo "yugioh.json non ancora pubblicato"
  scarica prezzi/v1/yugioh-sealed.json "$OUT/yg/yugioh-sealed.json" > /dev/null 2>&1 || true
  # Oggetti da collezione (medaglie Poste Italiane/Zecca...), elenco a mano in prezzi/dati/oggetti.json.
  node prezzi/src/oggetti.js prezzi/dati/oggetti.json "$OUT/prezzi/v1/sealed.json" || echo "oggetti non aggiunti"
  # Foto dei sigillati che né CardTrader né TCGplayer fotografano (Gem Pack cinesi, prodotti giapponesi, case...): la foto
  # di un'inserzione eBay dello stesso prodotto (prezzi/src/foto-ebay.js), al massimo FOTO_EBAY_MAX ricerche a notte;
  # la cache tiene le foto trovate e i tentativi a vuoto (si riprovano dopo 30 giorni).
  # Nelle prove (SENZA_CARICARE=1) nessuna ricerca nuova: si usano solo le foto già in cache. Se la cache pubblicata non si
  # scarica, niente ricerche e niente caricamento: ripartire da una cache vuota e ricaricarla cancellerebbe le foto trovate
  # nelle notti prima (stanotte i sigillati restano senza le foto eBay, che tornano al prossimo giro).
  MAXF=${FOTO_EBAY_MAX:-300}; [ "${SENZA_CARICARE:-}" = 1 ] && MAXF=0
  FOTO_CACHE=1
  if ! scarica prezzi/foto-ebay.json "$OUT/foto-ebay.json" > /dev/null 2>&1; then
    echo "! foto eBay: cache pubblicata (prezzi/foto-ebay.json) non scaricata: stanotte niente ricerche e sigillati senza le foto eBay"
    MAXF=0; FOTO_CACHE=0
  fi
  if node prezzi/src/foto-ebay.js "$OUT/foto-ebay.json" "$MAXF" "$OUT/prezzi/v1/sealed.json" \
      "$OUT/prezzi/v1/onepiece-sealed.json" "$OUT/prezzi/v1/lorcana-sealed.json" "$OUT/prezzi/v1/dragonball-sealed.json" "$OUT/yg/yugioh-sealed.json" > "$OUT/foto-ebay.log" 2>&1; then
    [ "$FOTO_CACHE" = 1 ] && carica "$OUT/foto-ebay.json" prezzi/foto-ebay.json > /dev/null
    grep -E '^(! )?quota eBay' "$OUT/foto-ebay.log"
    echo "$(grep '^Foto eBay dei sigillati' "$OUT/foto-ebay.log")"
  else
    echo "foto eBay dei sigillati non aggiornate: $(tail -2 "$OUT/foto-ebay.log" | tr '\n' ' ')"
  fi
  for f in "$OUT"/prezzi/v1/*.json; do carica "$f" "prezzi/v1/$(basename "$f")"; done
  carica "$OUT/prezzi/log.txt" prezzi/log.txt text/plain
  carica_misura
  # Storico delle stime CardTrader di One Piece, Lorcana e Dragon Ball (grafico e variazione 24h nell'app), dai cataloghi
  # appena costruiti. Non Yu-Gi-Oh! (10 novembre 2026): qui c'era il suo catalogo pubblicato in quel momento, e quando la
  # parte "yugioh" finiva dopo era quello di ieri, confrontato con se stesso: 0% per tutte le sue 46.413 carte.
  # Il file delle variazioni è uno solo per le due parti: storico.js tiene le voci dell'altra come sono pubblicate e le
  # legge subito prima di scrivere, quindi si carica per primo (i file dei set, che sono minuti di caricamenti, dopo).
  if node prezzi/src/storico.js ct "$OUT/storico" "$OUT/prezzi/v1/onepiece.json" "$OUT/prezzi/v1/lorcana.json" "$OUT/prezzi/v1/dragonball.json" > "$OUT/storico-ct.log" 2>&1; then
    carica "$OUT/storico/variazioni-ct.json" storico/v1/variazioni-ct.json > /dev/null
    n=0; for f in "$OUT"/storico/ct/*.json; do carica "$f" "storico/v1/ct/$(basename "$f")" | grep -q caricato && n=$((n+1)); done
    copia_storico "$OUT/storico" "$OUT/storico-ct.log"
    echo "$(tail -1 "$OUT/storico-ct.log"), $n file caricati"
  else
    echo "storico CardTrader non aggiornato: $(tail -3 "$OUT/storico-ct.log" | tr '\n' ' ')"
  fi

  # Date di uscita dei set (ordine dei set in collezione): solo le schede TCGdex nuove, il resto ogni notte.
  # Anche i set dei giochi CardTrader (dal gruppo TCGplayer delle loro carte) e le espansioni dei loro sigillati.
  node prezzi/src/set-dates.js "$DATI/date-set.json" "$OUT/prezzi/v1/sealed.json" "$OUT/date-set.json" \
    "$OUT"/prezzi/v1/onepiece.json "$OUT"/prezzi/v1/lorcana.json "$OUT"/prezzi/v1/dragonball.json "$OUT"/yg/yugioh.json \
    "$OUT"/prezzi/v1/onepiece-sealed.json "$OUT"/prezzi/v1/lorcana-sealed.json "$OUT"/prezzi/v1/dragonball-sealed.json "$OUT"/yg/yugioh-sealed.json \
    > "$OUT/date-set.log" &&
    carica "$OUT/date-set.json" carte/v1/date-set.json && echo "date dei set: $(tail -1 "$OUT/date-set.log")" ||
    echo "date dei set non aggiornate"

  # Storie vere dei prodotti sigillati (curiosità della scheda, 0.9.207): fatti di Bulbapedia raccolti a mano dal Chrome
  # dell'utente (scripts/storie-bulbapedia.py) e salvati nel repo; qui solo pubblicati (carica salta il file se è uguale).
  if [ -s prezzi/dati/storie-sealed.json ]; then
    carica prezzi/dati/storie-sealed.json carte/v1/storie-sealed.json && echo "storie dei sigillati pubblicate" ||
      echo "storie dei sigillati non pubblicate"
  fi

  # Prezzi TCGplayer delle carte giapponesi (terza fonte, da tcgcsv.com): ogni notte.
  node prezzi/src/tcgplayer-ja.js "$OUT/tcgplayer-ja.json" > "$OUT/tcgplayer-ja.log" &&
    carica "$OUT/tcgplayer-ja.json" prezzi/v1/tcgplayer-ja.json && echo "prezzi TCGplayer giapponesi: $(tail -1 "$OUT/tcgplayer-ja.log")" ||
    echo "prezzi TCGplayer giapponesi non aggiornati"

  # Riserva su GitHub (branch "prezzi"): tutti i file di prezzi/v1, compresi quelli delle altre parti.
  cp "$OUT/tcgplayer.json" "$OUT/tcgplayer-ja.json" "$OUT/prezzi/v1/" 2>/dev/null
  scarica prezzi/v1/cardmarket.json "$OUT/prezzi/v1/cardmarket.json" || echo "riserva: cardmarket.json non scaricato"
  scarica prezzi/v1/cm-prezzi.json "$OUT/prezzi/v1/cm-prezzi.json" || echo "riserva: cm-prezzi.json non scaricato"
  riserva "$OUT/prezzi" prezzi
  # In fondo al registro (stato/prezzi.json tiene le ultime righe): durata e chiamate a CardTrader e, se la scadenza della
  # notte è scattata, quante letture di offerte vengono dai giorni prima e quante sono rimandate.
  echo "offerte CardTrader: $(tail -1 "$OUT/prezzi/log.txt" 2>/dev/null)"
fi

if [ "$PARTE" = yugioh ] || [ "$PARTE" = tutto ]; then
  # Yu-Gi-Oh! (CardTrader gioco 4: 691 espansioni × 7 lingue, ore di chiamate): catalogo e sigillati in una parte propria,
  # in parallelo con "prezzi" su GitHub, così non allunga la notte degli altri giochi. Stesso codice di ct-giochi.js;
  # le foto eBay dei sigillati le cerca la parte "prezzi" (cache prezzi/foto-ebay.json), qui si applicano solo quelle già trovate.
  mkdir -p "$OUT/yugioh"
  # YG_DIR prima di node (dopo lo script era un argomento, non una variabile: il 4 novembre 2026 il catalogo non si salvava).
  if YG_DIR="$OUT/yugioh" CT_CACHE="${CT_CACHE:-}" node --input-type=module -e "
      import { CardTrader } from './prezzi/src/cardtrader.js';
      import { buildCtGameFiles } from './prezzi/src/ct-giochi.js';
      // Offerte a rotazione: quelle lette negli ultimi 3 giorni restano buone; dopo YG_MINUTI minuti (270, GitHub ferma il
      // job a 350) non si chiede più nulla e si usa l'ultima lettura dei giorni prima: il catalogo si pubblica ogni notte
      // (il 4 novembre 2026 il primo giro intero ha superato le 6 ore e non ha pubblicato niente).
      const started = Date.now();
      const ct = new CardTrader({
        token: process.env.CARDTRADER_TOKEN, cacheDir: process.env.CT_CACHE || null,
        reuseDays: Number(process.env.CT_REUSE_DAYS || 3), deadline: started + Number(process.env.YG_MINUTI || 270) * 60000,
      });
      const log = await buildCtGameFiles({ ct, dir: process.env.YG_DIR, only: ['yugioh'], maxExpansions: Number(process.env.MAX_EXPANSIONS || Infinity) });
      log.push('Fatto in ' + Math.round((Date.now() - started) / 60000) + ' minuti, ' + ct.calls + ' chiamate a CardTrader' + (ct.cached ? ', ' + ct.cached + ' dalla cache di oggi' : '') +
        (ct.reused ? ', ' + ct.reused + ' letture dei giorni prima' : '') + (ct.skipped ? ', ' + ct.skipped + ' rimandate alla prossima notte' : '') + '.');
      console.log(log.join('\n'));
    " > "$OUT/yugioh/log.txt" 2>&1 && [ -s "$OUT/yugioh/yugioh.json" ]; then
    scarica prezzi/foto-ebay.json "$OUT/yugioh/foto-ebay.json" > /dev/null 2>&1 ||
      echo "! foto eBay: cache pubblicata non scaricata: stanotte i sigillati Yu-Gi-Oh! senza le foto eBay"
    node prezzi/src/foto-ebay.js "$OUT/yugioh/foto-ebay.json" 0 "$OUT/yugioh/yugioh-sealed.json" >> "$OUT/yugioh/log.txt" 2>&1 || true
    carica "$OUT/yugioh/yugioh.json" prezzi/v1/yugioh.json
    carica "$OUT/yugioh/yugioh-sealed.json" prezzi/v1/yugioh-sealed.json
    carica_misura
    carica "$OUT/yugioh/log.txt" prezzi/yugioh-log.txt text/plain
    echo "Yu-Gi-Oh!: $(grep -E '^Yu-Gi-Oh!: [0-9]+ espansioni' "$OUT/yugioh/log.txt" | head -1) · $(tail -1 "$OUT/yugioh/log.txt")"
    # Storico e variazioni 24h di Yu-Gi-Oh! (grafico e badge nell'app), col catalogo appena costruito: un punto al giorno,
    # sempre da questa parte. Le variazioni degli altri giochi nel file restano come le ha pubblicate la parte "prezzi";
    # il file delle variazioni si carica per primo (vedi la parte "prezzi").
    if node prezzi/src/storico.js ct "$OUT/yugioh/storico" "yg=$OUT/yugioh/yugioh.json" > "$OUT/yugioh/storico-ct.log" 2>&1; then
      carica "$OUT/yugioh/storico/variazioni-ct.json" storico/v1/variazioni-ct.json > /dev/null
      n=0; for f in "$OUT"/yugioh/storico/ct/*.json; do carica "$f" "storico/v1/ct/$(basename "$f")" | grep -q caricato && n=$((n+1)); done
      copia_storico "$OUT/yugioh/storico" "$OUT/yugioh/storico-ct.log"
      echo "$(tail -1 "$OUT/yugioh/storico-ct.log"), $n file caricati"
    else
      echo "storico Yu-Gi-Oh! non aggiornato: $(tail -3 "$OUT/yugioh/storico-ct.log" | tr '\n' ' ')"
    fi
  else
    echo "Yu-Gi-Oh! non aggiornato: $(tail -3 "$OUT/yugioh/log.txt" 2>/dev/null | tr '\n' ' ')"
  fi
fi

if [ "$PARTE" = cardmarket ] || [ "$PARTE" = tutto ]; then
  # Prodotti Cardmarket sbagliati di TCGdex, con i prezzi giusti dal listino Cardmarket (prezzi/src/cardmarket.js).
  # Le carte TCGdex (catalogo inglese e giapponese) restano in cache: ogni notte si rileggono quelle con prezzi TCGplayer
  # (finiscono nel file dei prezzi, vedi cm-prezzi.js) e quelle senza prodotto; il lunedì tutte (RILEGGI: quelle che
  # non rispondono tengono i dati di prima, invece di sparire dal file come quando la cache si buttava).
  CARTE="$DATI/tcgdex-carte.json"
  CARTE_JA="$DATI/tcgdex-carte-ja.json"
  if [ "$(date +%u)" = 1 ]; then export RILEGGI=1; fi
  node prezzi/src/tcgdex-scan.js "$CARTE" > "$OUT/cardmarket.log" &&
    node prezzi/src/cardmarket.js "$CARTE" "$OUT/cardmarket.json" >> "$OUT/cardmarket.log" &&
    carica "$OUT/cardmarket.json" prezzi/v1/cardmarket.json && carica "$OUT/cardmarket.log" prezzi/cardmarket-log.txt text/plain &&
    echo "correzioni Cardmarket: $(tail -1 "$OUT/cardmarket.log")" || echo "correzioni Cardmarket non aggiornate"
  # Prezzi Cardmarket e TCGplayer di tutte le carte TCGdex in un file solo (prezzi/src/cm-prezzi.js): l'app aggiorna i
  # prezzi della collezione da qui, senza chiedere a TCGdex una carta alla volta.
  # Il catalogo TCGplayer pubblicato (parte "prezzi") dà un prezzo alle carte che TCGdex lascia senza fonte (tcgplayerFill
  # in cm-prezzi.js: Volta Cromatica di Destino Sfuggente...) e serve alle correzioni dei collegamenti TCGplayer (sottoserie
  # Trainer Gallery e Radiant Collection, tabella a mano tcgplayer-a-mano.json) e alle versioni dei mazzi dei Mondiali. Se non
  # si scarica, quella notte niente di tutto questo: le carte delle sottoserie e della tabella tornano ai collegamenti
  # sbagliati di TCGdex (prezzi, gradate e grafici di quel giorno). Se si scarica ma è rovinato, cm-prezzi.js si ferma e resta
  # il cm-prezzi.json di ieri. Tutti e due i casi in una riga «!» di cm-prezzi.js, che va nello stato della parte con le altre
  # righe «!» del suo registro (grep qui sotto).
  # Le correzioni di cardmarket.js appena scritte danno anche i prodotti della sola carta ("own": Milotic di Supreme Victors).
  scarica prezzi/v1/tcgplayer.json "$OUT/tcgplayer-catalogo.json" && CATALOGO_TP="$OUT/tcgplayer-catalogo.json" || CATALOGO_TP=""
  node prezzi/src/tcgdex-scan.js "$CARTE_JA" ja > "$OUT/cm-prezzi.log" &&
    TCGPLAYER_JSON="$CATALOGO_TP" CARDMARKET_JSON="$OUT/cardmarket.json" node prezzi/src/cm-prezzi.js "$CARTE" "$OUT/cm-prezzi.json" "$CARTE_JA" >> "$OUT/cm-prezzi.log" &&
    carica "$OUT/cm-prezzi.json" prezzi/v1/cm-prezzi.json &&
    echo "$(tail -1 "$OUT/cm-prezzi.log")" || echo "prezzi Cardmarket delle carte non aggiornati"
  # Carte TCGdex non lette o rimandate (TCGdex lento): nel registro, così si vede dallo stato della parte.
  grep -hE "carte non lette|tempo finito" "$OUT/cardmarket.log" "$OUT/cm-prezzi.log" 2>/dev/null | sed 's/^ */TCGdex: /'
  # Le righe «!» di cm-prezzi.js (catalogo TCGplayer non letto, correzioni a mano da togliere): nello stato della parte.
  grep -h "^!" "$OUT/cm-prezzi.log" 2>/dev/null | sed 's/^! /! cm-prezzi: /'
  # Lo stesso per cardmarket.js, con la riga dei suoi conteggi: le ultime dodici, perché lo stato ne tiene quaranta in tutto.
  grep -hE "^(!|conteggi: )" "$OUT/cardmarket.log" 2>/dev/null | tail -12 | sed 's/^! /! cardmarket: /; s/^conteggi: /conteggi cardmarket: /'
  unset RILEGGI
  # Giochi sui prezzi dell'app (prezzi/src/giochi.js, 0.9.175): un campione di carte di ogni gioco col prezzo, che cambia
  # ogni notte, e le domande della sfida del giorno e di quella della settimana, uguali per tutti (quelle già pubblicate
  # restano come sono). I cataloghi degli altri giochi sono quelli pubblicati in questo momento. I prezzi delle carte vengono
  # dal listino unico pubblicato (17 dicembre 2026: lo stesso valore delle schede dell'app): il listino di stanotte esce dopo
  # questa parte, quindi è quello della notte prima, e la riga del registro dice di che giorno è; senza listino (manifesto che
  # non si legge o più vecchio di 3 giorni) giochi.json non si scrive e restano le sfide già pubblicate.
  GI="$OUT/giochi"; mkdir -p "$GI"
  for f in onepiece.json lorcana.json dragonball.json yugioh.json sealed.json onepiece-sealed.json lorcana-sealed.json dragonball-sealed.json yugioh-sealed.json; do scarica "prezzi/v1/$f" "$GI/$f" > /dev/null || echo "giochi: $f non scaricato, quel gioco resta senza carte nuove"; done
  node prezzi/src/giochi.js "$CARTE" "$GI" "$OUT/giochi.json" > "$OUT/giochi.log" 2>&1 &&
    carica "$OUT/giochi.json" giochi/v1/giochi.json > /dev/null && echo "$(tail -1 "$OUT/giochi.log")" ||
    echo "giochi non aggiornati: $(tail -2 "$OUT/giochi.log" | tr '\n' ' ')"
  # Illustratore di ogni carta (prezzi/src/illustratori.js, 0.9.184), per sfogliare le carte per illustratore: Pokémon da
  # TCGdex (inglese e lingue asiatiche, una richiesta per illustratore: meno di un minuto), Lorcana da LorcanaJSON sul
  # catalogo pubblicato. Una lingua che TCGdex non dà resta com'è nel file pubblicato.
  node prezzi/src/illustratori.js "$CARTE" "$GI/lorcana.json" "$OUT/illustratori.json" > "$OUT/illustratori.log" 2>&1 &&
    carica "$OUT/illustratori.json" carte/v1/illustratori.json > /dev/null && echo "$(tail -1 "$OUT/illustratori.log")" ||
    echo "illustratori non aggiornati: $(tail -2 "$OUT/illustratori.log" | tr '\n' ' ')"
  # Storico Cardmarket di tutti i prodotti: oggi, e qualche giorno passato che manca (il recupero intero: parte "storico").
  storico_cardmarket "${STORICO_CM_ARCHIVIO:-10}"
  # Prezzi chiesti su eBay per lingua, variante e voto (prezzi/src/ebay-prezzi.js): tutti i prodotti a rotazione, i più
  # cari più spesso, al massimo EBAY_BUDGET ricerche a notte. Il file si accumula: si parte da quello di ieri.
  # Nelle prove (SENZA_CARICARE=1) niente ricerche: consumerebbero la quota eBay della notte senza salvare nulla.
  if [ -n "${EBAY_APP_ID:-}" ] && [ "${SENZA_CARICARE:-}" != 1 ]; then
    EB="$OUT/ebay"; mkdir -p "$EB"
    for f in onepiece.json lorcana.json dragonball.json yugioh.json sealed.json onepiece-sealed.json lorcana-sealed.json dragonball-sealed.json yugioh-sealed.json tcgplayer.json; do scarica "prezzi/v1/$f" "$EB/$f" > /dev/null || echo "eBay: $f non scaricato, quei prodotti stanotte non si cercano"; done
    scarica carte/v1/asia.json "$EB/asia.json" > /dev/null || echo "eBay: asia.json non scaricato, le carte giapponesi stanotte non si cercano"
    # Il file si accumula: senza quello pubblicato (rete, R2) stanotte niente ricerche. Prima si ripartiva da un file vuoto e
    # lo si ricaricava sopra quello vero: i prezzi eBay di tutti i prodotti non cercati stanotte sarebbero spariti.
    EBAY_FILE=1
    if ! scarica prezzi/v1/ebay.json "$EB/ebay.json" > /dev/null; then
      if [ "${EBAY_NUOVO:-}" = 1 ]; then echo '{"v":1,"p":{}}' > "$EB/ebay.json"
      else echo "! prezzi eBay non aggiornati: prezzi/v1/ebay.json pubblicato non scaricato (restano quelli dei giorni prima; per un file nuovo EBAY_NUOVO=1)"; EBAY_FILE=0; fi
    fi
    if [ "$EBAY_FILE" = 1 ] && node prezzi/src/ebay-universo.js "$CARTE" "$CARTE_JA" "$EB" "$EB/universo.json" > "$OUT/ebay.log" 2>&1 &&
      node prezzi/src/ebay-prezzi.js "$EB/universo.json" "$EB/ebay.json" >> "$OUT/ebay.log" 2>&1; then
      carica "$EB/ebay.json" prezzi/v1/ebay.json > /dev/null
      carica "$OUT/ebay.log" prezzi/ebay-log.txt text/plain > /dev/null
      # Quota del giorno (ebay-quota.js) e "quota finita" nello stato della parte, non solo nel registro.
      grep -E '^(! )?quota eBay' "$OUT/ebay.log"
      echo "$(tail -1 "$OUT/ebay.log")"
      storico_gradate "$EB/ebay.json"
    elif [ "$EBAY_FILE" = 1 ]; then
      echo "prezzi eBay non aggiornati: $(tail -3 "$OUT/ebay.log" | tr '\n' ' ')"
    fi
  fi

  # Topps (prezzi/src/topps.js, 22 novembre 2026): l'elenco delle carte sta nel repo (prezzi/dati/topps-pokemon.json),
  # prezzi e foto dalle inserzioni eBay, al massimo TOPPS_EBAY_MAX ricerche a notte a rotazione (dopo i prezzi eBay degli
  # altri prodotti, con il margine della quota per chi viene dopo). Lo stato delle ricerche si accumula come ebay.json:
  # si parte da quello pubblicato (per uno nuovo TOPPS_NUOVO=1). Nelle prove (SENZA_CARICARE=1) niente ricerche.
  if [ -s prezzi/dati/topps-pokemon.json ]; then
    TP="$OUT/topps"; mkdir -p "$TP"
    TMAX=${TOPPS_EBAY_MAX:-300}; [ "${SENZA_CARICARE:-}" = 1 ] && TMAX=0; [ -z "${EBAY_APP_ID:-}" ] && TMAX=0
    if scarica prezzi/v1/topps-ebay.json "$TP/topps-ebay.json" > /dev/null 2>&1 || [ "${TOPPS_NUOVO:-}" = 1 ]; then
      if TCGPLAYER_JSON="${CATALOGO_TP:-}" node prezzi/src/topps.js prezzi/dati/topps-pokemon.json "$TP/topps-ebay.json" "$TP/topps.json" "$TMAX" > "$TP/log.txt" 2>&1; then
        carica "$TP/topps.json" prezzi/v1/topps.json > /dev/null
        [ "$TMAX" -gt 0 ] && carica "$TP/topps-ebay.json" prezzi/v1/topps-ebay.json > /dev/null
        carica "$TP/log.txt" prezzi/topps-log.txt text/plain > /dev/null
        grep -E '^(! )?quota eBay' "$TP/log.txt"
        echo "$(tail -1 "$TP/log.txt")"
        # Storico dei prezzi Topps (grafico e variazione 24h nell'app), come gli altri giochi del catalogo: un punto al giorno.
        if node prezzi/src/storico.js ct "$TP/storico" "tt=$TP/topps.json" > "$TP/storico-ct.log" 2>&1; then
          carica "$TP/storico/variazioni-ct.json" storico/v1/variazioni-ct.json > /dev/null
          n=0; for f in "$TP"/storico/ct/*.json; do carica "$f" "storico/v1/ct/$(basename "$f")" | grep -q caricato && n=$((n+1)); done
          echo "$(tail -1 "$TP/storico-ct.log"), $n file caricati"
        else
          echo "storico Topps non aggiornato: $(tail -3 "$TP/storico-ct.log" | tr '\n' ' ')"
        fi
      else
        echo "Topps non aggiornato: $(tail -3 "$TP/log.txt" | tr '\n' ' ')"
      fi
    else
      echo "! Topps non aggiornato: prezzi/v1/topps-ebay.json pubblicato non scaricato (per uno stato nuovo TOPPS_NUOVO=1)"
    fi
  fi
  topps_libere
fi

# A richiesta (workflow "Dati notturni", parte "topps-libere"): solo i prezzi delle carte libere Topps, senza aspettare la notte.
if [ "$PARTE" = topps-libere ]; then
  topps_libere
fi

# Immagini di riserva e carte dei set asiatici: una volta a settimana (lunedì), con FORZA_IMMAGINI=1 o a richiesta.
if [ "$PARTE" = storico ]; then
  # A mano (workflow "Dati notturni", parte "storico"): solo lo storico, coi giorni passati che mancano tutti in una volta:
  # Cardmarket dall'archivio di Internet e TCGplayer da tcgcsv.com (che dopo una settantina di archivi di fila limita le
  # richieste: una pausa tra l'uno e l'altro). STORICO_SOLO=cm o tp per farne uno solo.
  SOLO=${STORICO_SOLO:-}
  if [ -z "$SOLO" ] || [ "$SOLO" = cm ]; then storico_cardmarket "${STORICO_CM_ARCHIVIO:-80}"; fi
  if [ -z "$SOLO" ] || [ "$SOLO" = tp ]; then export STORICO_PAUSA_MS=${STORICO_PAUSA_MS:-2000}; storico_tcgplayer "${STORICO_MAX:-70}"; fi
fi

# Nessun set vuoto nell'app (richiesto dall'utente l'11 novembre 2026: "né ora né tra 10 anni"): ogni notte i set delle
# lingue asiatiche che TCGdex elenca senza carte, e che il catalogo asiatico non copre già con CardTrader, si riempiono
# da soli: i giapponesi da TCGplayer, cinese tradizionale / indonesiano / thailandese dal sito ufficiale
# asia.pokemon-card.com (prezzi/immagini/asia-ufficiale.py: legge solo i set nuovi, il file pubblicato fa da memoria, e
# salva le foto in piccolo nello spazio file). prezzi/src/asia-vuoti.js li unisce al catalogo pubblicato, senza
# CardTrader (il catalogo intero lo rifà asia.js il lunedì, che alla fine chiama la stessa funzione). Se un set resta
# vuoto la parte finisce in errore: GitHub manda l'email e stato/asia.json dice quale.
if [ "$PARTE" = asia ] || [ "$PARTE" = tutto ]; then
  echo "=== asia"
  ASIA_ESITO=0
  if scarica carte/v1/asia.json "$OUT/asia-prima.json"; then
    scarica carte/v1/asia-ufficiale.json "$OUT/uff-prima.json" 2>/dev/null || echo "sito ufficiale asiatico: nessun file precedente"
    UFF_OPZ=""; [ "${SENZA_CARICARE:-}" = 1 ] && UFF_OPZ="--senza-caricare"
    python3 prezzi/immagini/asia-ufficiale.py "$OUT/asia-ufficiale.json" --prima "$OUT/uff-prima.json" --catalogo "$OUT/asia-prima.json" --minuti "${ASIA_MINUTI:-120}" $UFF_OPZ > "$OUT/uff.log" 2>&1 &&
      [ -s "$OUT/asia-ufficiale.json" ] && carica "$OUT/asia-ufficiale.json" carte/v1/asia-ufficiale.json > /dev/null &&
      { grep -E "^!|rimandato" "$OUT/uff.log" | head -20; tail -1 "$OUT/uff.log"; } ||
      echo "sito ufficiale asiatico non letto: $(tail -2 "$OUT/uff.log" | tr '\n' ' ')"
    if node prezzi/src/asia-vuoti.js "$OUT/asia-prima.json" "$OUT/asia-pieno.json" > "$OUT/vuoti.log" 2>&1; then
      cat "$OUT/vuoti.log"
      carica "$OUT/asia-pieno.json" carte/v1/asia.json
      grep -q "ANCORA VUOTI" "$OUT/vuoti.log" && ASIA_ESITO=3
    else
      echo "set vuoti non controllati: $(tail -3 "$OUT/vuoti.log" | tr '\n' ' ')"; ASIA_ESITO=2
    fi
  else
    echo "catalogo asiatico non scaricato"; ASIA_ESITO=2
  fi
  [ "$PARTE" = asia ] && [ "$ASIA_ESITO" != 0 ] && exit "$ASIA_ESITO"
fi

if [ "$PARTE" = immagini ] || { [ "$PARTE" = tutto ] && { [ "$(date +%u)" = 1 ] || [ "${FORZA_IMMAGINI:-}" = 1 ]; }; }; then
  echo "=== immagini"
  git clone -q --depth 1 --filter=blob:none --sparse https://github.com/tcgdex/cards-database.git "$OUT/tcgdex" &&
    git -C "$OUT/tcgdex" sparse-checkout set data &&
    git clone -q --depth 1 https://github.com/PokemonTCG/pokemon-tcg-data.git "$OUT/ptcg" &&
    node prezzi/immagini/cardtrader.js "$OUT/ct.json" > "$OUT/img.log" &&
    mkdir -p "$OUT/img/v1" &&
    python3 prezzi/immagini/genera.py "$OUT/tcgdex/data" "$OUT/ptcg" "$OUT/img/v1/images.json" "$OUT/ct.json" >> "$OUT/img.log" &&
    python3 prezzi/immagini/verifica.py "$OUT/img/v1/images.json" >> "$OUT/img.log" &&
    carica "$OUT/img/v1/images.json" immagini/v1/images.json && carica "$OUT/img.log" immagini/log.txt text/plain &&
    echo "immagini di riserva: $(tail -1 "$OUT/img.log")" && riserva "$OUT/img" immagini ||
    echo "immagini non aggiornate (vedi sopra)"
  # Carte dei set asiatici che TCGdex ha solo di nome (prezzi/src/asia.js).
  node prezzi/src/asia.js "$OUT/asia.json" && carica "$OUT/asia.json" carte/v1/asia.json &&
    echo "carte dei set asiatici aggiornate" || echo "carte dei set asiatici non aggiornate"
  # Impronte di tutte le carte per il "confronto foto" dell'app (prezzi/immagini/impronte.py, serve Pillow+numpy):
  # le impronte già calcolate si riusano, si scaricano solo le immagini delle carte nuove.
  scarica carte/v1/impronte.json "$OUT/impronte-prima.json" || echo "impronte: nessun file precedente"
  scarica prezzi/v1/onepiece.json "$OUT/onepiece-impronte.json" || echo "impronte: onepiece.json non scaricato"
  scarica prezzi/v1/lorcana.json "$OUT/lorcana-impronte.json" || echo "impronte: lorcana.json non scaricato"
  scarica prezzi/v1/dragonball.json "$OUT/dragonball-impronte.json" || echo "impronte: dragonball.json non scaricato"
  scarica prezzi/v1/yugioh.json "$OUT/yugioh-impronte.json" || echo "impronte: yugioh.json non scaricato"
  # Al massimo 150 minuti per giro (dentro le 4 ore della parte): quello che resta si fa il lunedì dopo.
  python3 prezzi/immagini/impronte.py "$OUT/impronte.json" --minuti "${IMPRONTE_MINUTI:-150}" --prima "$OUT/impronte-prima.json" --onepiece "$OUT/onepiece-impronte.json" --lorcana "$OUT/lorcana-impronte.json" --dragonball "$OUT/dragonball-impronte.json" --yugioh "$OUT/yugioh-impronte.json" > "$OUT/impronte.log" 2>&1 &&
    [ -s "$OUT/impronte.json" ] &&
    carica "$OUT/impronte.json" carte/v1/impronte.json && carica "$OUT/impronte.log" carte/impronte-log.txt text/plain &&
    echo "impronte: $(tail -1 "$OUT/impronte.log")" || echo "impronte non aggiornate (vedi $(tail -1 "$OUT/impronte.log" 2>/dev/null))"
fi
# Listino unico (tappa 2b, 2 dicembre 2026; in prova): il valore finale di ogni prodotto in ogni lingua, versione e condizione,
# calcolato con lo stesso codice dell'app (pacchetto motore-listino/, costruito sul Mac da pubblica-sito-e-job.sh dalla
# cartella listino/ del repo privato) sui file della notte così come sono pubblicati su R2, cioè quelli che vedono i telefoni.
# Parte "listino", dopo tutte le parti che fanno gli ingredienti e prima di "indice" (workflow prezzi.yml).
#  1. pacchetto: motore-listino/ (o LISTINO_PACCHETTO, sul Mac listino/build/install/listino) controllato con SHA256SUMS;
#     regole = versione dell'app + commit da motore-listino/versione.txt;
#  2. ingredienti: l'elenco lo dà il programma (`listino ingredienti`, Ingredienti.kt), scaricati da DATI_URL coi nomi del
#     telefono; se uno non si scarica il listino non si calcola (resta quello di ieri, la parte va in errore): senza un file
#     il calcolo darebbe valori diversi da quelli dei telefoni senza accorgersene. Il programma non va mai in rete (se ci prova
#     esce con errore). Ingredienti e motore vanno nello stato subito, anche se poi il calcolo non riesce;
#  3. chiavi delle copie salvate (prezzi/src/chiavi-copie.js, solo prodotto, gioco, lingua, variante e dettaglio; con
#     LISTINO_CHIAVI=<file> da un file, per le prove): se la lettura non riesce il listino si fa senza e lo stato lo dice;
#  4. calcolo con Java 21 (JAVA_HOME_21_X64 su GitHub, ~/.collectorone/jdk21 sul Mac), al massimo LISTINO_MINUTI minuti, senza
#     i segreti nell'ambiente; se non riesce, le ultime righe del suo registro vanno nello stato (solo id di prodotti);
#  5. confronto col listino pubblicato ieri e piano dei caricamenti (prezzi/src/listino-notte.js): un file molto più piccolo
#     di ieri (righe o righe con valore) resta quello di ieri e la parte finisce in errore, finché non lo si accetta a mano
#     (LISTINO_ACCETTA=<nomi|tutti>, input "listino_accetta") o lo si scrive in anticipo in prezzi/dati/listino-cali-attesi.json
#     (cali previsti da un rilascio, accettati da soli nei giorni scritti); senza il manifesto di ieri non si calcola (per il primo:
#     LISTINO_NUOVO=1; nelle prove si calcola senza confronto);
#  6. caricamenti in LISTINO_CARTELLA: prima i file, per ultimo il manifesto, e solo se tutti i file sono caricati. Con
#     SENZA_CARICARE=1 niente caricamenti. Dal 16 dicembre 2026 (deciso dall'utente: "Sì, punto 3") è la cartella definitiva
#     listino/v1, quella che leggono le app dalla 0.9.263: **è l'interruttore del listino per tutti**. Prima (2-15 dicembre) il
#     listino usciva in prova in listino-prova/v1, che nessuna app legge tranne il proprietario con «Listino in prova». Per
#     spegnerlo: togliere listino/v1/manifesto.json (le app tornano al calcolo sul telefono dopo il secondo 404) e rimettere
#     listino-prova/v1 in LISTINO_CARTELLA, in cima allo script (da lì la leggono anche le sfide di giochi.js, che così
#     continuano col listino in prova). Il primo giro nella cartella nuova va lanciato con LISTINO_NUOVO=1 (input "listino_nuovo").
# Dopo un giro a mano di una parte che fa ingredienti (prezzi, yugioh, cardmarket, asia, immagini) il listino non si rifà da
# solo: rilanciare anche la parte "listino".
# Gradate nel listino (dicembre 2026; decisioni dell'utente del 16 dicembre 2026), prima del calcolo: il piano delle richieste a
# PokemonPriceTracker (prezzi/src/gradate-piano.js: copie gradate delle collezioni, poi le carte che valgono di più, mai le
# asiatiche) va alla coda del servizio graded-price, che in modo «notte» ne chiede al massimo 30 coi crediti del giorno; poi la
# fotografia dei dati di PokemonPriceTracker (prezzi/src/gradate-ppt.js, $L/gradate-ppt.json, mai pubblicata) e l'ora della
# fotografia ($L/gradate-ora.txt: le «aggiunte di oggi» di prima le ha già il listino). Coda e giro del servizio non fermano il
# listino; la fotografia sì (senza, le gradate Pokémon perderebbero il prezzo di PokemonPriceTracker). Nelle prove
# (SENZA_CARICARE=1) e con GRADATE_NOTTE=0 niente coda né crediti spesi.
GRADATE_URL=https://lafgthxgasunkxrgwqng.supabase.co/functions/v1/graded-price
gradate_servizio() {
  curl "${CURL_LIMITI[@]}" -sS -X POST "$GRADATE_URL" -H "apikey: ${SUPABASE_SECRET_KEY:-}" \
    -H "Authorization: Bearer ${SUPABASE_SECRET_KEY:-}" -H "Content-Type: application/json" --data-binary "$1"
}
gradate_notte() {
  local L=$1 giorno=$2 chiavi=$3 r
  if [ "${SENZA_CARICARE:-}" != 1 ] && [ "${GRADATE_NOTTE:-1}" = 1 ] && [ -f "$L/ieri.json" ]; then
    if node prezzi/src/gradate-ppt.js "$L/gradate-ppt-prima.json" > "$L/gradate.log" 2>&1 &&
        node prezzi/src/gradate-piano.js "$DATI_URL/$LISTINO_CARTELLA" "$chiavi" "$L/gradate-ppt-prima.json" "$giorno" \
          > "$L/gradate-coda.json" 2>> "$L/gradate.log"; then
      tail -1 "$L/gradate.log"
      r=$(gradate_servizio "@$L/gradate-coda.json" 2>&1 | head -c 300)
      echo "gradate, coda del servizio: $r"
      r=$(gradate_servizio '{"mode":"notte"}' 2>&1 | head -c 300)
      echo "gradate, richieste della notte a PokemonPriceTracker: $r"
    else
      echo "! gradate: piano delle richieste non fatto ($(tail -1 "$L/gradate.log"))"
    fi
  fi
  date -u +%FT%TZ > "$L/gradate-ora.txt"
  if ! node prezzi/src/gradate-ppt.js "$L/gradate-ppt.json" > "$L/gradate-ppt.log" 2>&1; then
    echo "! listino non calcolato: dati di PokemonPriceTracker non letti ($(tail -1 "$L/gradate-ppt.log"))"; return 1
  fi
  tail -1 "$L/gradate-ppt.log"
}
# Dopo il manifesto del listino: le «aggiunte di oggi» del servizio ripartono dal giorno nuovo (quelle di prima dell'ora della
# fotografia sono già nel listino). Non se un file delle gradate Pokémon è rimasto quello di ieri (non le avrebbe).
gradate_giorno() {
  local L=$1 giorno=$2
  [ "${SENZA_CARICARE:-}" != 1 ] && [ -f "$L/gradate-ora.txt" ] || return 0
  if python3 -c 'import json,sys; t=json.load(open(sys.argv[1])).get("tenuti",{}); sys.exit(1 if any(n.startswith("gradate-pokemon") for n in t) else 0)' "$L/piano/dettaglio.json" 2>/dev/null; then
    echo "gradate, aggiunte di oggi: $(gradate_servizio "{\"mode\":\"giorno\",\"day\":\"$giorno\",\"cutoff\":\"$(cat "$L/gradate-ora.txt")\"}" 2>&1 | head -c 200)"
  else
    echo "! gradate: un file delle gradate Pokémon è quello di ieri, le aggiunte di oggi restano"
  fi
}

listino_notte() {
  local L="$OUT/listino" PKG="${LISTINO_PACCHETTO:-}" c regole giorno percorso nome mancanti=0 vecchi="" cod pc n=0 f prima dopo
  # Opzioni in array (con ${a[@]+"${a[@]}"}: il bash 3.2 del Mac con set -u non accetta un array vuoto).
  local opz=() piano=()
  giorno=$(date -u +%F)
  mkdir -p "$L/dati" "$L/piano"
  if [ -z "$PKG" ]; then
    for c in motore-listino listino/build/install/listino; do [ -x "$c/bin/listino" ] && { PKG=$c; break; }; done
  fi
  if [ -z "$PKG" ] || [ ! -x "$PKG/bin/listino" ]; then
    echo "! listino non calcolato: pacchetto del calcolo non trovato (motore-listino/, lo mette pubblica-sito-e-job.sh)"; return 1
  fi
  if [ -f "$PKG/SHA256SUMS" ]; then
    (cd "$PKG" && shasum -a 256 -c --status SHA256SUMS) || { echo "! listino non calcolato: pacchetto diverso da SHA256SUMS"; return 1; }
    regole=$(sed -n 's/^regole=//p' "$PKG/versione.txt" 2>/dev/null)
  fi
  [ -n "${regole:-}" ] || regole="locale-$(git rev-parse --short HEAD 2>/dev/null || echo senza-commit)"
  echo "motore: $regole ($PKG)"
  # Java 21: su GitHub quello già installato nel computer (JAVA_HOME_21_X64), sul Mac quello di ~/.collectorone.
  c="${JAVA_HOME_21_X64:-}"
  [ -n "$c" ] || c=$(ls -d "$HOME"/.collectorone/jdk21/jdk-21*/Contents/Home 2>/dev/null | tail -1)
  [ -n "$c" ] && export JAVA_HOME="$c"
  echo "Java: $("${JAVA_HOME:+$JAVA_HOME/bin/}java" -version 2>&1 | head -1)"
  # Ingredienti: l'elenco dal programma, i file da R2 (compressi in viaggio; -R = data del file pubblicato).
  if ! "$PKG/bin/listino" ingredienti > "$L/ingredienti.txt" 2> "$L/ingredienti.err"; then
    echo "! listino non calcolato: elenco degli ingredienti non letto ($(grep -v SLF4J "$L/ingredienti.err" | tail -1))"; return 1
  fi
  : > "$L/ingredienti.tsv"
  while IFS=$'\t' read -r percorso nome; do
    [ -n "$nome" ] || continue
    if curl "${CURL_LIMITI[@]}" -sS --fail --compressed -R -o "$L/dati/$nome" "$DATI_URL/$percorso"; then
      printf '%s\t%s\t%s\t%s\t%s\n' "$nome" "$percorso" "$(openssl dgst -md5 "$L/dati/$nome" | awk '{print $NF}')" \
        "$(wc -c < "$L/dati/$nome" | tr -d ' ')" "$(date -u -r "$L/dati/$nome" +%FT%TZ)" >> "$L/ingredienti.tsv"
    else
      rm -f "$L/dati/$nome"; mancanti=$((mancanti + 1))
      printf '%s\t%s\t\t0\t\n' "$nome" "$percorso" >> "$L/ingredienti.tsv"
      echo "! ingrediente non scaricato: $percorso"
    fi
  done < "$L/ingredienti.txt"
  echo "ingredienti: $(grep -c . "$L/ingredienti.txt") file, $(du -sk "$L/dati" | awk '{print $1}') KB, mancanti $mancanti"
  # Ingredienti e motore nello stato già adesso: se il calcolo poi non riesce, con gli md5 si rifà la stessa corsa sul Mac.
  python3 - "$L/ingredienti.tsv" "$PKG/versione.txt" "$giorno" "$regole" "$OUT/stato-extra.json" <<'PY' || true
import json, sys
tsv, ver, giorno, regole, out = sys.argv[1:]
ingr = []
for l in open(tsv, encoding="utf-8"):
    p = l.rstrip("\n").split("\t")
    if len(p) >= 5:
        ingr.append({"nome": p[0], "percorso": p[1], "md5": p[2] or None, "byte": int(p[3] or 0), "modificato": p[4] or None})
try:
    motore = dict(l.rstrip("\n").split("=", 1) for l in open(ver, encoding="utf-8") if "=" in l)
except OSError:
    motore = {}
json.dump({"giorno": giorno, "regole": regole, "motore": motore, "ingredienti": ingr}, open(out, "w"), ensure_ascii=False, indent=1)
PY
  if [ "$mancanti" -gt 0 ]; then
    echo "! listino non calcolato: $mancanti ingredienti non scaricati, resta quello di ieri"; return 1
  fi
  # Un file che non cambia non si ricarica (stessa data di ieri): la data non dice se è di oggi. Lo dice lo stato delle parti
  # che fanno gli ingredienti: una parte non riuscita oggi = i suoi file sono quelli pubblicati prima. Il lunedì anche
  # "immagini", che scrive asia.json (asia.js).
  local parti="prezzi yugioh cardmarket asia"
  [ "$(date -u +%u)" != 1 ] || parti="$parti immagini"
  for c in $parti; do
    curl "${CURL_LIMITI[@]}" -sS --fail -o "$L/stato-$c.json" "$DATI_URL/stato/$c.json?t=$(date +%s)" 2>/dev/null || { vecchi="$vecchi $c (stato non letto)"; continue; }
    python3 -c 'import json,sys; s=json.load(open(sys.argv[1])); sys.exit(0 if s.get("esito")=="ok" and str(s.get("fine","")).startswith(sys.argv[2]) else 1)' "$L/stato-$c.json" "$giorno" ||
      vecchi="$vecchi $c ($(python3 -c 'import json,sys; s=json.load(open(sys.argv[1])); print(s.get("esito"), s.get("fine"))' "$L/stato-$c.json" 2>/dev/null))"
  done
  [ -z "$vecchi" ] || echo "! parti non riuscite oggi, i loro ingredienti sono quelli pubblicati prima:$vecchi"
  # Chiavi delle copie salvate.
  if [ -n "${LISTINO_CHIAVI:-}" ]; then
    opz+=(--chiavi "$LISTINO_CHIAVI"); echo "chiavi delle copie dal file $(basename "$LISTINO_CHIAVI") ($(grep -vc '^#' "$LISTINO_CHIAVI") chiavi)"
  elif env -u R2_ACCESS_KEY_ID -u R2_SECRET_ACCESS_KEY -u CARDTRADER_TOKEN -u EBAY_APP_ID -u EBAY_CERT_ID \
      node prezzi/src/chiavi-copie.js "$L/chiavi.tsv" > "$L/chiavi.log" 2>&1; then
    opz+=(--chiavi "$L/chiavi.tsv"); grep -E '^(! |chiavi delle copie:)' "$L/chiavi.log" | tail -3
  else
    tail -1 "$L/chiavi.log"; echo "! listino senza le chiavi delle copie salvate: le combinazioni fuori catalogo mancano"
  fi
  # Il listino di ieri (manifesto): per il controllo dei file molto più piccoli e per il confronto.
  if curl "${CURL_LIMITI[@]}" -sS --fail -o "$L/ieri.json" "$DATI_URL/$LISTINO_CARTELLA/manifesto.json?t=$(date +%s)" 2>/dev/null; then
    # Lo stesso file al programma e al piano (riscaricarlo nel piano poteva non riuscire e lasciar caricare i file ridotti).
    opz+=(--precedente="$L/ieri.json"); piano+=(--ieri "$DATI_URL/$LISTINO_CARTELLA" --ieri-manifesto "$L/ieri.json")
  elif [ "${LISTINO_NUOVO:-}" = 1 ]; then
    echo "primo listino (LISTINO_NUOVO=1): niente confronto con ieri"
  elif [ "${SENZA_CARICARE:-}" = 1 ]; then
    echo "prova senza il listino di ieri: niente confronto (non si carica nulla)"
  else
    echo "! listino non calcolato: manifesto di ieri ($LISTINO_CARTELLA/manifesto.json) non letto (per il primo: LISTINO_NUOVO=1)"; return 1
  fi
  # Gradate: richieste a PokemonPriceTracker e fotografia dei loro dati.
  if [ -n "${LISTINO_CHIAVI:-}" ]; then c=$LISTINO_CHIAVI; else c="$L/chiavi.tsv"; fi
  gradate_notte "$L" "$giorno" "$c" || return 1
  opz+=(--gradate-ppt="$L/gradate-ppt.json")
  # Calcolo, con un tempo massimo (sul Mac 2 minuti e mezzo, 2 GB di memoria).
  c=$(date +%s)
  timeout "$(( ${LISTINO_MINUTI:-30} * 60 ))" "${SENZA_SEGRETI[@]}" "$PKG/bin/listino" listino "$L/dati" "$L/uscita" ${opz[@]+"${opz[@]}"} \
    --giorno="$giorno" --regole="$regole" > "$L/calcolo.log" 2>&1
  cod=$?
  grep -v '^SLF4J' "$L/calcolo.log" | grep -E '^(calcolo fatto|totale|! |ingredienti|autocontrollo|listino|chiamate di rete|  ridotto|  )' | cut -c1-300 | head -30
  echo "calcolo del listino: uscita $cod in $(( $(date +%s) - c )) s"
  case "$cod" in
    0|3) ;;
    124) echo "! listino non calcolato: oltre ${LISTINO_MINUTI:-30} minuti"; return 1 ;;
    *)
      # La causa (un'eccezione non gestita, memoria finita...): le ultime righe del registro del calcolo, che ha solo id di
      # prodotti e numeri. Le righe "\tat" della pila restano fuori, la riga dell'errore no.
      echo "registro del calcolo, ultime righe:"
      grep -v '^SLF4J' "$L/calcolo.log" | grep -v $'^\tat ' | tail -8 | cut -c1-300 | sed 's/^/  /'
      echo "! listino non calcolato (uscita $cod): niente caricato, resta quello di ieri"; return 1 ;;
  esac
  # Confronto con ieri e piano dei caricamenti.
  [ -z "${LISTINO_ACCETTA:-}" ] || piano+=(--accetta "$LISTINO_ACCETTA")
  "${SENZA_SEGRETI[@]}" node prezzi/src/listino-notte.js "$L/uscita" "$L/piano" ${piano[@]+"${piano[@]}"} --ingredienti "$L/ingredienti.tsv" \
    --motore "$PKG/versione.txt" > "$L/piano.log" 2>&1
  pc=$?
  head -30 "$L/piano.log"
  cp "$L/piano/dettaglio.json" "$OUT/stato-extra.json" 2>/dev/null
  if [ "$pc" != 0 ] && [ "$pc" != 3 ]; then echo "! listino non caricato (piano, uscita $pc): resta quello di ieri"; return 1; fi
  # Il programma ha trovato file più piccoli di ieri (uscita 3) e il piano non ne tiene nessuno: va bene solo se li ha
  # accettati qualcuno a mano. Altrimenti è un'incoerenza tra i due controlli: niente caricato.
  if [ "$cod" = 3 ] && [ "$pc" = 0 ] && [ -z "${LISTINO_ACCETTA:-}" ] \
     && ! grep -q '^! file più piccoli di ieri accettati perché attesi' "$L/piano.log"; then
    echo "! listino non caricato: il calcolo segna file più piccoli di ieri ma il piano non li tiene; resta quello di ieri"; return 1
  fi
  # Prima i file, per ultimo il manifesto (un lettore non vede mai un manifesto che parla di file non ancora caricati).
  prima=$(wc -l < "$NON_CARICATI")
  while read -r f; do
    [ -n "$f" ] || continue
    carica "$L/uscita/$f" "$LISTINO_CARTELLA/$f" "text/plain; charset=utf-8" | grep -q '^caricato' && n=$((n + 1))
  done < "$L/piano/carica.txt"
  dopo=$(wc -l < "$NON_CARICATI")
  if [ "$dopo" != "$prima" ]; then
    echo "! listino: $((dopo - prima)) file non caricati, manifesto non aggiornato (resta quello di ieri)"; return 1
  fi
  carica "$L/piano/manifesto.json" "$LISTINO_CARTELLA/manifesto.json" | tail -1
  echo "listino in $LISTINO_CARTELLA: $n file cambiati su $(grep -c . "$L/piano/carica.txt"), manifesto per ultimo"
  gradate_giorno "$L" "$giorno"
  [ "$pc" = 0 ] || return 3
}
if [ "$PARTE" = listino ]; then
  echo "=== listino"
  listino_notte || exit $?
fi

# Fine del giro (parte "indice", dopo tutte le altre nel workflow): indice dei file rifatto e, **una volta sola**, foto e
# loghi già su Supabase copiati su Cloudflare R2 (19 novembre 2026). Le foto nuove vanno già su R2 quando si creano
# (asia-ufficiale.py, foto-konami.js e carica-foto-ottimizzate.sh usano `carica`). La copia parte dal 26 novembre 2026:
# nel periodo di Supabase 25 ottobre-25 novembre il traffico non in cache era al 96% e 350 MB di foto lo avrebbero
# superato. Finita senza errori, su R2 resta il segno immagini/copia-da-supabase.txt e non si rifà più.
SEGNO_COPIA=immagini/copia-da-supabase.txt
if [ "$PARTE" = indice ]; then
  echo "=== indice"
  if curl -sfI "$R2_URL/$SEGNO_COPIA" > /dev/null; then
    echo "foto: già copiate su R2 ($(curl -sf "$R2_URL/$SEGNO_COPIA" | head -1))"
  elif [ "$(date -u +%Y%m%d)" -ge 20261126 ] || [ "${FORZA_COPIA_FOTO:-}" = 1 ]; then
    COPIA_PARALLELI=4 bash scripts/copia-r2.sh loghi immagini/sealed immagini/asia immagini/oggetti > "$OUT/copia-foto.log" 2>&1
    tail -2 "$OUT/copia-foto.log"
    if grep -q "non riusciti 0$" "$OUT/copia-foto.log"; then
      echo "foto e loghi copiati su R2 il $(date -u +%F): $(grep '^copiati' "$OUT/copia-foto.log")" > "$OUT/segno.txt"
      carica "$OUT/segno.txt" "$SEGNO_COPIA" "text/plain; charset=utf-8" > /dev/null && echo "foto: copia finita, non si rifà più"
    else
      echo "foto: copia non finita, si riprende la notte dopo"
    fi
  else
    echo "foto: copia su R2 dal 26 novembre 2026"
  fi
fi
echo "=== fatto $(date '+%H:%M')"
