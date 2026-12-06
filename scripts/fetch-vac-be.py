#!/usr/bin/env python3
# Cartes VAC de l'AIP belge (skeyes) → data/vac-be/<ICAO>.pdf + data/vac-be/index.json, une fois par cycle AIRAC.
# Source : le paquet eAIP posé à la main dans « telechargement AIRAC/eAIP_Package/eAIP_Package_MM-AAAA/ »
# (skeyes refuse les téléchargements automatiques). Seul le cycle en vigueur (eAIP_Main) est lu.
# Les cartes d'un terrain (VAC01, VAC02…) sont réunies dans l'ordre en un seul PDF, comme les VAC du SIA.
# Seuls les aérodromes (section AD 2) sont pris : les hélistations (AD 3) et les cartes d'un autre pays sont écartées.
import datetime
import json
import os
import re
import sys

import pymupdf

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DEST = os.path.join(ROOT, 'data', 'vac-be')
PAGE_LOURDE = 2_000_000
DPI_RASTER = 200
MOIS = {m: i + 1 for i, m in enumerate(['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'])}


def paquet():
    for a in sys.argv[1:]:
        if a.startswith('--paquet='):
            return os.path.abspath(a.split('=', 1)[1])
    base = os.path.join(ROOT, 'telechargement AIRAC', 'eAIP_Package')
    cands = sorted(
        (d for d in os.listdir(base) if re.match(r'^eAIP_Package_\d{2}-\d{4}$', d)) if os.path.isdir(base) else [],
        key=lambda d: (d[-4:], d[-7:-5]))
    if not cands:
        sys.exit('Aucun paquet eAIP_Package_MM-AAAA dans « telechargement AIRAC/eAIP_Package/ » (ou --paquet=)')
    return os.path.join(base, cands[-1])


def cycle_airac(main):
    html = os.path.join(main, 'html', 'eAIP')
    for f in sorted(os.listdir(html)):
        if f.startswith('EB-AD-2.') and f.endswith('.html'):
            with open(os.path.join(html, f), encoding='utf-8', errors='replace') as fh:
                m = re.search(r'valid from (\d{2}) ([A-Z]{3}) (\d{4})', fh.read())
            if m:
                return datetime.date(int(m.group(3)), MOIS[m.group(2)], int(m.group(1))).isoformat()
    sys.exit('Cycle AIRAC introuvable dans les fiches AD 2 du paquet')


# « EBCI_VAC01_v28.pdf », « ELLX_VAC01_v36.pdf » (Luxembourg, même AIP) ou « EB_AD_2_EBBE_VAC_01_en_v13.pdf » → (EBCI, 1)
MOTIFS = [re.compile(r'^(E[BL][A-Z]{2})_VAC(\d+)_v\d+\.pdf$', re.I), re.compile(r'^EB_AD_2_(EB[A-Z]{2})_VAC_(\d+)_en_v\d+\.pdf$', re.I)]


def main():
    racine = paquet()
    main_dir = os.path.join(racine, 'eAIP_Main')
    airac = cycle_airac(main_dir)
    graphics = os.path.join(main_dir, 'graphics', 'eAIP')
    cartes = {}
    for f in os.listdir(graphics):
        for mo in MOTIFS:
            m = mo.match(f)
            if m:
                cartes.setdefault(m.group(1).upper(), []).append((int(m.group(2)), f))
                break
    if not cartes:
        sys.exit('Aucune carte VAC belge trouvée dans ' + graphics)
    os.makedirs(DEST, exist_ok=True)
    icacos = sorted(cartes)
    for code in icacos:
        doc = pymupdf.open()
        for _, f in sorted(cartes[code]):
            chemin = os.path.join(graphics, f)
            with pymupdf.open(chemin) as src:
                if os.path.getsize(chemin) / max(1, len(src)) <= PAGE_LOURDE:
                    doc.insert_pdf(src)
                    continue
                # Page vectorielle de plusieurs Mo (cartes des bases militaires) : lente à dessiner sur
                # téléphone et lourde à télécharger. Elle est remise en image, à la résolution où l'appli
                # dessine les VAC.
                for page in src:
                    image = page.get_pixmap(dpi=DPI_RASTER).tobytes('jpeg', jpg_quality=82)
                    neuve = doc.new_page(width=page.rect.width, height=page.rect.height)
                    neuve.insert_image(neuve.rect, stream=image)
        # Sans identifiant aléatoire : deux passes sur le même paquet donnent le même fichier, donc la même
        # empreinte. Sinon le calage (vacHash) ne correspond plus au PDF déjà gardé par les appareils.
        doc.save(os.path.join(DEST, code + '.pdf'), garbage=4, deflate=True, no_new_id=True)
        doc.close()
    for f in os.listdir(DEST):
        if f.endswith('.pdf') and f[:-4] not in icacos:
            os.remove(os.path.join(DEST, f))
    index = {
        'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z'),
        'airac': airac,
        'source': 'AIP Belgique (skeyes) AD 2, ' + os.path.basename(racine),
        'count': len(icacos),
        'icacos': icacos,
    }
    with open(os.path.join(DEST, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)
        fh.write('\n')
    taille = sum(os.path.getsize(os.path.join(DEST, c + '.pdf')) for c in icacos)
    print(f'{len(icacos)} terrains belges · AIRAC {airac} · {taille / 1e6:.1f} Mo → data/vac-be/')
    print(', '.join(f'{c} ({len(cartes[c])})' for c in icacos))


main()
