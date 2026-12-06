"""国土地理院の地理院タイル（標高タイル DEM10B・全国最新写真）から 3D 地形用のデータを作る。

出力（public/data/terrain/）:
  height.png  標高を 16bit で埋め込んだ RGB 画像。R=上位8bit, G=下位8bit, B=陸(255)/海(0)
              標高[m] = (R*256 + G) / 10 - 20
  photo.jpg   陸部の航空写真（海は最寄りの陸の色で塗りつぶし、縁のにじみを防ぐ）
  coast.png   海岸からの符号付き距離（128=海岸線、>128 海側、<128 陸側）
  meta.json   座標系とメタデータ

出典: 国土地理院「地理院タイル（標高タイル・全国最新写真（シームレス））」を加工して作成
"""
from __future__ import annotations

import io
import json

import numpy as np
from PIL import Image
from scipy import ndimage

from common import BBOX, CACHE, OUT, Z, ensure_dirs, fetch, grid_origin, meters_per_px

DEM_URL = "https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png"
PHOTO_URL = "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"


def decode_dem(img: Image.Image) -> np.ndarray:
    a = np.asarray(img.convert("RGB"), dtype=np.int64)
    v = a[..., 0] * 65536 + a[..., 1] * 256 + a[..., 2]
    h = np.where(v < 2 ** 23, v, v - 2 ** 24).astype(np.float64) * 0.01
    h[v == 2 ** 23] = np.nan  # 無効値（海など）
    return h


def main() -> None:
    ensure_dirs()
    out = OUT / "terrain"
    out.mkdir(parents=True, exist_ok=True)
    x0, y0, w, h = grid_origin()
    tx0, ty0 = x0 // 256, y0 // 256
    nx, ny = w // 256, h // 256
    print(f"tiles z{Z}: x {tx0}..{tx0+nx-1}, y {ty0}..{ty0+ny-1} -> {w}x{h}px")

    height = np.full((h, w), np.nan)
    photo = np.zeros((h, w, 3), dtype=np.uint8)
    for j in range(ny):
        for i in range(nx):
            tx, ty = tx0 + i, ty0 + j
            sl = (slice(j * 256, (j + 1) * 256), slice(i * 256, (i + 1) * 256))
            try:
                p = fetch(DEM_URL.format(z=Z, x=tx, y=ty), CACHE / "gsi" / f"dem_{Z}_{tx}_{ty}.png")
                height[sl] = decode_dem(Image.open(p))
            except Exception as e:  # 全面海のタイルは 404
                print("dem skip", tx, ty, e)
            try:
                p = fetch(PHOTO_URL.format(z=Z, x=tx, y=ty), CACHE / "gsi" / f"photo_{Z}_{tx}_{ty}.jpg")
                photo[sl] = np.asarray(Image.open(p).convert("RGB"))
            except Exception as e:
                print("photo skip", tx, ty, e)

    land = ~np.isnan(height)
    # 1px だけの孤立した無効値（ため池など）は周囲の陸で埋める
    holes = ndimage.binary_fill_holes(land) & ~land
    small = ndimage.binary_opening(holes, iterations=1)
    fill = holes & ~small
    if fill.any():
        idx = ndimage.distance_transform_edt(~land, return_distances=False, return_indices=True)
        height[fill] = height[idx[0][fill], idx[1][fill]]
        land = ~np.isnan(height)

    hv = np.nan_to_num(height, nan=0.0)
    enc = np.clip(np.round((hv + 20.0) * 10.0), 0, 65535).astype(np.uint16)
    enc[~land] = 0
    rgb = np.stack([(enc >> 8).astype(np.uint8), (enc & 255).astype(np.uint8), np.where(land, 255, 0).astype(np.uint8)], -1)
    Image.fromarray(rgb, "RGB").save(out / "height.png", optimize=True)

    # 海の画素を最寄りの陸の色で埋める（テクスチャ補間で海岸が黒ずむのを防ぐ）
    d_sea, idx = ndimage.distance_transform_edt(~land, return_indices=True)
    filled = photo[idx[0], idx[1]]
    Image.fromarray(filled, "RGB").save(out / "photo.jpg", quality=84, optimize=True, progressive=True)
    small_photo = Image.fromarray(filled, "RGB").resize((w // 2, h // 2), Image.LANCZOS)
    small_photo.save(out / "photo_half.jpg", quality=82, optimize=True, progressive=True)

    d_land = ndimage.distance_transform_edt(land)
    sea_v = 127.0 * np.sqrt(np.clip(d_sea / 90.0, 0, 1))      # 海側: 最大 約11km
    land_v = 127.0 * np.clip(d_land / 24.0, 0, 1)              # 陸側: 最大 約3km
    coast = np.where(land, 128 - land_v, 128 + sea_v)
    coast_img = Image.fromarray(np.clip(coast, 0, 255).astype(np.uint8), "L").resize((w // 2, h // 2), Image.BILINEAR)
    coast_img.save(out / "coast.png", optimize=True)

    meta = {
        "source": "国土地理院 地理院タイル（標高タイル DEM10B／全国最新写真（シームレス））を加工して作成",
        "zoom": Z,
        "originPx": [x0, y0],
        "size": [w, h],
        "metersPerPx": meters_per_px(),
        "bbox": BBOX,
        "heightEncoding": "m = (R*256+G)/10 - 20, B=255 land",
        "maxElevation": float(np.nanmax(height)),
        "landPixels": int(land.sum()),
    }
    (out / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False))


if __name__ == "__main__":
    main()
