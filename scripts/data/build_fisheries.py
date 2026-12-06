"""農林水産省「海面漁業生産統計調査」（令和6年＝2024年 確報）から長崎県の魚種別漁獲量と全国順位を作る。

出力: public/data/fisheries.json
出典: 農林水産省「令和6年漁業・養殖業生産統計 海面漁業生産統計調査
      2-2 大海区都道府県振興局別統計 魚種別漁獲量」（2026年2月27日公表, e-Stat）
"""
from __future__ import annotations

import html
import json
import re
import urllib.request
import warnings

import openpyxl
import xlrd

from common import CACHE, OUT, ensure_dirs, fetch

warnings.filterwarnings("ignore")
URL = "https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040415922&fileKind=0"
PREFS = ["北海道", "青森", "岩手", "宮城", "秋田", "山形", "福島", "茨城", "千葉", "東京", "神奈川", "新潟", "富山", "石川",
         "福井", "静岡", "愛知", "三重", "京都", "大阪", "兵庫", "和歌山", "鳥取", "島根", "岡山", "広島", "山口", "徳島",
         "香川", "愛媛", "高知", "福岡", "佐賀", "長崎", "熊本", "大分", "宮崎", "鹿児島", "沖縄"]


LIST = ("https://www.e-stat.go.jp/stat-search/files?page=1&toukei=00500216&tstat=000001015174&cycle=7"
        "&tclass1=000001015175&tclass2={t}&layout=datalist&tclass3val=0")
# 年次ごとの提供分類（e-Stat）。2016〜2024年の各年確報
YEAR_CLASSES = ["000001240977", "000001226201", "000001214760", "000001201760", "000001162470",
                "000001148733", "000001136043", "000001124915", "000001110615"]
LONG_TERM = "https://www.e-stat.go.jp/stat-search/file-download?statInfId=000031605827&fileKind=0"  # 累年 長崎(1956-2015)


def read_rows(path):
    try:
        ws = openpyxl.load_workbook(path, read_only=True).worksheets[0]
        return [list(r) for r in ws.iter_rows(values_only=True)]
    except Exception:
        sh = xlrd.open_workbook(path).sheet_by_index(0)
        return [sh.row_values(i) for i in range(sh.nrows)]


def yearly_totals() -> list[dict]:
    """1957〜2015年は累年統計、2016年以降は各年の表 2-2 から長崎県の漁獲量合計を集める。"""
    out = {}
    p = fetch(LONG_TERM, CACHE / "maff" / "lt4_nagasaki.xls")
    for r in read_rows(p):
        m = re.search(r"\((\d{4})\)", str(r[0]))
        if m and isinstance(r[1], (int, float)):
            out[int(m.group(1))] = float(r[1])
    for t in YEAR_CLASSES:
        lp = CACHE / "maff" / f"list_{t}.html"
        if not lp.exists():
            req = urllib.request.Request(LIST.format(t=t), headers={"User-Agent": "Mozilla/5.0"})
            lp.write_bytes(urllib.request.urlopen(req, timeout=60).read())
        h = lp.read_text(encoding="utf-8", errors="ignore")
        for b in h.split("stat-dataset_list-item")[1:]:
            txt = html.unescape(re.sub(r"<[^>]+>", " ", b)).replace("\xa0", " ")
            if "大海区都道府県振興局別統計" in txt and "魚種別漁獲量" in txt and "細分類" not in txt and "漁業種類・魚種別" not in txt:
                ym = re.search(r"調査年月\s*(\d{4})年", re.sub(r"\s+", " ", txt))
                fid = re.search(r"statInfId=(\d+)", b)
                if not (ym and fid):
                    continue
                year = int(ym.group(1))
                fp = fetch(f"https://www.e-stat.go.jp/stat-search/file-download?statInfId={fid.group(1)}&fileKind=0",
                           CACHE / "maff" / f"gyo{year}_2-2.xlsx")
                for r in read_rows(fp):
                    if r and isinstance(r[0], str) and r[0].strip() == "長崎" and isinstance(r[2], (int, float)):
                        out[year] = float(r[2])
                        break
                break
    return [{"year": y, "tons": out[y]} for y in sorted(out)]


def num(v):
    if isinstance(v, (int, float)):
        return float(v)
    return None  # '-'（なし）, 'x'（秘匿）, '…' など


def main() -> None:
    ensure_dirs()
    f = fetch(URL, CACHE / "maff" / "gyo2024_2-2.xlsx")
    ws = openpyxl.load_workbook(f, read_only=True).worksheets[0]
    rows = [list(r) for r in ws.iter_rows(values_only=True)]
    # 見出し（6〜8行目）を左から右へ補完して列名を作る
    hdr = rows[6:9]
    ncol = max(len(r) for r in rows)
    names = []
    last = [None, None, None]
    for c in range(ncol):
        parts = []
        for k in range(3):
            v = hdr[k][c] if c < len(hdr[k]) else None
            if v is not None:
                last[k] = str(v).replace("\n", "")
                for kk in range(k + 1, 3):
                    last[kk] = None
            parts.append(last[k])
        names.append(parts)

    def label(c):
        p = [x for x in names[c] if x]
        # 「小計」「計」は上位の分類名で呼ぶ
        if p and p[-1] in ("小計", "計") and len(p) >= 2:
            return p[-2]
        return p[-1] if p else None

    data = {}
    for r in rows:
        if r and isinstance(r[0], str) and r[0].strip() in PREFS + ["全国"]:
            data[r[0].strip()] = r
    nat = data["全国"]
    ngs = data["長崎"]
    species = []
    for c in range(2, ncol):
        lab = label(c)
        if not lab:
            continue
        v = num(ngs[c]) if c < len(ngs) else None
        n = num(nat[c]) if c < len(nat) else None
        vals = sorted(((num(data[p][c]) or 0.0, p) for p in PREFS if c < len(data[p])), reverse=True)
        rank = next((i + 1 for i, (val, p) in enumerate(vals) if p == "長崎"), None)
        species.append({"col": c, "path": [x for x in names[c] if x], "name": lab, "tons": v, "national": n,
                        "share": (v / n if v and n else None), "rank": rank if v else None,
                        "top": vals[0][1] if vals else None})
    total = species[0]
    pref_rank = sorted(((num(data[p][2]) or 0, p) for p in PREFS), reverse=True)
    out = {
        "source": {"title": "令和6年漁業・養殖業生産統計 海面漁業生産統計調査 2-2 大海区都道府県振興局別統計 魚種別漁獲量",
                   "org": "農林水産省", "published": "2026-02-27",
                   "url": "https://www.e-stat.go.jp/stat-search/files?page=1&toukei=00500216&tstat=000001015174"},
        "year": 2024,
        "totalTons": total["tons"],
        "nationalTons": total["national"],
        "prefRanking": [{"pref": p, "tons": t} for t, p in pref_rank[:10]],
        "species": species,
        "series": yearly_totals(),
    }
    (OUT / "fisheries.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print("total", total["tons"], "rank", [p for _, p in pref_rank].index("長崎") + 1, pref_rank[:4])
    print("series", [(d["year"], round(d["tons"])) for d in out["series"]])
    for s in sorted([s for s in species if s["tons"]], key=lambda s: -s["tons"])[:40]:
        print(f'{"/".join(s["path"]):30s} {s["tons"]:>9.0f}  share {s["share"] or 0:5.1%} rank {s["rank"]}  top {s["top"]}')


if __name__ == "__main__":
    main()
