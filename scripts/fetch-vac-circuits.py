#!/usr/bin/env python3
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


def diagram_page(doc):
    """N° de page (0-based) du diagramme : pied de page « ATT/APP/VAC ».
    Priorité ATT (atterrissage à vue = le grand diagramme) : les VAC
    multi-pages portent la carte de zone APP en p.1 et l'ATT plus loin
    (ex. LFRZ : p2)."""
    best = None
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
    elif cmd == "merge":
        cmd_merge(args["results"])
