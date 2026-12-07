#!/usr/bin/env python3
"""Line Reveal (ASC app 6758591406) 1.2.0 store setup through the App Store Connect API. Submits nothing.

  python3 tools/asc_v12.py iap        3 in-app purchases: 4 locales, USD price, all territories but CHN, review shot + note
  python3 tools/asc_v12.py version    version 1.2.0, app info + version text for en-US/ja/ko/zh-Hant, 5 screenshots each (6.9")
  python3 tools/asc_v12.py rating     age rating answers (all NONE/false, mild cartoon violence, advertising)
  python3 tools/asc_v12.py avail      every territory on except mainland China
  python3 tools/asc_v12.py attach 23  attach build 23, export compliance off, release type MANUAL
  python3 tools/asc_v12.py check      print state and what is still missing

Text from store/metadata.json, screenshots from store/shots/<locale>_1..5.jpg (1290x2796).
Uses the Coin Bounce ASC client (~/Downloads/Coin Bounce/tools/asc/asc.py). Safe to re-run: skips or PATCHes what exists.
Run with NO_PROXY='*' so uploads to Apple's object storage go direct."""
import os, sys, json
sys.path.insert(0, os.path.expanduser("~/Downloads/Coin Bounce/tools/asc")); import asc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP, VERSION, EXCLUDE = "6758591406", "1.2.0", {"CHN"}
LOCALES = ["en-US", "ja", "ko", "zh-Hant"]
DTYPE = "APP_IPHONE_67"
M = json.load(open(os.path.join(ROOT, "store", "metadata.json")))
IAPS = [  # productId, metadata key, type, reference name, USD
    ("com.linereveal.game.vip", "vip", "NON_CONSUMABLE", "VIP Pass", "4.99"),
    ("com.linereveal.game.noads", "noads", "NON_CONSUMABLE", "Remove Ads", "2.99"),
    ("com.linereveal.game.lives10", "lives10", "CONSUMABLE", "10 Revives", "0.99"),
]
IAP_NOTE = "Buy from Settings → Shop, or from the lose / win screens."
IAP_SHOT = os.path.join(ROOT, "store", "shots", "en-US_4.jpg")
fails = []


def step(label, fn):
    try:
        r = fn(); print(label, "ok", r if r is not None else "")
    except Exception as e:
        print(label, "FAILED", str(e)[:600]); fails.append((label, str(e)[:600]))


def territories():
    return [t["id"] for t in asc.get_all("/v1/territories", params={"limit": 200})]


# ---------- A. in-app purchases ----------
def iap():
    have = {p["attributes"]["productId"]: p["id"] for p in asc.get_all(f"/v1/apps/{APP}/inAppPurchasesV2")}
    terrs = territories()
    for pid, key, typ, ref, usd in IAPS:
        print("==", pid)
        iid = have.get(pid)
        if not iid:
            iid = asc.req("POST", "/v2/inAppPurchases", {"data": {"type": "inAppPurchases",
                  "attributes": {"name": ref, "productId": pid, "inAppPurchaseType": typ, "familySharable": False, "reviewNote": IAP_NOTE},
                  "relationships": {"app": {"data": {"type": "apps", "id": APP}}}}})["data"]["id"]
            print("created", iid)
        else:
            step("review note", lambda: asc.req("PATCH", f"/v2/inAppPurchases/{iid}", {"data": {"type": "inAppPurchases", "id": iid, "attributes": {"reviewNote": IAP_NOTE}}}) and None)
        locs = {l["attributes"]["locale"]: l["id"] for l in asc.get_all(f"/v2/inAppPurchases/{iid}/inAppPurchaseLocalizations")}
        for loc in LOCALES:
            name, desc = M[loc]["iap"][key]
            def put(loc=loc, name=name, desc=desc):
                if loc in locs:
                    asc.req("PATCH", f"/v1/inAppPurchaseLocalizations/{locs[loc]}", {"data": {"type": "inAppPurchaseLocalizations", "id": locs[loc], "attributes": {"name": name, "description": desc}}})
                else:
                    asc.req("POST", "/v1/inAppPurchaseLocalizations", {"data": {"type": "inAppPurchaseLocalizations", "attributes": {"locale": loc, "name": name, "description": desc},
                            "relationships": {"inAppPurchaseV2": {"data": {"type": "inAppPurchases", "id": iid}}}}})
            step(f"text {loc}", put)

        def price(iid=iid, usd=usd):
            pts = asc.get_all(f"/v2/inAppPurchases/{iid}/pricePoints", params={"filter[territory]": "USA", "limit": 200})
            pp = next(p for p in pts if p["attributes"]["customerPrice"] == usd)
            asc.req("POST", "/v1/inAppPurchasePriceSchedules", {"data": {"type": "inAppPurchasePriceSchedules",
                    "relationships": {"inAppPurchase": {"data": {"type": "inAppPurchases", "id": iid}},
                                      "baseTerritory": {"data": {"type": "territories", "id": "USA"}},
                                      "manualPrices": {"data": [{"type": "inAppPurchasePrices", "id": "${p1}"}]}}},
                    "included": [{"type": "inAppPurchasePrices", "id": "${p1}", "attributes": {"startDate": None},
                                  "relationships": {"inAppPurchasePricePoint": {"data": {"type": "inAppPurchasePricePoints", "id": pp["id"]}}}}]})
            return "USD " + usd
        step("price", price)

        def avail(iid=iid):
            keep = [{"type": "territories", "id": t} for t in terrs if t not in EXCLUDE]
            asc.req("POST", "/v1/inAppPurchaseAvailabilities", {"data": {"type": "inAppPurchaseAvailabilities", "attributes": {"availableInNewTerritories": False},
                    "relationships": {"inAppPurchase": {"data": {"type": "inAppPurchases", "id": iid}}, "availableTerritories": {"data": keep}}}})
            return f"{len(keep)} territories, CHN off"
        step("availability", avail)

        def shot(iid=iid):
            try:
                old = asc.req("GET", f"/v2/inAppPurchases/{iid}/appStoreReviewScreenshot").get("data")
                if old: asc.req("DELETE", f"/v1/inAppPurchaseAppStoreReviewScreenshots/{old['id']}")
            except RuntimeError:
                pass
            return asc.upload_asset("/v1/inAppPurchaseAppStoreReviewScreenshots", "inAppPurchases", "inAppPurchaseV2", iid, IAP_SHOT, timeout=180)
        step("review screenshot", shot)
        st = asc.req("GET", f"/v2/inAppPurchases/{iid}")["data"]["attributes"].get("state")
        print("state", st)


# ---------- B. version 1.2.0, text, screenshots ----------
def editable_version():
    for v in asc.get_all(f"/v1/apps/{APP}/appStoreVersions"):
        a = v["attributes"]
        if a.get("platform") == "IOS" and a.get("appStoreState") in ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED"):
            if a["versionString"] != VERSION:
                asc.req("PATCH", f"/v1/appStoreVersions/{v['id']}", {"data": {"type": "appStoreVersions", "id": v["id"], "attributes": {"versionString": VERSION}}})
            return v["id"]
    return None


def editable_info():
    infos = asc.get_all(f"/v1/apps/{APP}/appInfos")
    ed = [i for i in infos if i["attributes"].get("appStoreState", i["attributes"].get("state")) not in ("READY_FOR_SALE", "READY_FOR_DISTRIBUTION")]
    return (ed or infos)[0]["id"]


def upsert(kind, have, loc, attrs, parent_rel, parent_type, parent_id, label):
    def go():
        if loc in have:
            asc.req("PATCH", f"/v1/{kind}/{have[loc]}", {"data": {"type": kind, "id": have[loc], "attributes": attrs}})
        else:
            asc.req("POST", f"/v1/{kind}", {"data": {"type": kind, "attributes": dict(attrs, locale=loc),
                    "relationships": {parent_rel: {"data": {"type": parent_type, "id": parent_id}}}}})
    step(f"{label} {loc}", go)


def version():
    vid = editable_version()
    if not vid:
        vid = asc.req("POST", "/v1/appStoreVersions", {"data": {"type": "appStoreVersions",
              "attributes": {"platform": "IOS", "versionString": VERSION, "releaseType": "MANUAL"},
              "relationships": {"app": {"data": {"type": "apps", "id": APP}}}}})["data"]["id"]
        print("created version", VERSION, vid)
    else:
        print("editable version", vid)
    info = editable_info()
    have = {l["attributes"]["locale"]: l for l in asc.get_all(f"/v1/appInfos/{info}/appInfoLocalizations")}
    privacy = next((l["attributes"].get("privacyPolicyUrl") for l in have.values() if l["attributes"].get("privacyPolicyUrl")), None)
    for loc in LOCALES:
        attrs = {"name": M[loc]["name"], "subtitle": M[loc]["subtitle"]}
        if privacy: attrs["privacyPolicyUrl"] = privacy
        upsert("appInfoLocalizations", {k: v["id"] for k, v in have.items()}, loc, attrs, "appInfo", "appInfos", info, "app info")

    vl = {l["attributes"]["locale"]: l for l in asc.get_all(f"/v1/appStoreVersions/{vid}/appStoreVersionLocalizations")}
    en = vl.get("en-US", {}).get("attributes", {})
    support, marketing = en.get("supportUrl") or "https://loseyourself1978-blip.github.io/Line-Reveal/", en.get("marketingUrl")
    for loc in LOCALES:
        t = M[loc]
        attrs = {"description": t["description"], "keywords": t["keywords"], "promotionalText": t["promotionalText"],
                 "whatsNew": t["promotionalText"], "supportUrl": support}
        if marketing: attrs["marketingUrl"] = marketing
        upsert("appStoreVersionLocalizations", {k: v["id"] for k, v in vl.items()}, loc, attrs, "appStoreVersion", "appStoreVersions", vid, "version text")

    vl = {l["attributes"]["locale"]: l["id"] for l in asc.get_all(f"/v1/appStoreVersions/{vid}/appStoreVersionLocalizations")}
    for loc in LOCALES:
        def shots(loc=loc):
            sid = next((s["id"] for s in asc.get_all(f"/v1/appStoreVersionLocalizations/{vl[loc]}/appScreenshotSets")
                        if s["attributes"]["screenshotDisplayType"] == DTYPE), None)
            if not sid:
                sid = asc.req("POST", "/v1/appScreenshotSets", {"data": {"type": "appScreenshotSets", "attributes": {"screenshotDisplayType": DTYPE},
                              "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": vl[loc]}}}}})["data"]["id"]
            for old in asc.get_all(f"/v1/appScreenshotSets/{sid}/appScreenshots"):
                asc.req("DELETE", f"/v1/appScreenshots/{old['id']}")
            for i in range(1, 6):
                asc.upload_asset("/v1/appScreenshots", "appScreenshotSets", "appScreenshotSet", sid, os.path.join(ROOT, "store", "shots", f"{loc}_{i}.jpg"), timeout=180)
            return len(asc.get_all(f"/v1/appScreenshotSets/{sid}/appScreenshots"))
        step(f"screenshots {loc}", shots)


# ---------- C. age rating ----------
def rating():
    info = editable_info()
    did = asc.req("GET", f"/v1/appInfos/{info}/ageRatingDeclaration")["data"]["id"]
    enums = ["alcoholTobaccoOrDrugUseOrReferences", "contests", "gamblingSimulated", "gunsOrOtherWeapons", "medicalOrTreatmentInformation",
             "profanityOrCrudeHumor", "sexualContentGraphicAndNudity", "sexualContentOrNudity", "horrorOrFearThemes", "matureOrSuggestiveThemes",
             "violenceRealisticProlongedGraphicOrSadistic", "violenceRealistic"]
    bools = ["gambling", "healthOrWellnessTopics", "lootBox", "messagingAndChat", "parentalControls", "ageAssurance", "unrestrictedWebAccess", "userGeneratedContent"]
    attrs = {k: "NONE" for k in enums}
    attrs.update({k: False for k in bools})
    # newer (2025) questions are booleans, and Apple wants socialMedia in the same request as the others
    attrs.update({"datingAndRelationships": False, "sharedLocation": False, "socialMedia": False, "socialMediaAgeRestricted": False})
    attrs.update({"violenceCartoonOrFantasy": "INFREQUENT_OR_MILD", "advertising": True})
    step("age rating answers", lambda: asc.req("PATCH", f"/v1/ageRatingDeclarations/{did}", {"data": {"type": "ageRatingDeclarations", "id": did, "attributes": attrs}}) and None)
    d = asc.req("GET", f"/v1/appInfos/{info}/ageRatingDeclaration")["data"]["attributes"]
    print("answers now (non-NONE/false):", {k: v for k, v in d.items() if v not in (None, "NONE", False)})
    a = asc.req("GET", f"/v1/appInfos/{info}")["data"]["attributes"]
    print("rating now:", a.get("appStoreAgeRating"))


# ---------- D. availability ----------
def avail():
    av = asc.req("GET", f"/v1/apps/{APP}/appAvailabilityV2")["data"]
    tas = asc.get_all(f"/v2/appAvailabilities/{av['id']}/territoryAvailabilities", params={"limit": 200, "include": "territory"})
    changed, failed = [], []
    for t in tas:
        terr = t["relationships"]["territory"]["data"]["id"]
        want = terr not in EXCLUDE
        if t["attributes"]["available"] != want:
            try:
                asc.req("PATCH", f"/v1/territoryAvailabilities/{t['id']}", {"data": {"type": "territoryAvailabilities", "id": t["id"], "attributes": {"available": want}}})
                changed.append(terr)
            except RuntimeError as e:
                failed.append((terr, str(e)[:200]))
    print("availability changed:", len(changed), " ".join(changed))
    if failed:
        print("availability FAILED for", len(failed), ":", " ".join(f for f, _ in failed)); print("  first error:", failed[0][1])
        fails.append(("availability", f"{len(failed)} territories"))


# ---------- E. build ----------
def attach(build):
    vid = editable_version()
    d = asc.req("GET", "/v1/builds", params={"filter[app]": APP, "filter[version]": build, "include": "preReleaseVersion", "limit": 50})
    pre = {i["id"]: i["attributes"]["version"] for i in d.get("included", []) if i["type"] == "preReleaseVersions"}
    b = [b for b in d["data"] if pre.get((b["relationships"]["preReleaseVersion"].get("data") or {}).get("id")) == VERSION]
    if not b: print("build", build, "not found"); return
    b = b[0]; print("build", build, b["attributes"]["processingState"])
    step("export compliance", lambda: asc.req("PATCH", f"/v1/builds/{b['id']}", {"data": {"type": "builds", "id": b["id"], "attributes": {"usesNonExemptEncryption": False}}}) and None)
    step("attach build", lambda: asc.req("PATCH", f"/v1/appStoreVersions/{vid}/relationships/build", {"data": {"type": "builds", "id": b["id"]}}) and None)
    step("release type MANUAL", lambda: asc.req("PATCH", f"/v1/appStoreVersions/{vid}", {"data": {"type": "appStoreVersions", "id": vid, "attributes": {"releaseType": "MANUAL"}}}) and None)


def check():
    vid = editable_version()
    if not vid: print("no editable version"); return
    v = asc.req("GET", f"/v1/appStoreVersions/{vid}")["data"]["attributes"]
    print("version", v["versionString"], v.get("appStoreState"), "release", v.get("releaseType"), "copyright", v.get("copyright"))
    try:
        b = asc.req("GET", f"/v1/appStoreVersions/{vid}/build").get("data")
        print("build attached:", b["attributes"]["version"] if b else None)
    except RuntimeError as e: print("build: ?", str(e)[:100])
    for l in asc.get_all(f"/v1/appStoreVersions/{vid}/appStoreVersionLocalizations"):
        sets = asc.get_all(f"/v1/appStoreVersionLocalizations/{l['id']}/appScreenshotSets")
        n = {s["attributes"]["screenshotDisplayType"]: len(asc.get_all(f"/v1/appScreenshotSets/{s['id']}/appScreenshots")) for s in sets}
        print(" ", l["attributes"]["locale"], "screens", n, "support", bool(l["attributes"].get("supportUrl")))
    info = editable_info()
    print("app info", asc.req("GET", f"/v1/appInfos/{info}")["data"]["attributes"].get("appStoreAgeRating"))
    for l in asc.get_all(f"/v1/appInfos/{info}/appInfoLocalizations"):
        a = l["attributes"]; print(" ", a["locale"], a.get("name"), "|", a.get("subtitle"), "| privacy", bool(a.get("privacyPolicyUrl")))
    for p in asc.get_all(f"/v1/apps/{APP}/inAppPurchasesV2"):
        print(" IAP", p["attributes"]["productId"], p["attributes"].get("state"))
    try:
        r = asc.req("GET", f"/v1/appStoreVersions/{vid}/appStoreReviewDetail").get("data")
        print("review contact:", "set" if r and r["attributes"].get("contactEmail") else "missing")
    except RuntimeError as e: print("review contact: missing", str(e)[:80])


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "check"
    {"iap": iap, "version": version, "rating": rating, "avail": avail, "check": check,
     "attach": lambda: attach(sys.argv[2])}[cmd]()
    print("FAILS:", len(fails))
    for f in fails: print("  ", f)
