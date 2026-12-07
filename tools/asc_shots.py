#!/usr/bin/env python3
"""Line Reveal 1.2.0 screenshots through the App Store Connect API. Submits nothing.

  python3 tools/asc_shots.py backup   download every screenshot on 1.2.0 to store/shots_backup/<locale>/<display type>/
  python3 tools/asc_shots.py replace  per locale: 6.9" set <- store/shots, 13" iPad set <- store/shots_ipad, drop the 6.5" set
  python3 tools/asc_shots.py list     display type + count per locale
"""
import os, sys, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asc_v12 as v
asc = v.asc

SETS = {"APP_IPHONE_67": "shots", "APP_IPAD_PRO_3GEN_129": "shots_ipad"}
DROP = {"APP_IPHONE_65"}


def locs():
    vid = v.editable_version()
    return {l["attributes"]["locale"]: l["id"] for l in asc.get_all(f"/v1/appStoreVersions/{vid}/appStoreVersionLocalizations")}


def sets(lid):
    return {s["attributes"]["screenshotDisplayType"]: s["id"] for s in asc.get_all(f"/v1/appStoreVersionLocalizations/{lid}/appScreenshotSets")}


def backup():
    for loc, lid in locs().items():
        for dt, sid in sets(lid).items():
            d = os.path.join(v.ROOT, "store", "shots_backup", loc, dt); os.makedirs(d, exist_ok=True)
            for i, s in enumerate(asc.get_all(f"/v1/appScreenshotSets/{sid}/appScreenshots"), 1):
                a = s["attributes"].get("imageAsset") or {}
                url = a.get("templateUrl", "").replace("{w}", str(a.get("width"))).replace("{h}", str(a.get("height"))).replace("{f}", "png")
                if url: urllib.request.urlretrieve(url, os.path.join(d, f"{i}.png"))
            print("backed up", loc, dt, len(os.listdir(d)))


def replace():
    for loc in v.LOCALES:
        lid = locs()[loc]; have = sets(lid)
        for dt in DROP & have.keys():
            v.step(f"{loc} delete {dt}", lambda sid=have[dt]: asc.req("DELETE", f"/v1/appScreenshotSets/{sid}") and None)
        for dt, folder in SETS.items():
            def go(dt=dt, folder=folder):
                sid = have.get(dt) or asc.req("POST", "/v1/appScreenshotSets", {"data": {"type": "appScreenshotSets", "attributes": {"screenshotDisplayType": dt},
                    "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": lid}}}}})["data"]["id"]
                for old in asc.get_all(f"/v1/appScreenshotSets/{sid}/appScreenshots"):
                    asc.req("DELETE", f"/v1/appScreenshots/{old['id']}")
                for i in range(1, 6):
                    asc.upload_asset("/v1/appScreenshots", "appScreenshotSets", "appScreenshotSet", sid, os.path.join(v.ROOT, "store", folder, f"{loc}_{i}.jpg"), timeout=180)
            v.step(f"{loc} {dt}", go)


def listing():
    for loc, lid in locs().items():
        print(loc, {dt: len(asc.get_all(f"/v1/appScreenshotSets/{sid}/appScreenshots")) for dt, sid in sets(lid).items()})


if __name__ == "__main__":
    {"backup": backup, "replace": replace, "list": listing}[sys.argv[1]]()
    if v.fails: print("FAILS:", len(v.fails)); [print("  ", f) for f in v.fails]
