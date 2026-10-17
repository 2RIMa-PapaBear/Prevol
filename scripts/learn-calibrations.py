#!/usr/bin/env python3
# ============================================================================
# LEARN CALIBRATIONS — apprend des calages pilote et corrige les auto
#
#   python scripts/learn-calibrations.py           (analyse + rapport)
#   python scripts/learn-calibrations.py --apply   (corrige les bornes)
#
# Pour chaque terrain calé par le pilote, on compare son mPerPt avec
# l'estimation auto fraîche. Les facteurs médians par type (T1/T2)
# sont appliqués aux ~206 non-calés du même type.
# ============================================================================
import importlib.util, os, sys, json, glob, math
import pymupdf

spec = importlib.util.spec_from_file_location("fvc", os.path.join("scripts", "fetch-vac-circuits.py"))
fvc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fvc)

DO_APPLY = "--apply" in sys.argv
data = json.load(open("data/vac-circuits.json", encoding="utf-8"))
sia = json.load(open("data/sia-runways.json", encoding="utf-8"))["items"]

# ---- 1. Géoréf auto frais pour chaque terrain
print("Géoréférencement auto (≈30 s)…")
auto = {}
for p in sorted(glob.glob("data/vac-sia/LF*.pdf")):
    icao = os.path.basename(p)[:-4]
    try:
        doc = pymupdf.open(p)
        pno, _ = fvc.diagram_page(doc)
        lonT, latT = fvc.extract_ticks(doc, pno)
        rwys = sia.get(icao) or []
        main = next((r for r in rwys if r.get("main")), rwys[0] if rwys else None)
        if not main or not main.get("t1"):
            doc.close(); continue
        ARP = ((main["t1"]["lat"] + main["t2"]["lat"]) / 2,
               (main["t1"]["lon"] + main["t2"]["lon"]) / 2)
        tk = fvc.tick_scale(lonT, latT, ARP[0])
        anchor = fvc.find_runway_anchor(doc, pno, rwys)
        doc.close()
        if tk["mpp"] and anchor:
            auto[icao] = {"mpp": round(tk["mpp"], 2), "type": "T1"}
        elif anchor:
            r = anchor[2]
            t1, t2 = r["t1"], r["t2"]
            co = math.cos(math.radians(ARP[0]))
            dm = math.hypot((t2["lon"]-t1["lon"])*co*60*1852, (t2["lat"]-t1["lat"])*60*1852)
            dpt = math.hypot(anchor[1][0]-anchor[0][0], anchor[1][1]-anchor[0][1])
            auto[icao] = {"mpp": round(dm/max(1,dpt), 2), "type": "T2"}
        else:
            auto[icao] = {"mpp": None, "type": "T3"}
    except Exception:
        auto[icao] = {"mpp": None, "type": "ERR"}
print(f"  {len(auto)} terrains analysés")

# ---- 2. Analyser les corrections du pilote
corrections = {"T1": [], "T2": []}
for icao, ad in data["items"].items():
    if ad.get("overlay", {}).get("anchor") != "calage-pilote":
        continue
    pilot = ad["overlay"].get("mPerPt")
    a = auto.get(icao)
    if not a or not a["mpp"] or not pilot:
        continue
    ratio = pilot / a["mpp"]
    corrections[a["type"]].append(ratio)

def median(lst):
    if not lst: return None
    s = sorted(lst)
    return s[len(s)//2]

medT1 = median(corrections["T1"])
medT2 = median(corrections["T2"])

print(f"\n=== APPRENTISSAGE ===")
for typ, label in [("T1", "graduations"), ("T2", "barreau")]:
    if corrections[typ]:
        s = sorted(corrections[typ])
        print(f"{typ} ({label}) : {len(s)} calés | médiane ×{median(corrections[typ]):.3f} | "
              f"min ×{s[0]:.2f} max ×{s[-1]:.2f}")
    else:
        print(f"{typ} : aucun calé pour référence")

if not DO_APPLY:
    print("\n(sans --apply : rapport seul, rien modifié)")
    sys.exit(0)

# ---- 3. Appliquer
if not medT1 or not medT2:
    print("Pas assez de référence pour corriger — abandon")
    sys.exit(1)

adjusted = 0
for icao, ad in data["items"].items():
    ov = ad.get("overlay", {})
    if ov.get("anchor") == "calage-pilote":
        continue
    a = auto.get(icao)
    if not a or not a["mpp"]:
        continue
    factor = medT1 if a["type"] == "T1" else medT2
    if not factor or abs(factor - 1.0) < 0.02:
        continue   # correction négligeable
    b = ov.get("bounds")
    if not b or len(b) != 2:
        continue
    [[s, w], [n, e]] = b
    cLat, cLon = (s+n)/2, (w+e)/2
    dLat = (n-s)/2 * factor
    co = math.cos(math.radians(cLat))
    dLon = (e-w)/2 * factor
    ov["bounds"] = [[round(cLat-dLat, 6), round(cLon-dLon, 6)],
                    [round(cLat+dLat, 6), round(cLon+dLon, 6)]]
    ov["mPerPt"] = round(a["mpp"] * factor, 2)
    ov["note"] = f"échelle corrigée par apprentissage ({a['type']} ×{factor:.2f}) — à vérifier"
    adjusted += 1

with open("data/vac-circuits.json", "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(f"\n✅ {adjusted} terrains ajustés (T1 ×{medT1:.3f}, T2 ×{medT2:.3f})")
print("Les bornes (échelle) sont corrigées — le pilote n'a plus qu'à vérifier.")
