"""Builds stations-worker/regions.json: named provinces/states near Pakistan, for the station list's filters.

Source: Natural Earth 1:10m admin-1 states and provinces (public domain):
  https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
FATA is folded into Khyber Pakhtunkhwa (merged in 2018). Jammu & Kashmir and Ladakh are grouped on their own.
Rings are simplified to about 1 km and stored as flat [lon, lat, lon, lat, ...] lists.

Usage: python build_regions.py path/to/ne_10m_admin_1_states_provinces.geojson
"""
import json
import sys
from pathlib import Path

NAMES = {'Federally Administered Tribal Areas': 'Khyber Pakhtunkhwa', 'Islamabad Capital Territory': 'Islamabad',
         'Jammu and Kashmir': 'Jammu & Kashmir'}
COUNTRIES = {'IND': 'India', 'AFG': 'Afghanistan', 'IRN': 'Iran', 'CHN': 'China', 'NPL': 'Nepal'}


def country(props):
    if props['adm0_a3'] == 'PAK':
        return 'Pakistan'
    if props['name_en'] in ('Jammu and Kashmir', 'Ladakh'):
        return 'Jammu & Kashmir'
    return COUNTRIES.get(props['adm0_a3'])


def simplify(points, tolerance):
    """Douglas–Peucker, iterative."""
    if len(points) < 4:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        (x1, y1), (x2, y2) = points[start], points[end]
        dx, dy = x2 - x1, y2 - y1
        length = (dx * dx + dy * dy) ** 0.5
        best, index = 0.0, None
        for i in range(start + 1, end):
            x, y = points[i]
            distance = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / length if length else ((x - x1) ** 2 + (y - y1) ** 2) ** 0.5
            if distance > best:
                best, index = distance, i
        if index is not None and best > tolerance:
            keep[index] = True
            stack += [(start, index), (index, end)]
    return [point for point, kept in zip(points, keep) if kept]


def main(source):
    data = json.loads(Path(source).read_text(encoding='utf-8'))
    regions = []
    for feature in data['features']:
        props = feature['properties']
        group = country(props)
        if not group:
            continue
        geometry = feature['geometry']
        polygons = geometry['coordinates'] if geometry['type'] == 'MultiPolygon' else [geometry['coordinates']]
        rings = []
        for polygon in polygons:
            ring = polygon[0]
            xs = [p[0] for p in ring]
            ys = [p[1] for p in ring]
            if max(xs) < 58 or min(xs) > 82 or max(ys) < 20 or min(ys) > 39:
                continue
            simple = simplify(ring, 0.01)
            if len(simple) >= 4:
                rings.append([value for p in simple for value in (round(p[0], 3), round(p[1], 3))])
        if rings:
            regions.append({'name': NAMES.get(props['name_en'], props['name_en']), 'country': group, 'rings': rings})
    out = Path(__file__).resolve().parent.parent / 'stations-worker' / 'regions.json'
    out.write_text(json.dumps(regions, separators=(',', ':')), encoding='utf-8')
    print(f'{len(regions)} regions -> {out}')
    # The station temperature layer is clipped to where the stations are: Pakistan, Jammu & Kashmir, Ladakh and
    # East Punjab. Coarser rings (about 2 km) as [lat, lon, ...] for the browser.
    area = []
    for region in regions:
        if region['country'] in ('Pakistan', 'Jammu & Kashmir') or (region['country'] == 'India' and region['name'] == 'Punjab'):
            for ring in region['rings']:
                points = simplify([(ring[i], ring[i + 1]) for i in range(0, len(ring), 2)], 0.02)
                area.append([value for lon, lat in points for value in (round(lat, 2), round(lon, 2))])
    clip = Path(__file__).resolve().parent.parent / 'station-area.json'
    clip.write_text(json.dumps(area, separators=(',', ':')), encoding='utf-8')
    print(f'{len(area)} rings -> {clip}')


if __name__ == '__main__':
    main(sys.argv[1])
