#!/usr/bin/env python3
# ============================================================================
# FETCH VAC CIRCUITS — circuits de piste des cartes VAC SIA
#
#   python scripts/fetch-vac-circuits.py prepare [--icao=LFRV,LFRZ] [--all]
#   python scripts/fetch-vac-circuits.py merge   --results=chemin.json
#
# CONSIGNE PILOTE (18/10, précisée « la partie basse ne doit pas être
# positionnée ») — pour tout (re)calage de calque VAC :
#   * TOUJOURS prendre la page « ATTERRISSAGE A VUE » (ATT) du PDF ;
#   * point d'ancrage = le symbole géoréférencé imprimé SUR la carte : cercle
#     + croix sur l'axe de piste (il matérialise l'ARP de l'en-tête, vérifié
#     LFAC : ~110 m de l'ARP officiel SIA) ;
#   * échelle = celle du PANNEAU GARDÉ : réglette graphique et/ou graduations
#     de grille lat/lon de ce panneau (LFAC : 8,85 m/pt réglette = gravé à
#     1,7 % près) ;
#   * cadre bleu = la CARTE DE MANŒUVRE (la piste DANS SON CONTEXTE, avec ses
#     abords), SANS les blocs de texte/tables latéraux, et SURTOUT PAS le
#     grand plan rapproché de piste quand la page en contient un séparé
#     (LFLI : carte de manœuvre 35 m/pt vs plan bas 7,1 m/pt — le plan bas
#     ne doit JAMAIS être positionné) ;
#   * le recadrage doit serrer AU PLUS PRÈS le CADRE NOIR dessiné autour de
#     la zone conservée (retour pilote 18/10 soir, LFLI validé : prendre la
#     ligne centrale du trait, bbox rentrée de l'épaisseur/2).
#   Piège détection : le titre « ATTERRISSAGE A VUE » se décode en charabia
#   sur ~67 PDF (polices non-MT) — ne pas identifier la page ATT par son seul
#   titre décodé.
#
# PRÉPARER (prepare) — part déterministe :
#   1. décode le texte des VAC (les polices « Gen_Helvetica » du générateur
#      SIA n'ont pas de ToUnicode : chaque glyphe se nomme MT<n>, n = point
#      de code cp1252, exposé dans /Differences et la charset CFF embarquée) ;
#   2. relève les faits texte : cotations d'altitude « 1400 (1000) »,
#      relèvements QFU « 041° » aux extrémités de piste, dimensions
#      « 995 x 60 m » (cœur du panneau diagramme) ;
#   3. recadre le PANNEAU DIAGRAMME (grande échelle) en PNG (tmp-qa/) ;
#   4. écrit une liste de travail tmp-qa/vac-circuits-worklist.json.
#
# SENS DES CIRCUITS : il n'est PAS en texte (flèches graphiques). La passe
# vision (modèle d'image) lit chaque recadrage : direction des flèches du
# vent arrière + côté de la boîte ; le sens en découle (main gauche = boîte
# à gauche du cap QFU). L'agent fusionne ensuite les résultats (merge) :
# contrôles de cohérence vs data/sia-runways.json + cotations texte, tout
# circuit non confirmé reste verified=false (badge « à vérifier » carte).
#
# Dépendances : pip install pymupdf fonttools
# ============================================================================
import math
import pymupdf
import re
import io
import sys
import os
import json
import glob
from fontTools.cffLib import CFFFontSet

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VAC_DIR = os.path.join(ROOT, "data", "vac-sia")
OUT_DIR = os.path.join(ROOT, "tmp-qa")
DATASET = os.path.join(ROOT, "data", "vac-circuits.json")
data_items = {}
AF_ITEMS = []   # data/sia-airfields.json (repli ARP pour terrains sans seuils)


# ---------------------------------------------------------------- décodage --

def font_tables(doc, page):
    """BaseFont -> {gid: caractère} via la charset CFF (glyphes MTnnn)."""
    out = []
    for xref, _, _, base, ref, _ in page.get_fonts():
        try:
            _, _, _, buf = doc.extract_font(xref)
            cff = CFFFontSet()
            cff.decompile(io.BytesIO(buf), None)
            order = cff.topDictIndex[0].charset
        except Exception:
            continue
        gid2ch = {}
        for gid, gname in enumerate(order):
            m = re.fullmatch(r"MT(\d+)", gname)
            if m:
                n = int(m.group(1))
                try:
                    gid2ch[gid] = chr(n) if n > 255 else bytes([n]).decode("cp1252")
                except UnicodeDecodeError:
                    pass
        if gid2ch:
            out.append((base.split("+", 1)[1], gid2ch))
    return out


def decode_lines(doc, pno):
    """[(y, x, texte)] dédoublonné : texte natif lisible OU décodé MT."""
    page = doc[pno]
    tables = font_tables(doc, page)
    rows = {}
    for span in page.get_texttrace():
        chs = span["chars"]
        if not chs:
            continue
        gids = [c[1] for c in chs]
        fname = span["font"]
        cands = [t for t in tables if t[0] == fname] or [t for t in tables if t[0].startswith(fname)]
        best, bestscore = None, -1
        for _, tab in cands:
            dec = "".join(tab.get(g, "\uFFFD") for g in gids)
            score = sum(1 for c in dec if c.isalnum() or c in " .'-(),:°êéèàçÉÈÊÀ'’/")
            if score > bestscore:
                best, bestscore = dec, score
        dec = best or ""
        uni = "".join(chr(c[0]) for c in chs if c[0] != 0xFFFD)
        if len(uni) > len(dec.replace("\uFFFD", "")):
            dec = uni
        if not dec.strip():
            continue
        o = chs[0][2]
        rows.setdefault(round(o[1] / 4), {}).setdefault(round(o[0]), dec)
    return [(k, x, t) for k in sorted(rows, reverse=True) for x, t in sorted(rows[k].items())]


# ------------------------------------------------------------ faits texte --

RE_COTE = re.compile(r"(\d{3,4})\s*\((\d{2,4})\)")
RE_BEARING = re.compile(r"(\d{3})°")
RE_DIMS = re.compile(r"(\d{3,4})\s*x\s*(\d{2})\s*m")


def text_facts(doc, pno=0):
    lines = decode_lines(doc, pno)
    facts = {"cotes": [], "bearings": [], "dims": []}
    for y, x, t in lines:
        for m in RE_COTE.finditer(t):
            facts["cotes"].append({"y": y, "x": x, "amsl": int(m.group(1)), "aal": int(m.group(2))})
        m = RE_BEARING.search(t)
        if m and abs(x - doc[pno].rect.width / 2) < doc[pno].rect.width * .45:
            facts["bearings"].append({"y": y, "x": x, "brg": int(m.group(1))})
        m = RE_DIMS.search(t)
        if m:
            facts["dims"].append({"y": y, "x": x, "lenM": int(m.group(1)), "widM": int(m.group(2))})
    return facts


# ---------------------------------------------------------------- recadrage --

def diagram_page(doc):
    """N° de page (0-based) du diagramme : pied de page « ATT/APP/VAC ».
    Priorité ATT (atterrissage à vue = le grand diagramme) : les VAC
    multi-pages portent la carte de zone APP en p.1 et l'ATT plus loin
    (ex. LFRZ : p2)."""
    best = None   # (prio, pno, lines)
    for pno in range(len(doc)):
        lines = decode_lines(doc, pno)
        tail = " ".join(t for _, _, t in lines[-30:])
        m = re.search(r"AD ?2 ?[A-Z0-9]{4} ?(ATT|APP|VAC)", tail)
        if not m:
            continue
        prio = {"ATT": 0, "VAC": 1, "APP": 2}.get(m.group(1), 3)
        if best is None or prio < best[0]:
            best = (prio, pno, lines)
    if best:
        return best[1], best[2]
    return 0, decode_lines(doc, 0)


def diagram_crop(icao, dpi=150):
    """Rend la page diagramme ENTIÈRE (le panneau varie selon les cartes :
    la passe vision le localise elle-même, avec transcription anti-hallucination)."""
    doc = pymupdf.open(os.path.join(VAC_DIR, f"{icao}.pdf"))
    pno, lines = diagram_page(doc)
    page = doc[pno]
    facts = text_facts(doc, pno)
    out = os.path.join(OUT_DIR, f"diag-{icao}.png")
    page.get_pixmap(dpi=dpi).save(out)
    doc.close()
    return out, f"p{pno + 1}", facts


# ------------------------------------------------------------------ prepare --

def cmd_prepare(icaos):
    os.makedirs(OUT_DIR, exist_ok=True)
    if not icaos:
        icaos = sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(VAC_DIR, "LF*.pdf")))
    worklist = []
    for icao in icaos:
        try:
            crop, where, facts = diagram_crop(icao)
        except Exception as e:
            print(f"!! {icao}: {e}")
            continue
        worklist.append({"icao": icao, "crop": os.path.relpath(crop, ROOT).replace("\\", "/"),
                         "anchor": where, "cotes": facts["cotes"], "bearings": facts["bearings"],
                         "dims": facts["dims"]})
        print(f"{icao} {where} cotes={len(facts['cotes'])} qfu={len(facts['bearings'])} dims={len(facts['dims'])}")
    out = os.path.join(OUT_DIR, "vac-circuits-worklist.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(worklist, f, ensure_ascii=False, indent=1)
    print(f"{len(worklist)} terrains → {os.path.relpath(out, ROOT)}")


# ------------------------------------------------------------- géoréférencement --

def _couleur_neutre(col):
    """Barreau de piste : trait/forme NEUTRE (noir/gris/blanc). Le magenta,
    le bleu et le vert trahissent frontières d'espaces, zones ou végétation
    (piège LFRV : segments magenta de la CTR alignés au cap piste à 0,4°)."""
    if not col:
        return True
    r, g, b = col[:3]
    return max(r, g, b) - min(r, g, b) < 0.16


def _barres_du_dessin(page):
    """Segments « barre » candidats du dessin : traits simples, rectangles
    fins pleins ET polygones pleins allongés tournés (barreau réel d'une
    piste oblique — sa bbox est presque carrée, d'où le test par points les
    plus éloignés + étroitesse perpendiculaire)."""
    import math
    bars = []
    for p in page.get_drawings():
        col = p.get("color") or p.get("fill")
        if not _couleur_neutre(col):
            continue
        if p.get("color") is not None:
            for it in p["items"]:
                if it[0] == "l":
                    bars.append(((it[1].x, it[1].y), (it[2].x, it[2].y)))
            continue
        if p.get("fill") is None:
            continue
        b = p["rect"]
        if max(b.width, b.height) < 45 or max(b.width, b.height) > 300:
            continue
        if min(b.width, b.height) <= 18:
            # rectangle fin droit : axe = grand côté
            if b.width >= b.height:
                bars.append(((b.x0, (b.y0 + b.y1) / 2), (b.x1, (b.y0 + b.y1) / 2)))
            else:
                bars.append((((b.x0 + b.x1) / 2, b.y0), ((b.x0 + b.x1) / 2, b.y1)))
            continue
        # polygone éventuellement tourné : paire de sommets la plus éloignée
        pts = []
        for it in p["items"]:
            if it[0] == "l":
                for q in (it[1], it[2]):
                    if not pts or (pts[-1].x, pts[-1].y) != (q.x, q.y):
                        pts.append(q)
        if len(pts) < 4:
            continue
        best, pair = 0, None
        for i in range(len(pts)):
            for j in range(i + 1, len(pts)):
                d = math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)
                if d > best:
                    best, pair = d, (pts[i], pts[j])
        if not pair or best < 45:
            continue
        (ax, ay), (bx, by) = (pair[0].x, pair[0].y), (pair[1].x, pair[1].y)
        ux, uy = (bx - ax) / best, (by - ay) / best
        ecart = max(abs((q.x - ax) * (-uy) + (q.y - ay) * ux) for q in pts)
        if ecart <= 11:   # tous les sommets dans une bande de 11 pt = barre
            bars.append(((ax, ay), (bx, by)))
    return bars


def find_runway_anchor(doc, pno, rwys):
    """Barreau de piste du diagramme : barre NEUTRE dont l'axe correspond au
    cap VRAI SIA d'une piste (±8°). Les cartes étant nord-up, l'image se pose
    SANS rotation. Retourne ((x1,y1),(x2,y2), rwy, score) — points ordonnés
    dans le sens du cap t1->t2 — ou None."""
    import math
    page = doc[pno]
    W, H = page.rect.width, page.rect.height
    bars = _barres_du_dessin(page)
    cands = []
    for r in rwys:
        brg = r.get("brg")
        if brg is None:
            continue
        brg180 = brg % 180
        for a, b in bars:
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            if not 45 <= L <= 460:
                continue
            cx, cy = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
            if math.hypot(cx - W / 2, cy - H / 2) > 0.65 * W:
                continue
            ang180 = math.degrees(math.atan2(b[0] - a[0], a[1] - b[1])) % 180
            d = min(abs(ang180 - brg180), 180 - abs(ang180 - brg180))
            if d > 8:
                continue
            cands.append((L * (1 - d / 10), L, a, b, r, brg))
    if not cands:
        return None
    cands.sort(key=lambda c: (c[0], c[1]), reverse=True)
    _, L, a, b, r, brg = cands[0]
    # orientation : a->b dans le sens du cap (t1->t2) ?
    ang = math.degrees(math.atan2(b[0] - a[0], a[1] - b[1])) % 360
    if min(abs(ang - brg), 360 - abs(ang - brg)) <= 45:
        return a, b, r, cands[0][0]
    return b, a, r, cands[0][0]


def georef(icao):
    """Rectangle de recadrage du diagramme + bornes géo pour l'overlay
    Leaflet (imageOverlay, nord-up sans rotation). Sans barreau fiable :
    overlay auto=false — recadrage centré sur le texte « NNN x NN m » (ou le
    centre page), posé au centre du terrain à 2,6 NM, le pilote le cale aux
    outils (glisser/échelle/opacité, mémorisés)."""
    import math
    sia = json.load(open(os.path.join(ROOT, "data", "sia-runways.json"), encoding="utf-8"))["items"]
    doc = pymupdf.open(os.path.join(VAC_DIR, f"{icao}.pdf"))
    pno, _ = diagram_page(doc)
    page = doc[pno]
    pr = page.rect
    rwys = sia.get(icao) or []
    main = next((r for r in rwys if r.get("main")), rwys[0] if rwys else None)
    if not main or not main.get("t1") or not main.get("t2"):
        doc.close()
        return None, "terrain sans pistes SIA"
    alat = (main["t1"]["lat"] + main["t2"]["lat"]) / 2
    alon = (main["t1"]["lon"] + main["t2"]["lon"]) / 2
    co = math.cos(math.radians(alat))

    def bounds_autour(cLat, cLon, spanNmX, spanNmY):
        dLat = spanNmY / 120
        dLon = spanNmX / (120 * co)
        return [[cLat - dLat, cLon - dLon], [cLat + dLat, cLon + dLon]]

    def _manual(msg):
        # recadrage autour du texte de dimensions du panneau (ou centre page)
        facts = text_facts(doc, pno)
        if facts["dims"]:
            d = facts["dims"][0]
            cx, cy = d["x"], d["y"]
        else:
            cx, cy = pr.width / 2, pr.height / 2
        rect = [max(pr.x0, cx - 210), max(pr.y0, cy - 140),
                min(pr.x1, cx + 210), min(pr.y1, cy + 140)]
        wPt = rect[2] - rect[0] or 1
        hPt = rect[3] - rect[1] or 1
        # bornes au MÊME RAPPORT d'aspect que le recadrage (sinon l'image
        # est étirée : calage manuel impossible).
        spanX = 2.6
        spanY = 2.6 * hPt / wPt
        doc.close()
        return {"page": pno + 1, "rect": rect, "bounds": bounds_autour(alat, alon, spanX, spanY),
                "anchor": None, "auto": False, "mPerPt": None, "deltaDeg": None}, \
            f"{msg} — placement à ajuster par le pilote"

    anchor = find_runway_anchor(doc, pno, rwys)
    if not anchor:
        return _manual("pas de barreau fiable")

    a, b, r, score = anchor
    t1, t2 = r["t1"], r["t2"]
    # échelle : longueur vraie t1->t2 (m) / longueur dessinée (pt)
    def enu(lat, lon, lat0, lon0):
        co = math.cos(math.radians(lat0))
        return ((lon - lon0) * co * 60 * 1852, (lat - lat0) * 60 * 1852)
    ex, ny = enu(t2["lat"], t2["lon"], t1["lat"], t1["lon"])
    dm = math.hypot(ex, ny)
    dpt = math.hypot(b[0] - a[0], b[1] - a[1])
    if dpt < 1 or dm < 100:
        doc.close()
        return None, "ancrage dégénéré"
    m_per_pt = dm / dpt
    ux, uy = (b[0] - a[0]) / dpt, (b[1] - a[1]) / dpt      # unitaire cap en pt
    vx, vy = -uy, ux                                        # latéral gauche
    L = dpt
    # rectangle : le long de l'axe ±1.3 L, latéral ±1.05 L (le circuit et
    # ses cotations, PAS tout le panneau), clampé à la page
    def corner(i, j):
        x = (a[0] + b[0]) / 2 + i * 1.3 * L * ux + j * 1.05 * L * vx
        y = (a[1] + b[1]) / 2 + i * 1.3 * L * uy + j * 1.05 * L * vy
        return (max(pr.x0, min(pr.x1, x)), max(pr.y0, min(pr.y1, y)))
    cs = [corner(i, j) for i in (-1, 1) for j in (-1, 1)]
    # chart -> geo : nord-up ⇒ rotation faible (cap dessiné -> cap vrai),
    # échelle m/pt, y inversé. Le barreau détecté calé sur t1->t2.
    # Garde-fou : un écart > 3° trahit un faux positif (route, trait de carte).
    ang_c = math.atan2(ux, -uy)      # cap du trait dessiné (repère Est/Nord)
    ang_t = math.atan2(ex, ny)       # cap vrai t1->t2
    delta = ang_t - ang_c
    if abs(math.degrees(delta)) > 3:
        return _manual(f"écart de cap {math.degrees(delta):.1f}°, ancre rejetée")
    cos_d, sin_d = math.cos(delta), math.sin(delta)
    co = math.cos(math.radians(t1["lat"]))

    def to_geo(pt):
        dE = pt[0] - a[0]
        dN = a[1] - pt[1]
        E = (dE * cos_d - dN * sin_d) * m_per_pt
        N = (dE * sin_d + dN * cos_d) * m_per_pt
        return (t1["lat"] + N / 111120, t1["lon"] + E / (111320 * co))

    gcs = [to_geo(c) for c in cs]
    lats = [g[0] for g in gcs]
    lons = [g[1] for g in gcs]
    doc.close()
    return {
        "page": pno + 1,
        "rect": [min(c[0] for c in cs), min(c[1] for c in cs),
                 max(c[0] for c in cs), max(c[1] for c in cs)],
        "bounds": [[min(lats), min(lons)], [max(lats), max(lons)]],
        "anchor": r["d"],
        "auto": True,
        "mPerPt": round(m_per_pt, 3),
        "deltaDeg": round(math.degrees(delta), 2),
    }, f"{r['d']} capté, {m_per_pt:.1f} m/pt, Δcap {math.degrees(delta):.1f}°"


def cmd_georef(icaos):
    with open(DATASET, encoding="utf-8") as f:
        data = json.load(f)
    sia = json.load(open(os.path.join(ROOT, "data", "sia-runways.json"), encoding="utf-8"))["items"]
    for icao in icaos:
        if icao not in data["items"]:
            data["items"][icao] = {"name": icao, "patterns": []}
        try:
            ov, msg = georef(icao)
        except Exception as e:
            print(f"!! {icao}: {e}")
            continue
        if ov:
            data["items"][icao]["overlay"] = ov
            print(f"{icao}: {msg} → page {ov['page']}, rect " +
                  "[{:.0f},{:.0f},{:.0f},{:.0f}]".format(*ov["rect"]))
        else:
            data["items"][icao].pop("overlay", None)
            print(f"{icao}: {msg}")
    with open(DATASET, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


# -------------------------------------------------------------------- merge --

def cmd_merge(results_path):
    """Fusionne des résultats vision {icao:[{qfu,sens,altFt,aalFt,geo,note}]}."""
    with open(results_path, encoding="utf-8") as f:
        results = json.load(f)
    with open(DATASET, encoding="utf-8") as f:
        data = json.load(f)
    sia = json.load(open(os.path.join(ROOT, "data", "sia-runways.json"), encoding="utf-8"))["items"]
    n_add = 0
    for icao, patterns in results.items():
        rwys = sia.get(icao) or []
        keep = []
        for p in patterns:
            qfu = str(p.get("qfu", "")).upper()
            rw = next((r for r in rwys
                       if r["d"].split("/") and qfu in [x.strip() for x in r["d"].split("/")]
                       or qfu in [str(r.get("t1", {}).get("id", "")).upper(), str(r.get("t2", {}).get("id", "")).upper()]), None)
            if not rw:
                print(f"  écarté {icao} QFU {qfu} : pas dans sia-runways")
                continue
            alt, aal = p.get("altFt"), p.get("aalFt")
            if alt is not None and aal is not None and alt <= aal:
                print(f"  écarté {icao} {qfu} : AMSL {alt} ≤ AAL {aal}")
                continue
            keep.append({"qfu": qfu, "runway": rw["d"], "sens": p.get("sens"),
                         "altFt": alt, "aalFt": aal,
                         "geo": p.get("geo") or {"beyond": 0.4, "offset": 1.0},
                         "verified": False, "note": p.get("note", "")})
        if keep:
            data["items"][icao] = {"name": (results[icao][0].get("ad") or icao) if isinstance(results[icao], list) and results[icao].get("ad") else data["items"].get(icao, {}).get("name", icao),
                                   "patterns": keep}
            n_add += 1
    with open(DATASET, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"{n_add} terrains fusionnés → data/vac-circuits.json")


# ------------------------------------------------- graduations (ticks) v2 --

RE_MIN = r"(\d{2})\s*['′’]"

def extract_ticks(doc, pno):
    """Ticks de grille de la carte de zone : {lon:[(deg_min_frac, x, y)],
    lat:[...]}. Tokens fusionnés « NNN° »+« NN' » et apostrophes ’."""
    lines = decode_lines(doc, pno)
    lon, lat = [], []
    for y, x, t in lines:
        s = t.strip()
        m = re.fullmatch(r"(\d{3})\s?[°º]\s*(\d{2})\s*['′’]", s)
        if m:
            lon.append((int(m.group(1)) + int(m.group(2)) / 60, x, y))
            continue
        m = re.fullmatch(r"(\d{2})\s?[°º]\s*(\d{2})\s*['′’]", s)
        if m:
            lat.append((int(m.group(1)) + int(m.group(2)) / 60, x, y))
            continue
        mdeg = re.fullmatch(r"(\d{2,3})\s?[°º]", s)
        if mdeg:
            for y2, x2, t2 in lines:
                m2 = re.fullmatch(RE_MIN, t2.strip())
                if m2 and y2 == y and 0 < x2 - x < 34:
                    deg = int(mdeg.group(1))
                    val = deg + int(m2.group(1)) / 60
                    (lon if deg >= 100 else lat).append((val, x, y2))
                    break
    # ne garder que des séries monotones (anti-bruit : blocs texte ARP…)
    def propre(lst, axis):
        if len(lst) < 2:
            return lst
        lst = sorted(lst, key=lambda v: v[1] if axis == "x" else v[2])
        vals = [v[0] for v in lst]
        diffs = [b - a for a, b in zip(vals, vals[1:])]
        if not diffs or not all(d != 0 and ((d > 0) == (diffs[0] > 0)) for d in diffs):
            return []      # non monotone → pas une échelle
        return lst
    return propre(lon, "x"), propre(lat, "y")


def tick_scale(lonT, latT, latRef):
    """m/pt depuis les graduations + affine lon/lat (pt→degrés).
    Anisotropie > 40 % = famille corrompue → ignorée."""
    co = math.cos(math.radians(latRef))
    out = {"mpp": None, "lon": None, "lat": None}
    mppX = mppY = None
    if len(lonT) >= 2:
        (v0, x0, _), (v1, x1, _) = lonT[0], lonT[-1]
        if abs(x1 - x0) > 8:
            mppX = abs(v1 - v0) * 60 * 1852 * co / abs(x1 - x0)
            out["lon"] = (v0, x0, (v1 - v0) / (x1 - x0))
    if len(latT) >= 2:
        (v0, _, y0), (v1, _, y1) = latT[0], latT[-1]
        if abs(y1 - y0) > 8:
            mppY = abs(v1 - v0) * 60 * 1852 / abs(y1 - y0)
            out["lat"] = (v0, y0, (v1 - v0) / (y1 - y0))
    if mppX and mppY:
        hi, lo = max(mppX, mppY), min(mppX, mppY)
        if lo / hi < 0.6:
            return out          # anisotrope : famille fausse, on ne scale pas
        out["mpp"] = (mppX + mppY) / 2
    elif mppX or mppY:
        out["mpp"] = mppX or mppY
    return out


# ------------------------------------------------------ géoréf de masse ----

def georef_auto(icao, sia, stats):
    """Géoréférence UN terrain pour la vague. Niveaux :
    T1 graduations (échelle) + barreau (position) ;
    T2 barreau seul (échelle par sa longueur — risque seuils décalés) ;
    T3 sans rien : ARP + graduations si possible sinon 2,6 NM (à positionner).
    Ne touche JAMAIS un calage déjà gravé par le pilote (anchor calage-pilote)."""
    doc = pymupdf.open(os.path.join(VAC_DIR, f"{icao}.pdf"))
    pno, _ = diagram_page(doc)
    page = doc[pno]
    pr = page.rect
    rwys = sia.get(icao) or []
    # Seuils complets requis pour l'ARP : la main d'abord, sinon une autre
    # piste complète (LFJU/LFNO/LFQU : la main SIA est incomplète, la
    # secondaire a tout), sinon l'ARP du terrain (LFHB hydrabase, LFTB —
    # retour pilote 17/10) → calage T3 à positionner par le pilote.
    fulls = [r for r in rwys if r.get("t1") and r.get("t2")]
    main = next((r for r in fulls if r.get("main")), fulls[0] if fulls else None)
    if main:
        ARP = ((main["t1"]["lat"] + main["t2"]["lat"]) / 2,
               (main["t1"]["lon"] + main["t2"]["lon"]) / 2)
    else:
        af = next((a for a in AF_ITEMS if a.get("code") == icao), None)
        if not af:
            doc.close()
            stats["sans-piste"] += 1
            return
        ARP = (af["lat"], af["lon"])
    co = math.cos(math.radians(ARP[0]))

    lonT, latT = extract_ticks(doc, pno)
    tk = tick_scale(lonT, latT, ARP[0])
    anchor = find_runway_anchor(doc, pno, rwys)
    if anchor:
        a, b = anchor[0], anchor[1]
        ax, ay = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    else:
        a = b = None
        ax, ay = None, None
    doc.close()

    mpp = tk["mpp"]
    if mpp and anchor:
        tier = "T1-graduations+barreau"
    elif anchor:
        # échelle par la longueur dessinée du barreau (piège DTHR possible) ;
        # piste ancrée sans ses seuils (LFJU 06/24, LFQU 08/26) → longueur
        # déclarée SIA ; sans rien non plus → T3.
        r = anchor[2]
        t1, t2 = r.get("t1"), r.get("t2")
        if t1 and t2:
            dm = math.hypot((t2["lon"] - t1["lon"]) * co * 60 * 1852,
                            (t2["lat"] - t1["lat"]) * 60 * 1852)
        else:
            dm = r.get("len")
        if dm:
            mpp = dm / max(1, math.hypot(b[0] - a[0], b[1] - a[1]))
            tier = "T2-barreau"
        elif mpp:
            tier = "T3-graduations-placement"
        else:
            mpp = None
            tier = "T3-nominal"
    elif mpp:
        tier = "T3-graduations-placement"
    else:
        mpp = None
        tier = "T3-nominal"

    half = 130 if mpp and mpp > 30 else (150 if mpp else 130)
    if ax is None:
        ax, ay = pr.width / 2, pr.height * 0.42
        centre_cible = ARP
    else:
        centre_cible = ARP
    rect = [max(pr.x0, ax - half), max(pr.y0, ay - half * 0.9),
            min(pr.x1, ax + half), min(pr.y1, ay + half * 0.9)]
    if rect[2] - rect[0] < 60 or rect[3] - rect[1] < 60:
        return
    cx, cy = (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2
    if mpp:
        cLat = ARP[0] + (ay - cy) * mpp / 111120
        cLon = ARP[1] + (cx - ax) * mpp / (111320 * co)
        dLat = (rect[3] - rect[1]) / 2 * mpp / 111120
        dLon = (rect[2] - rect[0]) / 2 * mpp / (111320 * co)
    else:
        cLat, cLon = ARP
        spanX, spanY = 2.6, 2.6 * (rect[3] - rect[1]) / max(1, rect[2] - rect[0])
        dLat = spanY / 120
        dLon = spanX / (120 * co)
    ov = {
        "page": pno + 1,
        "rect": [round(v, 1) for v in rect],
        "bounds": [[round(cLat - dLat, 6), round(cLon - dLon, 6)],
                   [round(cLat + dLat, 6), round(cLon + dLon, 6)]],
        "anchor": tier,
        "auto": tier != "T3-nominal" or True,
        "mPerPt": round(mpp, 2) if mpp else None,
        "deltaDeg": 0.0,
        "note": "vague automatique 10/10 — à vérifier par le pilote",
    }
    if tier == "T3-nominal":
        ov["auto"] = False
        ov["note"] = "vague auto : ni graduations ni barreau — à positionner par le pilote"
    data_items.setdefault(icao, {"name": icao, "patterns": []})
    data_items[icao]["overlay"] = ov
    stats[tier] = stats.get(tier, 0) + 1


def cmd_wave(icaos):
    global data_items, AF_ITEMS
    with open(DATASET, encoding="utf-8") as f:
        data = json.load(f)
    data_items = data["items"]
    sia = json.load(open(os.path.join(ROOT, "data", "sia-runways.json"), encoding="utf-8"))["items"]
    AF_ITEMS = json.load(open(os.path.join(ROOT, "data", "sia-airfields.json"), encoding="utf-8"))["items"]
    stats = {"sans-piste": 0}
    faits = 0
    for i, icao in enumerate(icaos):
        ad = data_items.get(icao)
        if ad and ad.get("overlay", {}).get("anchor") == "calage-pilote":
            faits += 1
            continue          # calage validé : on n'y touche pas
        try:
            georef_auto(icao, sia, stats)
        except Exception as e:
            stats[f"ERREUR {type(e).__name__}"] = stats.get(f"ERREUR {type(e).__name__}", 0) + 1
        if (i + 1) % 40 == 0:
            print(f"… {i + 1}/{len(icaos)} {stats}")
    with open(DATASET, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("VAGUE TERMINÉE :", stats, f"({faits} calages pilote conservés)")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "prepare"
    args = dict(a.lstrip("-").split("=", 1) for a in sys.argv[2:] if "=" in a)
    if cmd == "prepare":
        if "--all" in sys.argv:
            cmd_prepare(None)
        elif "icao" in args:
            cmd_prepare([x.strip().upper() for x in args["icao"].split(",")])
        else:
            cmd_prepare(None)
    elif cmd == "georef":
        cmd_georef([x.strip().upper() for x in args.get("icao", "LFRV,LFRZ,LFRT,LFAD,LFAE,LFAB").split(",")])
    elif cmd == "wave":
        # test : wave --icao=… | vague complète : wave --all
        if "all" in args:
            cmd_wave(sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(VAC_DIR, "LF*.pdf"))))
        else:
            cmd_wave([x.strip().upper() for x in args.get("icao", "").split(",") if x.strip()])
    elif cmd == "merge":
        cmd_merge(args["results"])
