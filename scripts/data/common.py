"""データ加工スクリプト共通の設定とユーティリティ。

すべての座標は Web メルカトル（ズームレベル Z）のピクセル座標を基準にする。
フロントエンドも同じ変換（src/geo/projection.ts）を使うため、ここを変えたら両方を直すこと。
"""
from __future__ import annotations

import math
import os
import pathlib
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache"            # 生データ（git 管理外）
OUT = ROOT / "public" / "data"     # アプリが読む加工済みデータ

# 長崎県全域（男女群島を除く）を覆う範囲
BBOX = dict(west=128.35, east=130.45, south=32.45, north=34.75)
Z = 10  # 地形タイルのズームレベル（1px ≒ 127m @ 北緯33.6度）

UA = "Mozilla/5.0 (data-nagasaki build script)"


def lonlat_to_px(lon: float, lat: float, z: int = Z) -> tuple[float, float]:
    n = 256 * 2 ** z
    x = (lon + 180.0) / 360.0 * n
    s = math.sin(math.radians(lat))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
    return x, y


def grid_origin() -> tuple[int, int, int, int]:
    """BBOX を覆うピクセル範囲 (x0, y0, width, height)。タイル境界に揃える。"""
    x0, y0 = lonlat_to_px(BBOX["west"], BBOX["north"])
    x1, y1 = lonlat_to_px(BBOX["east"], BBOX["south"])
    tx0, ty0 = int(x0 // 256), int(y0 // 256)
    tx1, ty1 = int(x1 // 256), int(y1 // 256)
    return tx0 * 256, ty0 * 256, (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256


def meters_per_px(lat: float = 33.6, z: int = Z) -> float:
    return 156543.03392 * math.cos(math.radians(lat)) / 2 ** z


def fetch(url: str, dest: pathlib.Path, retries: int = 4) -> pathlib.Path:
    """URL をキャッシュ付きでダウンロードする。"""
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            dest.write_bytes(data)
            return dest
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise
            time.sleep(2 ** i)
        except Exception:
            time.sleep(2 ** i)
    raise RuntimeError(f"download failed: {url}")


def ensure_dirs() -> None:
    CACHE.mkdir(exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)


os.environ.setdefault("PYTHONHASHSEED", "0")
