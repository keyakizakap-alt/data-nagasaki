"""「麺がのびる前に」用のデータを作る。

入力（すべて公的統計・公的API）:
  - 総務省統計局「住民基本台帳人口移動報告 2025年（令和7年）結果」（e-Stat）
      表 7-1  月別 転入・転出（都道府県）            statInfId 000040407046
      表 8-1  転入元の都道府県 × 年齢5歳階級         statInfId 000040407048
      表 8-2  転出先の都道府県 × 年齢5歳階級         statInfId 000040407049
      表 9-1  年齢各歳 転入（都道府県）              statInfId 000040407051
      表 9-2  年齢各歳 転出（都道府県）              statInfId 000040407052
  - 国土地理院「地理院タイル 標高タイル（dem_png）」z7 … 日本の陸地の形
  - 国土地理院「住所検索API」… 都道府県庁所在地の代表点

出力（public/data/migration/）:
  migration.json  長崎県から他の都道府県への転出・転入（移動者＝日本人＋外国人）
  land.png        日本の陸地マスク。R=陸（縁はなめらか）, G=ぼかした陸（墨のにじみ用）, B=海岸線用

座標は Web メルカトル z7 のピクセルを land.png の左上原点で表す（x, y）。
"""
from __future__ import annotations

import io
import json
import re
import time
import urllib.parse

import numpy as np
import openpyxl
from PIL import Image
from scipy import ndimage

from common import CACHE, OUT, ensure_dirs, fetch, lonlat_to_px

ESTAT = "https://www.e-stat.go.jp/stat-search/file-download?statInfId={id}&fileKind=0"
DEM_URL = "https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png"
GEOCODE = "https://msearch.gsi.go.jp/address-search/AddressSearch?q={q}"

T_MONTH, T_IN, T_OUT, T_AGE_IN, T_AGE_OUT = (
    "000040407046", "000040407048", "000040407049", "000040407051", "000040407052",
)
NAGASAKI = "42000"
NAT = "移動者"  # 日本人＋外国人

# 地図の範囲（沖縄本島〜北海道）。z7 のタイルに揃える。
MAP_Z = 7
MAP_BBOX = dict(west=127.4, east=146.0, south=25.9, north=45.6)

# 都道府県庁所在地（東京都は都庁のある新宿区西新宿二丁目）
CAPITALS = [
    ("北海道", "札幌市"), ("青森県", "青森市"), ("岩手県", "盛岡市"), ("宮城県", "仙台市"),
    ("秋田県", "秋田市"), ("山形県", "山形市"), ("福島県", "福島市"), ("茨城県", "水戸市"),
    ("栃木県", "宇都宮市"), ("群馬県", "前橋市"), ("埼玉県", "さいたま市"), ("千葉県", "千葉市"),
    ("東京都", "新宿区西新宿二丁目"), ("神奈川県", "横浜市"), ("新潟県", "新潟市"), ("富山県", "富山市"),
    ("石川県", "金沢市"), ("福井県", "福井市"), ("山梨県", "甲府市"), ("長野県", "長野市"),
    ("岐阜県", "岐阜市"), ("静岡県", "静岡市"), ("愛知県", "名古屋市"), ("三重県", "津市"),
    ("滋賀県", "大津市"), ("京都府", "京都市"), ("大阪府", "大阪市"), ("兵庫県", "神戸市"),
    ("奈良県", "奈良市"), ("和歌山県", "和歌山市"), ("鳥取県", "鳥取市"), ("島根県", "松江市"),
    ("岡山県", "岡山市"), ("広島県", "広島市"), ("山口県", "山口市"), ("徳島県", "徳島市"),
    ("香川県", "高松市"), ("愛媛県", "松山市"), ("高知県", "高知市"), ("福岡県", "福岡市"),
    ("佐賀県", "佐賀市"), ("長崎県", "長崎市"), ("熊本県", "熊本市"), ("大分県", "大分市"),
    ("宮崎県", "宮崎市"), ("鹿児島県", "鹿児島市"), ("沖縄県", "那覇市"),
]


def code(v) -> str:
    return str(v).zfill(5)


def load_table(stat_id: str):
    """e-Stat の Excel を読み、(列見出し, 見出し上段, 見出し下段, データ行) を返す。"""
    p = fetch(ESTAT.format(id=stat_id), CACHE / "estat" / f"t_{stat_id}.xlsx")
    ws = openpyxl.load_workbook(p, read_only=True).worksheets[0]
    pre, hdr, rows = [], None, []
    for r in ws.iter_rows(values_only=True):
        if hdr is None:
            if r and r[0] in ("表章項目", "国籍コード"):
                hdr = r
            else:
                pre.append(r)
            continue
        if r and r[0] is not None:
            rows.append(r)
    return hdr, pre[-2], pre[-1], rows


def num(v) -> int:
    return int(v) if isinstance(v, (int, float)) else 0


def od_table(stat_id: str) -> dict[str, dict[str, int]]:
    """表 8-1 / 8-2：長崎県と他の都道府県の間の移動者数（男女計、年齢5歳階級）。"""
    hdr, sex, age, rows = load_table(stat_id)
    cols = [i for i in range(9, len(hdr)) if sex[i] == "総数"]
    prefs = {code(i * 1000) for i in range(1, 48)} - {NAGASAKI}
    res: dict[str, dict[str, int]] = {}
    for r in rows:
        if code(r[1]) != NAGASAKI or r[4] != NAT or code(r[7]) not in prefs:
            continue
        res[r[8]] = {age[i]: num(r[i]) for i in cols}
    return res


def age_table(stat_id: str) -> list[int]:
    """表 9-1 / 9-2：長崎県の年齢各歳の移動者数（0歳〜89歳、90歳以上）。"""
    hdr, sex, age, rows = load_table(stat_id)
    for r in rows:
        if code(r[5]) == NAGASAKI and r[2] == NAT:
            labels = [f"{a}歳" for a in range(90)] + ["90歳以上"]
            idx = {age[i]: i for i in range(7, len(hdr)) if sex[i] == "総数"}
            out = [num(r[idx[a]]) for a in labels]
            assert len(out) == 91, len(out)
            return out
    raise RuntimeError("長崎県の行が見つからない: " + stat_id)


def month_table() -> dict[str, list[int]]:
    """表 7-1：長崎県の月別 他都道府県からの転入・他都道府県への転出（男女計）。"""
    hdr, _top, _sex, rows = load_table(T_MONTH)
    out, inn, year = [0] * 12, [0] * 12, None
    for r in rows:
        if code(r[2]) != NAGASAKI or r[1] != NAT:
            continue
        m = re.match(r"^(\d+)月$", str(r[5]))
        if m:
            k = int(m.group(1)) - 1
            inn[k], out[k] = num(r[9]), num(r[12])
        elif r[5] == "年計":
            year = (num(r[9]), num(r[12]))
    assert year and sum(inn) == year[0] and sum(out) == year[1], (year, sum(inn), sum(out))
    return {"out": out, "in": inn}


def geocode(pref: str, city: str) -> tuple[float, float]:
    q = pref + city
    p = fetch(GEOCODE.format(q=urllib.parse.quote(q)), CACHE / "gsi" / "geocode" / f"{q}.json")
    d = json.loads(p.read_text("utf-8"))
    hit = next(x for x in d if x["properties"]["title"].startswith(q))
    lon, lat = hit["geometry"]["coordinates"]
    return float(lon), float(lat)


def land_mask():
    """dem_png z7 を貼り合わせて陸地マスクを作る（標高が有効な画素＝陸）。"""
    x0, y0 = lonlat_to_px(MAP_BBOX["west"], MAP_BBOX["north"], MAP_Z)
    x1, y1 = lonlat_to_px(MAP_BBOX["east"], MAP_BBOX["south"], MAP_Z)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    nx, ny = tx1 - tx0 + 1, ty1 - ty0 + 1
    land = np.zeros((ny * 256, nx * 256), dtype=np.float32)
    for j in range(ny):
        for i in range(nx):
            tx, ty = tx0 + i, ty0 + j
            try:
                p = fetch(DEM_URL.format(z=MAP_Z, x=tx, y=ty), CACHE / "gsi" / f"dem_{MAP_Z}_{tx}_{ty}.png")
            except Exception:  # 全面海のタイルは 404
                continue
            a = np.asarray(Image.open(p).convert("RGB"), dtype=np.int64)
            v = a[..., 0] * 65536 + a[..., 1] * 256 + a[..., 2]
            land[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256] = (v != 2 ** 23).astype(np.float32)
            time.sleep(0.05)
    # 範囲の外側を切り落とす
    cx0, cy0 = int(x0) - tx0 * 256, int(y0) - ty0 * 256
    cx1, cy1 = int(np.ceil(x1)) - tx0 * 256, int(np.ceil(y1)) - ty0 * 256
    land = land[cy0:cy1, cx0:cx1]
    # R=縁をなめらかにした陸、G=にじみ用の広いぼかし、B=海岸線用（拡大しても段にならない程度にぼかす）
    sharp = ndimage.gaussian_filter(land, 0.7)
    soft = ndimage.gaussian_filter(land, 6.0)
    soft = np.clip(soft * 1.6, 0, 1)
    coast = ndimage.gaussian_filter(land, 1.6)
    img = np.stack([sharp, soft, coast], axis=-1)
    img = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
    origin = (tx0 * 256 + cx0, ty0 * 256 + cy0)
    return Image.fromarray(img, "RGB"), origin, land.shape


def main() -> None:
    ensure_dirs()
    out_dir = OUT / "migration"
    out_dir.mkdir(parents=True, exist_ok=True)

    od_out, od_in = od_table(T_OUT), od_table(T_IN)
    ages_out, ages_in = age_table(T_AGE_OUT), age_table(T_AGE_IN)
    months = month_table()

    img, (ox, oy), (h, w) = land_mask()
    img.save(out_dir / "land.png", optimize=True)

    def to_map(lon: float, lat: float) -> list[float]:
        x, y = lonlat_to_px(lon, lat, MAP_Z)
        return [round(x - ox, 2), round(y - oy, 2)]

    prefs = []
    origin = None
    for idx, (pref, city) in enumerate(CAPITALS, start=1):
        lon, lat = geocode(pref, city)
        if pref == "長崎県":
            origin = {"name": pref, "capital": city, "lon": lon, "lat": lat, "xy": to_map(lon, lat)}
            continue
        o, i = od_out.get(pref), od_in.get(pref)
        assert o is not None and i is not None, pref
        prefs.append({
            "code": f"{idx:02d}",
            "name": pref,
            "capital": city.replace("西新宿二丁目", ""),
            "lon": lon, "lat": lat, "xy": to_map(lon, lat),
            "out": o["総数"], "in": i["総数"],
            "out15to29": o["15歳～19歳"] + o["20歳～24歳"] + o["25歳～29歳"],
        })

    tot_out = sum(p["out"] for p in prefs)
    tot_in = sum(p["in"] for p in prefs)
    assert tot_out == sum(months["out"]) and tot_in == sum(months["in"])
    # 年齢各歳の合計は総数と 1 人ずれる（表 9-2 の 0〜14・15〜64・65 歳以上の合計も同じ値。年齢不詳の扱いと推測）
    age_gap = {"out": tot_out - sum(ages_out), "in": tot_in - sum(ages_in)}
    assert all(0 <= v <= 5 for v in age_gap.values()), age_gap

    data = {
        "year": 2025,
        "scope": "移動者（日本人移動者＋外国人移動者）。長崎県と他の都道府県の間の移動のみ（県内移動・国外との移動は含まない）",
        "total": {"out": tot_out, "in": tot_in},
        "origin": origin,
        "prefs": sorted(prefs, key=lambda p: -p["out"]),
        "ages": {"out": ages_out, "in": ages_in, "note": "0歳〜89歳と90歳以上の91区分", "gapToTotal": age_gap},
        "months": months,
        "map": {"file": "land.png", "z": MAP_Z, "width": w, "height": h, "originPx": [ox, oy], "bbox": MAP_BBOX},
        "sources": [
            {"title": "住民基本台帳人口移動報告 2025年（令和7年）結果 表7-1・8-1・8-2・9-1・9-2",
             "publisher": "総務省統計局（e-Stat）", "url": "https://www.e-stat.go.jp/stat-search/files?toukei=00200523&tstat=000000070001", "official": True},
            {"title": "地理院タイル（標高タイル dem_png）", "publisher": "国土地理院",
             "url": "https://maps.gsi.go.jp/development/ichiran.html", "official": True},
            {"title": "住所検索API（都道府県庁所在地の代表点）", "publisher": "国土地理院",
             "url": "https://msearch.gsi.go.jp/address-search/AddressSearch", "official": True},
        ],
    }
    (out_dir / "migration.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), "utf-8")
    top = ", ".join(f"{p['name']} {p['out']}" for p in data["prefs"][:6])
    print(f"out {tot_out} / in {tot_in} / land {w}x{h} / {top}")


if __name__ == "__main__":
    main()
