#!/usr/bin/env python3
"""
Copertine dei prodotti Topps di calcio e Formula 1: le immagini d'esempio copiate da Collectosk (AVIF, circa 275x384) diventano
WebP. Lo chiama scripts/collectosk-notte.sh copertine; serve Pillow >= 11.3 (la prima che legge AVIF da sola).
  python3 scripts/collectosk-copertine.py <cartella delle originali> <cartella d'uscita> <elenco: un nome <id>.<ext> per riga>
Un'immagine che non si apre si salta e si conta (resta da convertire). Nel registro solo numeri.
"""
import pathlib
import re
import sys

from PIL import Image

Image.MAX_IMAGE_PIXELS = 4_000_000  # le immagini d'esempio sono piccole: una enorme non è una copertina
ALTEZZA = 400


def main():
    dentro, fuori, elenco = map(pathlib.Path, sys.argv[1:4])
    fuori.mkdir(parents=True, exist_ok=True)
    fatte = saltate = 0
    for nome in elenco.read_text().split():
        if not re.fullmatch(r"\d+\.(avif|webp|jpe?g|png)", nome):
            continue
        try:
            with Image.open(dentro / nome, formats=["AVIF", "WEBP", "JPEG", "PNG"]) as im:
                if im.width < 60 or im.height < 60:
                    raise ValueError("troppo piccola")
                im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
                im.thumbnail((ALTEZZA, ALTEZZA))
                im.save(fuori / (nome.split(".")[0] + ".webp"), "WEBP", quality=82, method=6)
            fatte += 1
        except Exception:  # un file rovinato non ferma le altre
            saltate += 1
    print(f"copertine convertite: {fatte}, non riuscite: {saltate}")


if __name__ == "__main__":
    main()
