"""国土数値情報（行政区域・海岸線・定期旅客航路）から地図用データを作る。

出力（public/data/）:
  terrain/muni.png  市町村インデックスのラスタ（地形と同じ格子, 0=県外, 1..N=市町村）
  geo.json          市町村一覧（コード・名称・ラベル位置）, 海岸線延長, 航路, 港

出典: 国土交通省「国土数値情報（行政区域 N03 2026年, 海岸線 C23 2006年, 定期旅客航路 N09 2012年）」
"""
from __future__ import annotations

import json
import math
import zipfile

import numpy as np
import shapefile
from PIL import Image, ImageDraw
from scipy import ndimage

from common import CACHE, OUT, ensure_dirs, fetch, grid_origin, lonlat_to_px

N03 = "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_42_GML.zip"
C23 = "https://nlftp.mlit.go.jp/ksj/gml/data/C23/C23-06/C23-06_42_GML.zip"
N09 = "https://nlftp.mlit.go.jp/ksj/gml/data/N09/N09-12/N09-12_GML.zip"


def unzip(url: str):
    zp = fetch(url, CACHE / "ksj" / url.rsplit("/", 1)[1])
    d = zp.with_suffix("")
    if not d.exists():
        with zipfile.ZipFile(zp) as z:
            z.extractall(d)
    return d


def haversine(a, b) -> float:
    R = 6371.0088
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def simplify(pts, tol):
    """Douglas-Peucker（px 単位）。"""
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a
    L = np.hypot(*ab) or 1e-9
    d = [abs(np.cross(ab, np.array(p) - a)) / L for p in pts[1:-1]]
    i = int(np.argmax(d))
    if d[i] > tol:
        return simplify(pts[: i + 2], tol)[:-1] + simplify(pts[i + 1:], tol)
    return [pts[0], pts[-1]]


def main() -> None:
    import pathlib  # noqa: F401
    ensure_dirs()
    x0, y0, w, h = grid_origin()

    # ---- 行政区域 → 市町村ラスタ ----
    d = unzip(N03)
    gj = json.loads(next(d.rglob("*.geojson")).read_text(encoding="utf-8"))
    codes = sorted({f["properties"]["N03_007"] for f in gj["features"] if f["properties"]["N03_007"]})
    names = {}
    for f in gj["features"]:
        p = f["properties"]
        if p["N03_007"]:
            names[p["N03_007"]] = (p.get("N03_003") or "") + (p.get("N03_004") or "")
    idx = {c: i + 1 for i, c in enumerate(codes)}
    img = Image.new("L", (w, h), 0)
    dr = ImageDraw.Draw(img)
    for f in gj["features"]:
        c = f["properties"]["N03_007"]
        if not c:
            continue
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for poly in polys:
            ring = [(lonlat_to_px(lon, lat)[0] - x0, lonlat_to_px(lon, lat)[1] - y0) for lon, lat in poly[0]]
            if len(ring) >= 3:
                dr.polygon(ring, fill=idx[c])
            for hole in poly[1:]:
                hr = [(lonlat_to_px(lon, lat)[0] - x0, lonlat_to_px(lon, lat)[1] - y0) for lon, lat in hole]
                if len(hr) >= 3:
                    dr.polygon(hr, fill=0)
    img.save(OUT / "terrain" / "muni.png", optimize=True)
    arr = np.asarray(img)

    munis = []
    for c in codes:
        m = arr == idx[c]
        # 最大の連結成分の「最も内側の点」をラベル位置にする
        lab, n = ndimage.label(m)
        if n == 0:
            continue
        sizes = ndimage.sum(m, lab, range(1, n + 1))
        big = lab == (int(np.argmax(sizes)) + 1)
        dist = ndimage.distance_transform_edt(big)
        yy, xx = np.unravel_index(int(np.argmax(dist)), dist.shape)
        munis.append({"code": c, "index": idx[c], "name": names[c], "label": [int(xx), int(yy)], "px": int(m.sum())})

    # ---- 海岸線延長 ----
    d = unzip(C23)
    r = shapefile.Reader(str(next(d.rglob("*Coastline.shp"))).removesuffix(".shp"), encoding="cp932")
    coast_km = 0.0
    by_muni: dict[str, float] = {}
    for sr in r.iterShapeRecords():
        pts = sr.shape.points
        L = sum(haversine(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
        coast_km += L
        by_muni[sr.record[0]] = by_muni.get(sr.record[0], 0) + L

    # ---- 定期旅客航路 ----
    d = unzip(N09)
    rl = shapefile.Reader(str(d / "N09-12_l"), encoding="cp932")
    routes = []
    for sr in rl.iterShapeRecords():
        rec = sr.record
        p1, p2 = rec[6], rec[9]
        if not (str(p1).startswith("42") or str(p2).startswith("42")):
            continue
        pts = [(lonlat_to_px(lon, lat)[0] - x0, lonlat_to_px(lon, lat)[1] - y0) for lon, lat in sr.shape.points]
        pts = simplify(pts, 0.6)
        trips = [t for t in (rec[17], rec[18]) if isinstance(t, (int, float)) and 0 < t < 900]
        kinds = [k for k, flag in zip(["フェリー", "旅客船", "高速船", "ジェットフォイル", "その他"], rec[12:17]) if flag == "true"]
        routes.append({"route": rec[1], "operator": rec[4], "from": rec[8], "to": rec[11],
                       "trips": round(sum(trips), 2) if trips else 1.0, "kinds": kinds,
                       "minutes": rec[19] if rec[19] and rec[19] > 0 else None,
                       "pts": [[round(x, 1), round(y, 1)] for x, y in pts]})
    rp = shapefile.Reader(str(d / "N09-12_p"), encoding="cp932")
    ports = []
    for sr in rp.iterShapeRecords():
        if str(sr.record[0]).startswith("42"):
            lon, lat = sr.shape.points[0]
            x, y = lonlat_to_px(lon, lat)
            ports.append({"id": sr.record[0], "island": sr.record[2], "name": sr.record[3], "p": [round(x - x0, 1), round(y - y0, 1)]})

    out = {
        "source": [
            {"title": "国土数値情報（行政区域データ）2026年1月1日時点", "org": "国土交通省",
             "url": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html"},
            {"title": "国土数値情報（海岸線データ）平成18年度", "org": "国土交通省",
             "url": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-C23.html"},
            {"title": "国土数値情報（定期旅客航路データ）平成24年", "org": "国土交通省",
             "url": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N09.html"},
        ],
        "municipalities": munis,
        "coastlineKm": round(coast_km, 1),
        "coastlineByMuni": {k: round(v, 1) for k, v in sorted(by_muni.items())},
        "routes": routes,
        "ports": ports,
    }
    # ---- 県内の標高・傾斜の分布（地理院タイル DEM10B, z10 ≒ 127m 格子から算出）----
    hp = np.asarray(Image.open(OUT / "terrain" / "height.png")).astype(np.int32)
    land = hp[..., 2] > 128
    elev = (hp[..., 0] * 256 + hp[..., 1]) / 10.0 - 20
    meta = json.loads((OUT / "terrain" / "meta.json").read_text(encoding="utf-8"))
    gy, gx = np.gradient(np.where(land, elev, 0.0), meta["metersPerPx"])
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    sel = (arr > 0) & land
    out["terrainStats"] = {
        "note": "地理院タイル（標高タイル DEM10B）をズーム10（約127m格子）で取得し、長崎県内の陸地について算出。格子が粗いため実際の斜面より緩く出る",
        "slopeShareGE8deg": round(float((slope[sel] >= 8).mean()), 4),
        "slopeShareGE15deg": round(float((slope[sel] >= 15).mean()), 4),
        "elevShareGE100m": round(float((elev[sel] >= 100).mean()), 4),
        "meanElevation": round(float(elev[sel].mean()), 1),
    }
    (OUT / "geo.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print("munis", len(munis), "coast km", round(coast_km, 1), "routes", len(routes), "ports", len(ports),
          "daily trips", round(sum(r["trips"] for r in routes), 1))


if __name__ == "__main__":
    main()
