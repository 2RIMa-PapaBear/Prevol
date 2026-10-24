#!/usr/bin/env python3
import importlib.util, os, json, glob, math
import pymupdf

spec = importlib.util.spec_from_file_location("fvc", os.path.join("scripts", "fetch-vac-circuits.py"))
fvc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fvc)

data = json.load(open("data/vac-circuits.json", encoding="utf-8"))
sia = json.load(open("data/sia-runways.json", encoding="utf-8"))["items"]

print("Analyse des non-calés…")
priority = {"HAUTE": [], "MOYENNE": [], "BASSE": [], "MANUEL": []}

for p in sorted(glob.glob("data/vac-sia/LF*.pdf")):
    icao = os.path.basename(p)[:-4]
    ad = data["items"].get(icao)
    if not ad or not ad.get("overlay"):
        continue
    ov = ad["overlay"]
    if ov.get("anchor") == "calage-pilote":
        continue
    anchor = ov.get("anchor", "?")

    if anchor.startswith("T1"):
        priority["BASSE"].append(icao)
    elif anchor.startswith("T2"):
        rwy = sia.get(icao, [])
        main = next((r for r in rwy if r.get("main")), rwy[0] if rwy else None)
        if not main:
            priority["MANUEL"].append(icao)
            continue
        mpp = ov.get("mPerPt")
        if not mpp:
            priority["MANUEL"].append(icao)
            continue
        b = ov.get("bounds", [[0,0],[0,0]])
        [[s,w],[n,e]] = b
        co = math.cos(math.radians((s+n)/2))
        spanX = (e-w)*60*co
        spanY = (n-s)*60
        spanNM = max(spanX, spanY)
        if spanNM < 0.5 or spanNM > 25:
            priority["HAUTE"].append(f"{icao} (span {spanNM:.1f} NM, m/pt {mpp})")
        elif mpp < 3 or mpp > 120:
            priority["HAUTE"].append(f"{icao} (m/pt {mpp} extrême)")
        else:
            priority["MOYENNE"].append(f"{icao} ({mpp} m/pt)")
    elif anchor.startswith(("T3", "T4")):
        priority["MANUEL"].append(icao)
    else:
        priority["MOYENNE"].append(f"{icao} ({anchor})")

print(f"\n=== PRIORITÉS POUR LES {sum(len(v) for v in priority.values())} NON-CALÉS ===\n")
print(f"🔴 HAUTE ({len(priority['HAUTE'])}) — détection probablement ratée, à caler en priorité :")
for x in sorted(priority["HAUTE"])[:20]:
    print(f"  {x}")
if len(priority["HAUTE"]) > 20:
    print(f"  … et {len(priority['HAUTE'])-20} autres")

print(f"\n🟡 MOYENNE ({len(priority['MOYENNE'])}) — probablement correctes, vérification rapide :")
for x in sorted(priority["MOYENNE"])[:10]:
    print(f"  {x}")
if len(priority["MOYENNE"]) > 10:
    print(f"  … et {len(priority['MOYENNE'])-10} autres")

print(f"\n🟢 BASSE ({len(priority['BASSE'])}) — T1 graduations, très probablement déjà bonnes :")
for x in sorted(priority["BASSE"])[:10]:
    print(f"  {x}")
if len(priority["BASSE"]) > 10:
    print(f"  … et {len(priority['BASSE'])-10} autres")

print(f"\n⚫ MANUEL ({len(priority['MANUEL'])}) — sans ancre, à positionner à la main :")
for x in sorted(priority["MANUEL"])[:10]:
    print(f"  {x}")
if len(priority["MANUEL"]) > 10:
    print(f"  … et {len(priority['MANUEL'])-10} autres")
