#!/usr/bin/env python3
# Calage des cartes VAC belges (data/vac-be) sur la carte régionale, une fois par cycle AIRAC, après npm run vac-be.
# Les cartes de skeyes n'ont aucun texte (inscriptions dessinées en tracés) : le calage automatique de
# js/vac-georef.js, qui lit les graduations dans le texte, ne peut pas les lire. Les valeurs de deux graduations
# par axe sont donc relevées à l'œil (REPERES) ; le script les accroche aux traits de graduation du cadre, lus
# dans le PDF d'origine du paquet eAIP (les pages lourdes de data/vac-be sont des images), puis ajuste la page
# sur toutes les graduations de ces bords. Résultat : data/vac-circuits.json, items.<OACI>.calage, lu par
# js/vac-circuits.js comme les calages du SIA.
# Cartes militaires sans graduations : points d'appui (APPUIS), voir plus bas.
# Une carte modifiée par skeyes doit être revérifiée : le script refuse un repère qui ne tombe plus sur un trait.
import datetime
import hashlib
import json
import math
import os
import re
import subprocess
import sys
from collections import defaultdict

import pymupdf

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
M_PAR_DEG = 111320
MOTIFS = [re.compile(r'^(E[BL][A-Z]{2})_VAC(\d+)_v\d+\.pdf$', re.I), re.compile(r'^EB_AD_2_(EB[A-Z]{2})_VAC_(\d+)_en_v\d+\.pdf$', re.I)]

# Terrain : page calée de data/vac-be/<OACI>.pdf et repères (sens du bord 'H' ou 'V', position du bord en pt,
# position approchée de la graduation le long du bord en pt, axe, degrés, minutes), dans le repère de la page
# affichée (rotation du PDF appliquée, origine en haut à gauche). Deux repères sur chacun des deux bords
# opposés d'un axe : sur un seul bord, les points sont alignés et la rotation de la carte reste indéterminée ;
# les valeurs ne se recopient pas d'un bord à l'autre (méridiens convergents des cartes coniques).
REPERES = {
    'EBST': (1, [('H', 59.7, 183.4, 'lat', 50, 50), ('H', 59.7, 446.1, 'lat', 50, 45),
                 ('H', 810.7, 183.4, 'lat', 50, 50), ('H', 810.7, 446.1, 'lat', 50, 45),
                 ('V', 73.4, 172.5, 'lon', 5, 20), ('V', 73.4, 338.7, 'lon', 5, 15),
                 ('V', 555.2, 171.6, 'lon', 5, 20), ('V', 555.2, 338.4, 'lon', 5, 15)]),
    'EBAW': (1, [('H', 59.7, 86.5, 'lat', 51, 20), ('H', 59.7, 217.9, 'lat', 51, 15),
                 ('H', 810.7, 86.5, 'lat', 51, 20), ('H', 810.7, 217.9, 'lat', 51, 15),
                 ('V', 73.4, 66.9, 'lon', 4, 50), ('V', 73.4, 396.05, 'lon', 4, 30),
                 ('V', 555.2, 64.5, 'lon', 4, 50), ('V', 555.2, 395.8, 'lon', 4, 30)]),
    'EBBR': (1, [('H', 58.7, 90.0, 'lon', 4, 10), ('H', 58.7, 486.4, 'lon', 4, 40),
                 ('H', 809.7, 87.1, 'lon', 4, 10), ('H', 809.7, 488.6, 'lon', 4, 40),
                 ('V', 73.7, 65.9, 'lat', 51, 10), ('V', 73.7, 801.6, 'lat', 50, 35),
                 ('V', 555.5, 65.9, 'lat', 51, 10), ('V', 555.5, 801.6, 'lat', 50, 35)]),
    'EBGB': (1, [('H', 58.7, 182.25, 'lon', 4, 20), ('H', 58.7, 402.89, 'lon', 4, 25),
                 ('H', 809.7, 181.74, 'lon', 4, 20), ('H', 809.7, 403.22, 'lon', 4, 25),
                 ('V', 73.7, 75.02, 'lat', 51, 5), ('V', 73.7, 425.33, 'lat', 51, 0),
                 ('V', 555.5, 75.02, 'lat', 51, 5), ('V', 555.5, 425.33, 'lat', 51, 0)]),
    'EBCI': (1, [('H', 58.7, 126.46, 'lat', 50, 35), ('H', 58.7, 231.54, 'lat', 50, 30),
                 ('H', 809.7, 126.46, 'lat', 50, 35), ('H', 809.7, 231.54, 'lat', 50, 30),
                 ('V', 73.8, 122.35, 'lon', 4, 50), ('V', 73.8, 389.73, 'lon', 4, 30),
                 ('V', 555.6, 119.83, 'lon', 4, 50), ('V', 555.6, 389.37, 'lon', 4, 30)]),
    'EBKH': (1, [('H', 111.8, 95.87, 'lat', 51, 15), ('H', 111.8, 358.62, 'lat', 51, 10),
                 ('H', 810.7, 95.75, 'lat', 51, 15), ('H', 810.7, 358.5, 'lat', 51, 10),
                 ('V', 73.4, 212.58, 'lon', 5, 20), ('V', 73.4, 707.2, 'lon', 5, 5),
                 ('V', 555.2, 211.84, 'lon', 5, 20), ('V', 555.2, 708.1, 'lon', 5, 5)]),
    'EBKT': (1, [('H', 58.7, 112.56, 'lat', 50, 55), ('H', 58.7, 462.85, 'lat', 50, 45),
                 ('H', 809.7, 112.56, 'lat', 50, 55), ('H', 809.7, 462.85, 'lat', 50, 45),
                 ('V', 73.8, 85.55, 'lon', 3, 30), ('V', 73.8, 749.61, 'lon', 3, 0),
                 ('V', 555.6, 83.85, 'lon', 3, 30), ('V', 555.6, 751.15, 'lon', 3, 0)]),
    'EBLG': (1, [('H', 58.7, 102.12, 'lon', 5, 10), ('H', 58.7, 500.59, 'lon', 5, 40),
                 ('H', 809.7, 99.41, 'lon', 5, 10), ('H', 809.7, 502.95, 'lon', 5, 40),
                 ('V', 73.7, 181.54, 'lat', 50, 50), ('V', 73.7, 601.88, 'lat', 50, 30),
                 ('V', 555.5, 181.54, 'lat', 50, 50), ('V', 555.5, 601.88, 'lat', 50, 30)]),
    'EBMO': (1, [('H', 110.8, 112.89, 'lat', 50, 55), ('H', 110.8, 375.62, 'lat', 50, 50),
                 ('H', 809.7, 112.77, 'lat', 50, 55), ('H', 809.7, 375.5, 'lat', 50, 50),
                 ('V', 73.8, 229.58, 'lon', 3, 15), ('V', 73.8, 727.71, 'lon', 3, 0),
                 ('V', 555.6, 228.91, 'lon', 3, 15), ('V', 555.6, 728.68, 'lon', 3, 0)]),
    'EBOS': (1, [('H', 58.7, 181.4, 'lat', 51, 20), ('H', 58.7, 444.15, 'lat', 51, 0),
                 ('H', 750.8, 181.95, 'lat', 51, 20), ('H', 750.8, 444.7, 'lat', 51, 0),
                 ('V', 73.8, 126.48, 'lon', 3, 30), ('V', 73.8, 372.64, 'lon', 3, 0),
                 ('V', 555.6, 122.42, 'lon', 3, 30), ('V', 555.6, 371.83, 'lon', 3, 0)]),
    'EBSP': (1, [('H', 58.7, 113.87, 'lon', 5, 50), ('H', 58.7, 336.94, 'lon', 5, 55),
                 ('H', 809.7, 113.11, 'lon', 5, 50), ('H', 809.7, 337.02, 'lon', 5, 55),
                 ('V', 73.7, 364.04, 'lat', 50, 30), ('V', 73.7, 714.31, 'lat', 50, 25),
                 ('V', 555.5, 364.04, 'lat', 50, 30), ('V', 555.5, 714.31, 'lat', 50, 25)]),
    'ELLX': (1, [('H', 61.6, 138.61, 'lon', 5, 55), ('H', 61.6, 477.04, 'lon', 6, 20),
                 ('H', 812.1, 136.42, 'lon', 5, 55), ('H', 812.1, 410.53, 'lon', 6, 15),
                 ('V', 73.9, 163.34, 'lat', 49, 55), ('V', 73.9, 793.36, 'lat', 49, 25),
                 ('V', 555.3, 163.34, 'lat', 49, 55), ('V', 555.3, 688.36, 'lat', 49, 30)]),
}

# Cartes militaires (EBBE, EBBL, EBFN, EBFS) : pas de graduations ni de quadrillage. Elles sont calées sur des
# points d'appui dessinés : triangle noir d'un point de report (coordonnées imprimées sous la carte, recopiées
# ici), milieu d'une piste (bande blanche ; coordonnées des extrémités lues dans l'AD 2.12 du paquet) ou cercle
# d'un aérodrome voisin (position de data/airports.json). Chaque point : (nature, x, y approchés en pt dans la page
# du PDF d'origine, puis selon la nature : lat, lon et nom du point de report ; OACI et pistes ; OACI).
# Le script accroche chaque point au symbole le plus proche (moins de 3 pt) et ajuste une similitude (échelle,
# rotation, translation) : ces cartes à petite échelle n'ont pas de convergence des méridiens sensible.
def _dm(d, m):
    return d + m / 60


APPUIS = {
    'EBFN': (1, [('triangle', 508.4, 503.8, _dm(51, 0.58), _dm(3, 10.23), 'ALPHA'),
                 ('triangle', 380.6, 459.9, _dm(51, 3.30), _dm(2, 57.80), 'KERKE'),
                 ('triangle', 319.5, 483.8, _dm(51, 1.83), _dm(2, 51.84), 'DIXMU'),
                 ('piste', 189.5, 425.3, 'EBFN', '11/29'),
                 ('piste', 325.7, 318.4, 'EBOS', '08/26')]),
    'EBBE': (1, [('triangle', 359.1, 202.8, _dm(50, 56.45), _dm(4, 54.28), 'NORTH'),
                 ('triangle', 481.0, 256.2, _dm(50, 52.63), _dm(5, 7.99), 'EAST'),
                 ('triangle', 248.6, 511.2, _dm(50, 34.35), _dm(4, 41.80), 'SOUTH'),
                 ('triangle', 147.4, 432.5, _dm(50, 39.97), _dm(4, 30.38), 'WEST'),
                 ('triangle', 497.7, 202.3, _dm(50, 56.45), _dm(5, 9.99), 'HERK'),
                 ('triangle', 94.2, 423.9, _dm(50, 40.57), _dm(4, 24.37), 'WATERLOO'),
                 ('piste', 286.2, 356.2, 'EBBE', '04L/22R'),
                 ('piste', 288.0, 358.3, 'EBBE', '04R/22L')]),
    'EBFS': (1, [('triangle', 345.1, 259.8, _dm(50, 22.17), _dm(4, 41.12), 'ENTRY NORTH'),
                 ('triangle', 379.5, 306.1, _dm(50, 19.34), _dm(4, 44.42), 'A'),
                 ('triangle', 161.8, 409.7, _dm(50, 12.95), _dm(4, 23.57), 'ENTRY WEST'),
                 ('triangle', 99.7, 347.3, _dm(50, 16.77), _dm(4, 17.60), 'B'),
                 ('triangle', 144.3, 502.0, _dm(50, 7.28), _dm(4, 21.93), 'C'),
                 ('triangle', 485.7, 458.2, _dm(50, 9.97), _dm(4, 54.55), 'D'),
                 ('triangle', 484.0, 357.9, _dm(50, 16.13), _dm(4, 54.42), 'ENTRY EAST'),
                 ('piste', 322.3, 382.8, 'EBFS', '08L/26R'),
                 ('piste', 321.4, 388.3, 'EBFS', '08R/26L')]),
    # Ni point de report ni piste voisine : aérodromes voisins (Zwartberg écarté, position de la base décalée
    # d'environ 200 m par rapport à son symbole).
    'EBBL': (1, [('piste', 339.0, 334.6, 'EBBL', '05L/23R'),
                 ('cercle', 288.9, 500.8, 'EBZH'), ('cercle', 402.9, 519.6, 'EBSL'),
                 ('cercle', 253.2, 375.2, 'EBLE'), ('cercle', 207.8, 324.1, 'EBKH'),
                 ('cercle', 407.7, 262.5, 'EHBD')]),
}



def paquet():
    for a in sys.argv[1:]:
        if a.startswith('--paquet='):
            return os.path.abspath(a.split('=', 1)[1])
    base = os.path.join(ROOT, 'telechargement AIRAC', 'eAIP_Package')
    cands = sorted((d for d in os.listdir(base) if re.match(r'^eAIP_Package_\d{2}-\d{4}$', d)), key=lambda d: (d[-4:], d[-7:-5]))
    if not cands:
        sys.exit('Aucun paquet eAIP_Package_MM-AAAA dans « telechargement AIRAC/eAIP_Package/ » (ou --paquet=)')
    return os.path.join(base, cands[-1])


def page_source(graphics, code, no):
    """Page n° no de data/vac-be/<code>.pdf → page du PDF d'origine (même ordre que scripts/fetch-vac-be.py)."""
    fichiers = []
    for f in os.listdir(graphics):
        for mo in MOTIFS:
            m = mo.match(f)
            if m and m.group(1).upper() == code:
                fichiers.append((int(m.group(2)), f))
                break
    k = 0
    for _, f in sorted(fichiers):
        doc = pymupdf.open(os.path.join(graphics, f))
        for i in range(len(doc)):
            k += 1
            if k == no:
                return doc[i]
    return None


def segments(p):
    m = p.rotation_matrix
    out = []
    for dr in p.get_drawings():
        for it in dr['items']:
            if it[0] == 'l':
                a, b = it[1] * m, it[2] * m
                out.append((a.x, a.y, b.x, b.y))
            elif it[0] == 're':
                r = it[1]
                for a, b in [((r.x0, r.y0), (r.x1, r.y0)), ((r.x1, r.y0), (r.x1, r.y1)), ((r.x0, r.y1), (r.x1, r.y1)), ((r.x0, r.y0), (r.x0, r.y1))]:
                    A, B = pymupdf.Point(*a) * m, pymupdf.Point(*b) * m
                    out.append((A.x, A.y, B.x, B.y))
    return out


def graduations(segs, sens, pos):
    """Petits traits perpendiculaires au bord (sens 'H' : bord horizontal y = pos), positions le long du bord."""
    out = set()
    for x0, y0, x1, y1 in segs:
        if not (1.5 < abs(x1 - x0) + abs(y1 - y0) < 25):
            continue
        if sens == 'H' and abs(x0 - x1) < 0.3 and min(abs(y0 - pos), abs(y1 - pos)) < 0.8:
            out.add(round(x0, 2))
        if sens == 'V' and abs(y0 - y1) < 0.3 and min(abs(x0 - pos), abs(x1 - pos)) < 0.8:
            out.add(round(y0, 2))
    return sorted(out)


def points_bord(grads, r1, r2):
    """Deux repères (position, valeur en minutes) sur un bord → toutes les graduations régulières du bord
    entre ses extrémités, avec leur valeur (une graduation par minute, ou par fraction régulière)."""
    (a, va), (b, vb) = r1, r2
    pas_val = None
    # Pas : plus petit écart régulier entre graduations voisines autour des repères.
    ecarts = sorted(round(grads[i + 1] - grads[i], 1) for i in range(len(grads) - 1) if grads[i + 1] - grads[i] > 3)
    pas = max(set(ecarts), key=ecarts.count)
    n = round((b - a) / pas)
    if n == 0:
        raise ValueError('repères sur la même graduation')
    # Pas exact entre les deux repères (l'écart le plus fréquent est arrondi au dixième de point).
    pas = (b - a) / n
    pas_val = (vb - va) / n
    pts = []
    for g in grads:
        k = (g - a) / pas
        if abs(k - round(k)) < 0.08:
            pts.append((g, va + round(k) * pas_val))
    return pts


def ajuster(contraintes, lat0, lon0):
    """Moindres carrés : E = p x + q y + c, N = q x - p y + e (convention de js/vac-georef.js)."""
    cs = math.cos(math.radians(lat0))
    lignes, cibles = [], []
    for x, y, axe, val in contraintes:
        if axe == 'lat':
            lignes.append([-y, x, 0, 1]); cibles.append((val - lat0) * M_PAR_DEG)
        else:
            lignes.append([x, y, 1, 0]); cibles.append((val - lon0) * cs * M_PAR_DEG)
    # Équations normales 4×4
    A = [[sum(l[i] * l[j] for l in lignes) for j in range(4)] for i in range(4)]
    B = [sum(l[i] * t for l, t in zip(lignes, cibles)) for i in range(4)]
    for i in range(4):
        piv = max(range(i, 4), key=lambda r: abs(A[r][i]))
        A[i], A[piv] = A[piv], A[i]; B[i], B[piv] = B[piv], B[i]
        for r in range(4):
            if r != i:
                f = A[r][i] / A[i][i]
                A[r] = [A[r][k] - f * A[i][k] for k in range(4)]
                B[r] -= f * B[i]
    p, q, c, e = (B[i] / A[i][i] for i in range(4))
    res = [sum(l[k] * s for k, s in enumerate((p, q, c, e))) - t for l, t in zip(lignes, cibles)]
    rms = math.sqrt(sum(r * r for r in res) / len(res))
    vers = lambda x, y: (lat0 + (q * x - p * y + e) / M_PAR_DEG, lon0 + (p * x + q * y + c) / (cs * M_PAR_DEG))
    return p, q, rms, vers


def caler(code, no, reperes, graphics, arp):
    src = page_source(graphics, code, no)
    if src is None:
        raise ValueError(f'page {no} introuvable dans le paquet')
    W, H = src.rect.width, src.rect.height
    segs = segments(src)
    par_bord = defaultdict(list)
    for sens, pos, le_long, axe, deg, mn in reperes:
        grads = graduations(segs, sens, pos)
        proche = min(grads, key=lambda g: abs(g - le_long)) if grads else None
        if proche is None or abs(proche - le_long) > 3:
            raise ValueError(f'repère {axe} {deg}°{mn:02d} : aucune graduation près de {le_long} pt sur le bord {sens} {pos}')
        par_bord[(sens, pos, axe)].append((proche, deg * 60 + mn))
    contraintes = []
    for (sens, pos, axe), reps in par_bord.items():
        if len(reps) != 2:
            raise ValueError(f'bord {sens} {pos} : deux repères attendus')
        for g, v in points_bord(graduations(segs, sens, pos), *reps):
            x, y = (g, pos) if sens == 'H' else (pos, g)
            contraintes.append((x, y, axe, v / 60))
    for axe in ('lat', 'lon'):
        if len({(x, y)[0 if axe == 'lon' else 1] for x, y, a, _ in contraintes if a == axe}) < 2:
            raise ValueError(f'{axe} : repères sur deux bords opposés attendus')
    p, q, rms, vers = ajuster(contraintes, arp['lat'], arp['lon'])
    return _resultat(no, W, H, p, q, rms, vers, 'graduations-releves'), rms, len(contraintes)


def _resultat(no, W, H, p, q, rms, vers, methode):
    mpp = math.hypot(p, q)
    centre = vers(W / 2, H / 2)
    demi_lat = H / 2 * mpp / M_PAR_DEG
    demi_lon = W / 2 * mpp / (M_PAR_DEG * math.cos(math.radians(centre[0])))
    r6 = lambda v: round(v, 6)
    return {
        'page': no,
        'bounds': [[r6(centre[0] - demi_lat), r6(centre[1] - demi_lon)], [r6(centre[0] + demi_lat), r6(centre[1] + demi_lon)]],
        'rotDeg': round(math.degrees(math.atan2(q, p)), 3),
        'mParPt': round(mpp, 2),
        'methode': methode,
        # Écart rapporté à l'échelle : 1,5 point de dessin, la précision du tracé (158 m sur la carte d'EBOS,
        # 141 m par point) ; jamais au-delà de 250 m, quelle que soit l'échelle.
        'confirme': rms < min(250, max(30, 1.5 * mpp)),
    }


def _symboles(page):
    """Triangles noirs (centroïde), bandes blanches de piste (milieu) et cercles noirs (centre) de la page."""
    m = page.rotation_matrix
    tri, pistes, cercles = [], [], []
    for d in page.get_drawings():
        it, r = d['items'], d['rect'] * m
        if d.get('fill') == (0.0, 0.0, 0.0) and 1 <= len(it) <= 3 and all(i[0] == 'l' for i in it) \
                and 5 < r.width < 16 and 5 < r.height < 16:
            pts = {(round((i[k] * m).x, 3), round((i[k] * m).y, 3)) for i in it for k in (1, 2)}
            if len(pts) == 3:
                tri.append((sum(x for x, _ in pts) / 3, sum(y for _, y in pts) / 3))
        elif d.get('fill') == (1.0, 1.0, 1.0) and 2 <= len(it) <= 4 and all(i[0] == 'l' for i in it):
            pts = list({(round((i[k] * m).x, 3), round((i[k] * m).y, 3)) for i in it for k in (1, 2)})
            if len(pts) == 4:
                cotes = sorted(math.dist(a, b) for j, a in enumerate(pts) for b in pts[j + 1:])
                if 6 < cotes[-1] < 70 and cotes[0] > 0 and cotes[-1] / cotes[0] > 5:
                    pistes.append((sum(x for x, _ in pts) / 4, sum(y for _, y in pts) / 4))
        elif d['type'] in ('s', 'fs') and d.get('color') == (0.0, 0.0, 0.0) and sum(i[0] == 'c' for i in it) >= 4 \
                and 4 < r.width < 10 and abs(r.width - r.height) < 0.5:
            cercles.append(((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2))
    return {'triangle': tri, 'piste': pistes, 'cercle': cercles}


def _dms(s):
    h, s = s[-1], s[:-1]
    n = 3 if h in 'EW' else 2
    v = int(s[:n]) + int(s[n:n + 2]) / 60 + float(s[n + 2:]) / 3600
    return -v if h in 'SW' else v


def milieu_piste(racine, code, pistes):
    """Milieu d'une piste (« 08/26 ») : moyenne des coordonnées « RWY end » des deux QFU, AD 2.12 du paquet."""
    with open(os.path.join(racine, 'eAIP_Main', 'html', 'eAIP', f'EB-AD-2.{code}-en-GB.html'), encoding='utf-8') as fh:
        t = re.sub(r'\s+', ' ', re.sub(r'&nbsp;|&#160;', ' ', re.sub(r'<[^>]+>', ' ', fh.read())))
    i, j = t.find(f'{code} AD 2.12'), t.find(f'{code} AD 2.13')
    if i < 0 or j < i:
        raise ValueError(f'{code} : AD 2.12 introuvable')
    coord = r'(\d{6}(?:\.\d+)?[NS]) (\d{7}(?:\.\d+)?[EW])'
    fins = {m.group(1): (_dms(m.group(4)), _dms(m.group(5)))
            for m in re.finditer(r'\b(\d{2}[LRC]?) \d{3}(?:\.\d+)?°.*?' + coord + '.*?' + coord, t[i:j])}
    a, b = pistes.split('/')
    if a not in fins or b not in fins:
        raise ValueError(f'{code} : piste {pistes} absente de l\'AD 2.12')
    return (fins[a][0] + fins[b][0]) / 2, (fins[a][1] + fins[b][1]) / 2


def caler_appuis(code, no, appuis, graphics, racine, terrains):
    src = page_source(graphics, code, no)
    if src is None:
        raise ValueError(f'page {no} introuvable dans le paquet')
    W, H = src.rect.width, src.rect.height
    symboles = _symboles(src)
    points = []
    for nature, x, y, *val in appuis:
        proche = min(symboles[nature], key=lambda s: math.hypot(s[0] - x, s[1] - y), default=None)
        if proche is None or math.hypot(proche[0] - x, proche[1] - y) > 3:
            raise ValueError(f'{nature} {val[-1]} : aucun symbole près de ({x}, {y})')
        if nature == 'triangle':
            lat, lon = val[0], val[1]
        elif nature == 'piste':
            lat, lon = milieu_piste(racine, val[0], val[1])
        else:
            lat, lon = terrains[val[0]]['lat'], terrains[val[0]]['lon']
        points.append((proche[0], proche[1], lat, lon))
    if len(points) < 3:
        raise ValueError('trois points d\'appui au moins')
    lat0 = sum(p[2] for p in points) / len(points)
    lon0 = sum(p[3] for p in points) / len(points)
    contraintes = [(x, y, 'lat', la) for x, y, la, _ in points] + [(x, y, 'lon', lo) for x, y, _, lo in points]
    p, q, rms, vers = ajuster(contraintes, lat0, lon0)
    return _resultat(no, W, H, p, q, rms, vers, 'points-appui'), rms, len(points)


def main():
    racine = paquet()
    graphics = os.path.join(racine, 'eAIP_Main', 'graphics', 'eAIP')
    with open(os.path.join(ROOT, 'data', 'vac-be', 'index.json'), encoding='utf-8') as fh:
        index = json.load(fh)
    with open(os.path.join(ROOT, 'data', 'airports.json'), encoding='utf-8') as fh:
        terrains = {a['icao']: a for a in json.load(fh) if a.get('icao', '').startswith(('EB', 'EL', 'EH'))}
    chemin = os.path.join(ROOT, 'data', 'vac-circuits.json')
    with open(chemin, encoding='utf-8') as fh:
        donnees = json.load(fh)
    calages, retirer = {}, []
    demandes = [a.upper() for a in sys.argv[1:] if not a.startswith('--')]
    echecs = []
    for code in demandes or index['icacos']:
        if code not in REPERES and code not in APPUIS:
            retirer.append(code)
            echecs.append(f'{code} : pas de repères relevés')
            continue
        try:
            if code in REPERES:
                no, reperes = REPERES[code]
                calage, rms, n = caler(code, no, reperes, graphics, terrains[code])
                quoi = 'graduations'
            else:
                no, appuis = APPUIS[code]
                calage, rms, n = caler_appuis(code, no, appuis, graphics, racine, terrains)
                quoi = 'points d\'appui'
        except (ValueError, KeyError) as e:
            retirer.append(code)
            echecs.append(f'{code} : {e}')
            continue
        with open(os.path.join(ROOT, 'data', 'vac-be', code + '.pdf'), 'rb') as fh:
            calage['vacHash'] = hashlib.sha256(fh.read()).hexdigest()[:16]
        calage['airac'] = index['airac']
        calages[code] = calage
        print(f'{code} p{calage["page"]} : {n} {quoi}, écart moyen {rms:.0f} m, rotation {calage["rotDeg"]}°, {calage["mParPt"]} m/pt')
    # Écriture par Node, comme scripts/georef-vac.mjs : même format (JSON.stringify, indentation 2).
    fusion = (
        "import fs from 'node:fs';import {pathToFileURL} from 'node:url';const [f,c,r,m]=process.argv.slice(1);"
        "const {appliquerAjustement}=await import(pathToFileURL(m).href);const d=JSON.parse(fs.readFileSync(f,'utf8'));"
        "for(const [k,v] of Object.entries(JSON.parse(c))){const i=d.items[k]??={name:k,patterns:[]};i.calage=v;"
        "if(appliquerAjustement(i)==='perime')console.log(k+' : carte VAC changée, ajustement manuel abandonné (à remesurer)');}"
        "for(const k of JSON.parse(r)){if(d.items[k])delete d.items[k].calage;}"
        "fs.writeFileSync(f,JSON.stringify(d,null,2)+String.fromCharCode(10));"
    )
    module = os.path.join(ROOT, 'scripts', 'lib', 'ajustement-vac.mjs')
    subprocess.run(['node', '--input-type=module', '-e', fusion, chemin, json.dumps(calages), json.dumps(retirer), module], check=True)
    if echecs:
        print('Non calées :\n  ' + '\n  '.join(echecs))


if __name__ == '__main__':
    main()
