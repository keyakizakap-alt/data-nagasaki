"""国土数値情報「500mメッシュ別将来推計人口（R6国政局推計）」から人口の灯りデータを作る。

出力（public/data/population/）:
  mesh.bin   Float32Array: 1メッシュあたり STRIDE 個の値
             [x, y, pop2020, pop2025, ..., pop2070, r65_2025, r65_2050, r65_2070, muni]
             x, y は Web メルカトル z10 ピクセル座標から地形原点を引いた値
  meta.json  年の並び・合計値・市町村別集計

出典: 国土交通省「国土数値情報（500mメッシュ別将来推計人口（R6国政局推計））」
     令和2年国勢調査を基準とした推計。2020年は国勢調査の実績値を按分した値。
     秘匿処理（少人数メッシュを隣接メッシュへ合算）前の「秘匿を除く総人口」を各メッシュの値に使う。
"""
from __future__ import annotations

import json
import xml.etree.ElementTree as ET
import zipfile

import numpy as np

from common import CACHE, OUT, ensure_dirs, fetch, grid_origin, lonlat_to_px

URL = "https://nlftp.mlit.go.jp/ksj/gml/data/m500r6/m500r6-24/500m_mesh_2024_42_GML.zip"
NS = "{http://nlftp.mlit.go.jp/ksj/schemas/ksj-app}"
YEARS = [2020, 2025, 2030, 2035, 2040, 2045, 2050, 2055, 2060, 2065, 2070]
R65_YEARS = [2025, 2050, 2070]


def mesh_center(code: str) -> tuple[float, float]:
    """500m メッシュ（4次メッシュ, 9桁）の中心の経緯度。"""
    p, u = int(code[0:2]), int(code[2:4])
    q, v = int(code[4]), int(code[5])
    r, w = int(code[6]), int(code[7])
    m = int(code[8])
    lat = p / 1.5 + q * (5 / 60) + r * (30 / 3600)
    lon = u + 100 + v * (7.5 / 60) + w * (45 / 3600)
    dlat, dlon = 15 / 3600, 22.5 / 3600
    if m in (3, 4):
        lat += dlat
    if m in (2, 4):
        lon += dlon
    return lon + dlon / 2, lat + dlat / 2


def main() -> None:
    ensure_dirs()
    zp = fetch(URL, CACHE / "ksj" / "500m_mesh_2024_42_GML.zip")
    x0, y0, _, _ = grid_origin()
    rows = []
    with zipfile.ZipFile(zp) as z:
        name = next(n for n in z.namelist() if n.endswith("_42.xml"))
        with z.open(name) as f:
            for _, el in ET.iterparse(f, events=("end",)):
                if el.tag != NS + "estimatedPopulationMesh500m":
                    continue
                g = lambda k: el.findtext(NS + k)
                code = g("meshCode")
                vals = [float(g("totalPopulationOf2020") or 0)]
                for y in YEARS[1:]:
                    # 秘匿処理で隣接メッシュに合算された値ではなく、各メッシュ本来の推計値を使う
                    own = g(f"totalPopulationIn{y}ExceptForConfidentialPopulation")
                    vals.append(float(own if own not in (None, "") else (g(f"totalPopulationIn{y}") or 0)))
                r65 = [float(g(f"populationRatioOfAgeOver65In{y}") or 0) for y in R65_YEARS]
                muni = int(g("administrativeAreaCode") or 0)
                lon, lat = mesh_center(code)
                px, py = lonlat_to_px(lon, lat)
                rows.append([px - x0, py - y0, *vals, *r65, muni, lon, lat])
                el.clear()
    arr = np.array(rows, dtype=np.float64)
    print("meshes", len(arr), "with pop2020>0:", int((arr[:, 2] > 0).sum()))
    arr = arr[(arr[:, 2:2 + len(YEARS)].max(axis=1) > 0)]
    totals = {str(y): float(arr[:, 2 + i].sum()) for i, y in enumerate(YEARS)}
    print("totals", {k: round(v) for k, v in totals.items()})

    out = OUT / "population"
    out.mkdir(parents=True, exist_ok=True)
    stride = 2 + len(YEARS) + len(R65_YEARS) + 1
    data = arr[:, :stride].astype(np.float32)
    data.tofile(out / "mesh.bin")

    # 市町村別集計（2020 と 2050, 2070）
    munis = {}
    mi = 2 + len(YEARS) + len(R65_YEARS)
    for code in np.unique(arr[:, mi]).astype(int):
        sel = arr[arr[:, mi] == code]
        munis[str(code)] = {
            "pop2020": round(float(sel[:, 2].sum())),
            "pop2050": round(float(sel[:, 2 + YEARS.index(2050)].sum())),
            "pop2070": round(float(sel[:, 2 + YEARS.index(2070)].sum())),
            "meshes": int(len(sel)),
        }
    # 2020→2050 で人口がゼロになるメッシュ
    i2050 = 2 + YEARS.index(2050)
    vanish2050 = int(((arr[:, 2] > 0) & (arr[:, i2050] < 0.5)).sum())
    meta = {
        "source": "国土交通省 国土数値情報「500mメッシュ別将来推計人口（R6国政局推計）」（令和2年国勢調査基準）",
        "url": "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-mesh500r6.html",
        "years": YEARS,
        "r65Years": R65_YEARS,
        "stride": stride,
        "count": int(len(data)),
        "fields": ["x", "y"] + [f"pop{y}" for y in YEARS] + [f"r65_{y}" for y in R65_YEARS] + ["muni"],
        "totals": totals,
        "inhabited2020": int((arr[:, 2] > 0).sum()),
        "vanishBy2050": vanish2050,
        "vanishBy2070": int(((arr[:, 2] > 0) & (arr[:, 2 + YEARS.index(2070)] < 0.5)).sum()),
        "municipalities": munis,
    }
    (out / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    print({k: meta[k] for k in ("count", "inhabited2020", "vanishBy2050", "vanishBy2070")})


if __name__ == "__main__":
    main()
