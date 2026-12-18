"""Builds elevation.bin for the map's station temperature layer: ground height on a 0.1° grid.

Grid: south 23.0 to north 37.5, west 60.5 to east 79.5 (Pakistan, Kashmir and Ladakh), rows from north to south.
Each cell is an unsigned 16-bit little-endian height in metres (sea and below sea level are 0).

Heights come from the open Terrain Tiles on AWS (Mapzen's merge of SRTM, GMTED and other public elevation
data; https://registry.opendata.aws/terrain-tiles/), zoom 7 "terrarium" PNGs, where
height = R * 256 + G + B / 256 - 32768. Each grid cell averages the tile pixels around it. Run once.

Usage: python build_elevation.py   (needs Pillow)
"""
import io
import math
import struct
import urllib.request
from pathlib import Path

from PIL import Image

SOUTH, NORTH, WEST, EAST, STEP = 23.0, 37.5, 60.5, 79.5, 0.1
ROWS = round((NORTH - SOUTH) / STEP) + 1
COLS = round((EAST - WEST) / STEP) + 1
ZOOM = 7
TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'


def tile_xy(lat, lon, zoom):
    n = 2 ** zoom
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def main():
    n = 2 ** ZOOM
    x0, y0 = tile_xy(NORTH, WEST, ZOOM)
    x1, y1 = tile_xy(SOUTH, EAST, ZOOM)
    tiles = {}
    for tx in range(int(x0), int(x1) + 1):
        for ty in range(int(y0), int(y1) + 1):
            url = TILE_URL.format(z=ZOOM, x=tx, y=ty)
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'weather-map-builder'}), timeout=60) as reply:
                tiles[(tx, ty)] = Image.open(io.BytesIO(reply.read())).convert('RGB').load()
    print(f'{len(tiles)} tiles downloaded')

    def height(px, py):
        tx, ty = int(px // 256) % n, int(py // 256)
        r, g, b = tiles[(tx, ty)][int(px % 256), int(py % 256)]
        return r * 256 + g + b / 256 - 32768

    out = []
    for row in range(ROWS):
        lat = NORTH - row * STEP
        for col in range(COLS):
            lon = WEST + col * STEP
            # Average a 5×5 patch around the point (about 4 km across at zoom 7).
            x, y = tile_xy(lat, lon, ZOOM)
            values = [height(x * 256 + dx, y * 256 + dy) for dx in range(-2, 3) for dy in range(-2, 3)]
            out.append(max(0, min(65535, round(sum(values) / len(values)))))
    data = struct.pack(f'<{len(out)}H', *out)
    path = Path(__file__).resolve().parent.parent / 'elevation.bin'
    path.write_bytes(data)
    print(f'{ROWS}x{COLS} grid, {len(data)} bytes -> {path}')


if __name__ == '__main__':
    main()
