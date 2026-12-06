"""総務省統計局「国勢調査」から長崎県の人口推移と市町村別の最新値を作る。

出力: public/data/census.json
  series      1920〜2025年の県人口・年齢3区分（5年ごと）
  municipalities  2025年の市町村別 人口・2020年人口（組替）・増減率・面積・65歳以上割合・平均年齢

出典:
  総務省統計局「国勢調査 時系列データ 第5表 年齢（3区分）別人口及び年齢別割合－全国，都道府県（大正9年～令和2年）」
  総務省統計局「令和7年国勢調査 人口等基本集計」第1-1表・第2-7表（2026年9月29日公表）
"""
from __future__ import annotations

import json
import warnings

import openpyxl

from common import CACHE, OUT, ensure_dirs, fetch

warnings.filterwarnings("ignore")
DL = "https://www.e-stat.go.jp/stat-search/file-download?statInfId={id}&fileKind=0"
TS_DA05 = "000012993808"     # 時系列 第5表
C25_T11 = "000040506423"     # 令和7年 第1-1表
C25_T27 = "000040506431"     # 令和7年 第2-7表


def num(v):
    if v in (None, "-", "…", "X", "x"):
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def main() -> None:
    ensure_dirs()
    d = CACHE / "estat"
    f5 = fetch(DL.format(id=TS_DA05), d / f"ts_{TS_DA05}.xlsx")
    f11 = fetch(DL.format(id=C25_T11), d / "census2025_1-1.xlsx")
    f27 = fetch(DL.format(id=C25_T27), d / "census2025_2-7.xlsx")

    # --- 1920〜2020 の県の推移（第5表） ---
    series = []
    ws = openpyxl.load_workbook(f5, read_only=True).worksheets[0]
    for r in ws.iter_rows(values_only=True):
        if r and isinstance(r[2], str) and r[2].startswith("42000") and isinstance(r[0], str) and r[0].endswith("年"):
            year = int(r[0].replace("年", ""))
            if any(s["year"] == year for s in series):
                continue  # 2015・2020 は不詳補完値の行が重複するため原数値（先に出る行）を採用
            total, y, w, o = (num(x) for x in r[4:8])
            series.append({"year": year, "total": total, "age0_14": y, "age15_64": w, "age65": o,
                           "r65": num(r[10])})

    # --- 令和7年 第1-1表（人口・2020組替・増減率・面積） ---
    munis: dict[str, dict] = {}
    ws = openpyxl.load_workbook(f11, read_only=True).worksheets[0]
    pref25 = None
    for r in ws.iter_rows(values_only=True):
        if not r or r[4] != "42_長崎県" or r[0] not in ("a", "1", "2", "3"):
            continue
        code = r[5]
        name = str(r[6]).split("_", 1)[1]
        rec = {"code": code, "name": name, "pop2025": num(r[7]), "pop2020": num(r[10]),
               "change": num(r[11]), "changeRate": num(r[12]), "area": num(r[14]), "density": num(r[15]),
               "households": num(r[16])}
        if code == "42000":
            pref25 = rec
        else:
            munis[code] = rec

    # --- 令和7年 第2-7表（年齢3区分・平均年齢） ---
    ws = openpyxl.load_workbook(f27, read_only=True).worksheets[0]
    for r in ws.iter_rows(values_only=True):
        if not r or r[0] != "0_国籍総数" or r[1] != "0_総数" or r[6] != "42_長崎県" or r[2] not in ("a", "1", "2", "3"):
            continue
        code = r[7]
        age = {"age0_14": num(r[32]), "age15_64": num(r[33]), "age65": num(r[34]), "age75": num(r[35]),
               "r65": num(r[40]), "meanAge": num(r[46])}
        if code == "42000":
            pref25.update(age)
        elif code in munis:
            munis[code].update(age)

    series.append({"year": 2025, "total": pref25["pop2025"], "age0_14": pref25["age0_14"],
                   "age15_64": pref25["age15_64"], "age65": pref25["age65"], "r65": pref25["r65"]})
    peak = max(series, key=lambda s: s["total"])
    out = {
        "source": [
            {"title": "国勢調査 時系列データ 第5表 年齢（3区分）別人口及び年齢別割合－全国，都道府県（大正9年～令和2年）",
             "org": "総務省統計局", "url": "https://www.e-stat.go.jp/stat-search/files?toukei=00200521&tstat=000001011777"},
            {"title": "令和7年国勢調査 人口等基本集計 第1-1表・第2-7表（2026年9月29日公表）",
             "org": "総務省統計局", "url": "https://www.e-stat.go.jp/stat-search/files?page=1&layout=datalist&lid=000001491012"},
        ],
        "series": series,
        "peak": {"year": peak["year"], "total": peak["total"]},
        "prefecture2025": pref25,
        "municipalities": sorted(munis.values(), key=lambda m: -(m["pop2025"] or 0)),
    }
    (OUT / "census.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print("series", [(s["year"], s["total"], round(s["r65"] or 0, 1)) for s in series])
    print("peak", out["peak"], "2025", pref25["pop2025"], pref25.get("r65"), pref25.get("meanAge"))
    print("munis", len(munis))


if __name__ == "__main__":
    main()
