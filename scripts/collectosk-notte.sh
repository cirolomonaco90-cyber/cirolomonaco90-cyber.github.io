#!/bin/bash
# Lettura notturna di Collectosk (Topps di calcio e Formula 1): condizioni del sito e formato dei file in testa a
# prezzi/src/collectosk-regole.js, il programma è prezzi/src/collectosk.js. Gira su GitHub Actions (workflow collectosk.yml,
# avviato dal Worker di Cloudflare alle 04:00 ora tedesca).
#
#   bash scripts/collectosk-notte.sh notte       legge il sito e pubblica quello che ha letto
#   bash scripts/collectosk-notte.sh prova       lo stesso con al massimo 5 richieste (quello che legge resta salvato)
#   bash scripts/collectosk-notte.sh rifai       rifà tutto il catalogo dalle pagine salvate, senza richieste al sito
#   bash scripts/collectosk-notte.sh copertine   converte e pubblica le copertine già copiate (serve Pillow >= 11.3)
#
# Le pagine lette, le immagini originali e lo stato stanno SOLO nello spazio privato collectorone-backup di R2 (prefisso
# collectosk/): vietato ridistribuirli. Nello spazio pubblico vanno il catalogo (topps-sport/v1/), le copertine
# (immagini/topps/sport/) e l'esito (stato/collectosk.json, solo numeri). I registri di GitHub sono pubblici: qui solo numeri.
# Chiavi (mai stampate né sulla riga di comando): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY (pubblico),
# R2_BACKUP_ACCESS_KEY_ID/R2_BACKUP_SECRET_ACCESS_KEY (privato); sul Mac dai file in ~/CollectorOne-chiave.
set -uo pipefail
cd "$(dirname "$0")/.."
source scripts/dati-supabase.sh
MODO=${1:-}
case "$MODO" in notte|prova|rifai|copertine) ;; *) echo "uso: collectosk-notte.sh notte|prova|rifai|copertine"; exit 2 ;; esac
# Senza caricare, le pagine lette andrebbero perse e la notte dopo si richiederebbero: qui le prove a vuoto non si fanno.
[ "${SENZA_CARICARE:-}" != 1 ] || { echo "SENZA_CARICARE non vale per Collectosk: usare il modo «locale» di prezzi/src/collectosk.js"; exit 2; }
PRIVATO=collectorone-backup
CHIAVI_BACKUP="$HOME/CollectorOne-chiave/backup-keys.txt"
if [ -z "${R2_BACKUP_ACCESS_KEY_ID:-}" ] && [ -f "$CHIAVI_BACKUP" ]; then
  while IFS='=' read -r k v; do
    case "$k" in R2_BACKUP_ACCESS_KEY_ID|R2_BACKUP_SECRET_ACCESS_KEY) export "$k=$(printf '%s' "$v" | tr -d '[:space:]"')" ;; esac
  done < "$CHIAVI_BACKUP"
fi
# Prima di ogni richiesta al sito: senza le chiavi non si potrebbe salvare quello che si legge.
r2_chiavi && [ -n "${R2_BACKUP_ACCESS_KEY_ID:-}" ] && [ -n "${R2_BACKUP_SECRET_ACCESS_KEY:-}" ] || { echo "mancano le chiavi di R2: niente lettura"; exit 1; }

export COLLECTOSK_DIR=${COLLECTOSK_DIR:-$HOME/.collectorone/collectosk/lavoro}
T=$(mktemp -d)
export COLLECTOSK_OUT="$T/pubblica"
mkdir -p "$COLLECTOSK_DIR/pagine" "$COLLECTOSK_DIR/copertine" "$COLLECTOSK_DIR/.caricati" "$COLLECTOSK_OUT/p"
chmod 700 "$COLLECTOSK_DIR"
[ "$MODO" = copertine ] || echo '{}' > "$COLLECTOSK_DIR/esito.json"
REGISTRO="$T/registro.txt"
exec > >(tee -a "$REGISTRO") 2>&1
export NON_CARICATI="$T/non-caricati.txt"
: > "$NON_CARICATI"
INIZIO=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
PROG=prezzi/src/collectosk.js
echo "=== $(date -u '+%Y-%m-%d %H:%M') UTC collectosk $MODO"

# --- Spazio privato ---
# Un comando di dati-supabase.sh (carica_r2, r2_curl) con le chiavi e lo spazio dei backup, solo per quel comando.
privato() { ( R2_ACCESS_KEY_ID=$R2_BACKUP_ACCESS_KEY_ID; R2_SECRET_ACCESS_KEY=$R2_BACKUP_SECRET_ACCESS_KEY; R2_BUCKET=$PRIVATO; "$@" ); }
URL_PRIVATO="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com/$PRIVATO/collectosk"

# Lo stato: 404 = primo giro di sempre. Qualunque altro errore ferma tutto: senza stato si rileggerebbe l'intero sito.
prendi_stato() {
  local codice n
  for n in 1 2 3; do
    codice=$(privato r2_curl -sS -o "$T/stato.json" -w '%{http_code}' "$URL_PRIVATO/stato.json" 2>/dev/null) || codice=000
    case "$codice" in
      200) mv "$T/stato.json" "$COLLECTOSK_DIR/stato.json"; return 0 ;;
      404) echo "nessuno stato salvato: primo giro"; return 0 ;;
    esac
    [ "$n" = 3 ] || sleep $((n * 10))
  done
  echo "stato non scaricato dallo spazio privato (HTTP $codice): niente lettura"
  return 1
}

# prendi <cartella> <suffisso>: scarica i file privati elencati (un nome per riga sullo standard input) che non ci sono già.
# I nomi vengono dal programma (lettere, cifre, trattini, punti), e si ricontrollano qui.
prendi() {
  local nome
  : > "$T/da-prendere.txt"
  while IFS= read -r nome; do
    case "$nome" in ''|*[!a-z0-9.-]*|.*) continue ;; esac
    [ -s "$COLLECTOSK_DIR/$1/$nome$2" ] || printf 'url = "%s/%s/%s%s"\noutput = "%s/%s/%s%s"\n' "$URL_PRIVATO" "$1" "$nome" "$2" "$COLLECTOSK_DIR" "$1" "$nome" "$2" >> "$T/da-prendere.txt"
  done
  [ -s "$T/da-prendere.txt" ] || return 0
  { printf 'user = "%s:%s"\n' "$R2_BACKUP_ACCESS_KEY_ID" "$R2_BACKUP_SECRET_ACCESS_KEY"; cat "$T/da-prendere.txt"; } |
    curl "${CURL_LIMITI[@]}" -K - --aws-sigv4 "aws:amz:auto:s3" -sS --fail --remove-on-error --retry 3 --parallel --parallel-max 8 > /dev/null 2>&1
  # Quelli appena scaricati sono già nello spazio privato: non si ricaricano.
  while IFS= read -r nome; do
    nome=${nome#output = \"}; nome=${nome%\"}
    [ -s "$nome" ] && touch "$COLLECTOSK_DIR/.caricati/$(basename "$nome")"
  done < <(grep '^output' "$T/da-prendere.txt")
  return 0
}

# Pagine e immagini nuove, poi lo stato com'era PRIMA di cominciare: lo stato salvato non parla mai di una pagina che non c'è.
# Se qualche file non si carica lo stato va salvato lo stesso, con quelle pagine da rileggere: richieste fatte, errore del sito e
# notti fallite non si devono perdere (un secondo giro la stessa notte ripartirebbe da zero).
salva_privato() {
  local f nome errori=0
  [ -f "$COLLECTOSK_DIR/stato.json" ] || return 0
  cp "$COLLECTOSK_DIR/stato.json" "$T/stato-$1.json" || return 1
  : > "$T/persi-$1.txt"
  for f in "$COLLECTOSK_DIR"/pagine/*.html.gz "$COLLECTOSK_DIR"/copertine/*; do
    [ -f "$f" ] || continue
    nome=$(basename "$f")
    case "$nome" in *.tmp) continue ;; esac
    if [ -e "$COLLECTOSK_DIR/.caricati/$nome" ] && [ ! "$f" -nt "$COLLECTOSK_DIR/.caricati/$nome" ]; then continue; fi
    touch "$T/ora-$1"
    if privato carica_r2 "$f" "collectosk/$(basename "$(dirname "$f")")/$nome" application/octet-stream > /dev/null 2>&1; then
      touch -r "$T/ora-$1" "$COLLECTOSK_DIR/.caricati/$nome"
    else errori=$((errori + 1)); echo "$nome" >> "$T/persi-$1.txt"; fi
  done
  if [ "$errori" != 0 ]; then
    echo "spazio privato: $errori file non salvati"
    node "$PROG" senza "$T/stato-$1.json" "$T/persi-$1.txt" "$T/stato-$1.json" || return 1
  fi
  privato carica_r2 "$T/stato-$1.json" collectosk/stato.json > /dev/null 2>&1 || { echo "spazio privato: stato non salvato"; return 1; }
  [ "$errori" = 0 ]
}

# --- Fine: esito pubblico, comunque vada ---
fine() {
  local codice=$1 nc
  nc=$(wc -l < "$NON_CARICATI" | tr -d ' ')
  if [ "$nc" -gt 0 ]; then echo "file pubblici non caricati: $nc"; [ "$codice" != 0 ] || codice=1; fi
  python3 - "$MODO" "$INIZIO" "$codice" "$REGISTRO" "$COLLECTOSK_DIR/esito.json" "$T/stato-pubblico.json" <<'PY'
import datetime, json, os, sys
modo, inizio, codice, registro, esito, out = sys.argv[1:]
try:
    n = json.load(open(esito, encoding="utf-8"))
except (OSError, ValueError):
    n = {}
righe = [r.rstrip("\n") for r in open(registro, encoding="utf-8", errors="replace") if r.strip()]
testo = "ok" if codice == "0" else "errore " + codice
if n.get("esito") == "niente letto" and codice == "0":
    testo = "niente letto: " + str(n.get("motivo", ""))
if n.get("esito") == "fermato":
    testo = ("errore: " if codice != "0" else "") + "fermato: " + str(n.get("motivo", ""))
json.dump({"parte": "collectosk", "esito": testo, "modo": modo, "inizio": inizio,
           "fine": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "dove": "github" if os.environ.get("GITHUB_ACTIONS") else "mac", "numeri": n, "righe": righe[-30:]},
          open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
PY
  NON_CARICATI=/dev/null carica "$T/stato-pubblico.json" stato/collectosk.json > /dev/null 2>&1 || echo "esito pubblico non caricato"
  rm -rf "${T:?}"
  exit "$codice"
}
trap 'fine $?' EXIT

# Carica i file pubblici dei prodotti e scrive in <elenco> gli id arrivati davvero; poi indice e nomi, che parlano solo di quelli.
pubblica_prodotti() {
  local f id n=0
  : > "$T/pubblicati.txt"
  for f in "$COLLECTOSK_OUT"/p/*.json; do
    [ -f "$f" ] || continue
    id=$(basename "$f" .json)
    if carica "$f" "topps-sport/v1/p/$id.json" > /dev/null 2>&1; then echo "$id" >> "$T/pubblicati.txt"; n=$((n + 1)); fi
  done
  echo "prodotti caricati o già uguali: $n"
}
pubblica_indici() {
  local f
  for f in nomi-calcio nomi-f1 indice; do
    [ ! -f "$COLLECTOSK_OUT/$f.json" ] || carica "$COLLECTOSK_OUT/$f.json" "topps-sport/v1/$f.json" > /dev/null 2>&1
  done
}

prendi_stato || exit 1

if [ "$MODO" = copertine ]; then
  node "$PROG" elenco copertine > "$T/grezze.txt" || exit 1
  prendi copertine "" < "$T/grezze.txt"
  mkdir -p "$T/webp"
  "${COLLECTOSK_PYTHON:-python3}" scripts/collectosk-copertine.py "$COLLECTOSK_DIR/copertine" "$T/webp" "$T/grezze.txt" || exit 1
  : > "$T/copertine.txt"
  for f in "$T"/webp/*.webp; do
    [ -f "$f" ] || continue
    id=$(basename "$f" .webp)
    carica "$f" "immagini/topps/sport/$id.webp" image/webp > /dev/null 2>&1 && echo "$id" >> "$T/copertine.txt"
  done
  # Un'originale che c'è ma non si converte non si riprova ogni notte (una che non si è scaricata sì).
  : > "$T/rotte.txt"
  while IFS= read -r f; do
    [ ! -s "$COLLECTOSK_DIR/copertine/$f" ] || [ -s "$T/webp/${f%.*}.webp" ] || echo "${f%.*}" >> "$T/rotte.txt"
  done < "$T/grezze.txt"
  node "$PROG" chiudi --copertine="$T/copertine.txt" --rotte="$T/rotte.txt" || exit 1
  pubblica_indici
  salva_privato fine || exit 1
  exit 0
fi

if [ "$MODO" = rifai ]; then
  node "$PROG" elenco pagine > "$T/pagine.txt" || exit 1
  prendi pagine .html.gz < "$T/pagine.txt"
  node "$PROG" rifai || exit 1
  CODICE=0
else
  # I prodotti letti le notti prima e mai arrivati nello spazio pubblico si rifanno dalla pagina salvata.
  node "$PROG" elenco arretrati > "$T/arretrati.txt" || exit 1
  prendi pagine .html.gz < "$T/arretrati.txt"
  # Mentre si legge, ogni 5 minuti si mette al sicuro quello che c'è: se il computer sparisce non si richiede due volte.
  ( while :; do
      for _ in $(seq 60); do sleep 5; [ ! -e "$T/basta" ] || exit 0; done
      salva_privato durante
    done ) &
  SALVA=$!
  node "$PROG" notte --avvio="$MODO"
  CODICE=$?
  touch "$T/basta"
  wait "$SALVA"
fi
salva_privato dopo || CODICE=1
pubblica_prodotti
node "$PROG" chiudi --pubblicati="$T/pubblicati.txt" || exit 1
pubblica_indici
salva_privato fine || CODICE=1
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "copertine=$(node "$PROG" elenco copertine | grep -c . || true)" >> "$GITHUB_OUTPUT"
fi
exit "$CODICE"
