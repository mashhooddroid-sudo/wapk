"""Builds pipeline/cities.json: every city that gets its own page (/weather/<slug>), with its height and
approximate monthly climate averages.

Climate: NASA POWER daily data (MERRA-2 reanalysis, about 50 km cells; free, no key;
https://power.larc.nasa.gov/), January 2001 to December 2025, averaged by month here. A cell's ground can be
far above or below the city, so temperatures are moved from the cell's height to the city's at 6.5 °C per km.
Height: AWS Terrain Tiles (terrarium, zoom 12), the same open data as elevation.bin.

Run from the repo root:  python pipeline/build_cities.py
Only needed when pipeline/city-list.json changes. deploy.ps1 turns cities.json into pages.
"""
import calendar
import io
import json
import math
import re
import time
import urllib.request
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
POWER = ('https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,PRECTOTCORR'
         '&community=AG&longitude={lon}&latitude={lat}&start=20010101&end=20251231&format=JSON')
TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
LAPSE = 6.5 / 1000
# On the coast the city's cell is mostly sea, which keeps its nights too warm in winter, and the next cell inland
# misses the sea breeze, so it is too hot in summer. Their average is close to the coast's measured normals.
INLAND = {'Karachi': (24.95, 67.4), 'Hub': (25.3, 66.95), 'Thatta': (24.9, 68.2), 'Badin': (24.9, 69.0),
          'Gwadar': (25.45, 62.32), 'Pasni': (25.6, 63.47)}


def get(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'weatherpk-build'}), timeout=120) as response:
                return response.read()
        except Exception:
            if attempt == 3:
                raise
            time.sleep(5 * (attempt + 1))


def height(lat, lon, zoom=12):
    n = 2 ** zoom
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    tile = Image.open(io.BytesIO(get(TILE_URL.format(z=zoom, x=int(x), y=int(y))))).convert('RGB')
    r, g, b = tile.getpixel((int((x % 1) * 256), int((y % 1) * 256)))
    return round(r * 256 + g + b / 256 - 32768)


def slug(name):
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')


def climate(lat, lon, ground):
    data = json.loads(get(POWER.format(lat=lat, lon=lon)))
    cell = data['geometry']['coordinates'][2]
    shift = (cell - ground) * LAPSE
    p = data['properties']['parameter']
    months = [{'hi': [], 'lo': [], 'rain': []} for _ in range(12)]
    for day, high in p['T2M_MAX'].items():
        low, rain = p['T2M_MIN'][day], p['PRECTOTCORR'][day]
        if -900 in (high, low, rain):
            continue
        month = months[int(day[4:6]) - 1]
        month['hi'].append(high)
        month['lo'].append(low)
        month['rain'].append(rain)
    mean = lambda values: sum(values) / len(values)
    return [{
        'high': round(mean(m['hi']) + shift),
        'low': round(mean(m['lo']) + shift),
        'rain': round(mean(m['rain']) * calendar.monthrange(2001, index + 1)[1]),
    } for index, m in enumerate(months)]


def main():
    out = []
    for name, province, lat, lon in json.loads((HERE / 'city-list.json').read_text(encoding='utf-8')):
        ground = height(lat, lon)
        months = climate(lat, lon, ground)
        if name in INLAND:
            inland = climate(*INLAND[name], ground)
            months = [{'high': round((a['high'] + b['high']) / 2), 'low': round((a['low'] + b['low']) / 2), 'rain': a['rain']}
                      for a, b in zip(months, inland)]
        out.append({'slug': slug(name), 'name': name, 'province': province, 'lat': lat, 'lon': lon,
                    'elevation': ground, 'months': months})
        print(f"{name:18} {ground:5} m  Jan {months[0]['high']}/{months[0]['low']}  Jun {months[5]['high']}/{months[5]['low']}  "
              f"rain {sum(m['rain'] for m in months)} mm")
        time.sleep(0.5)
    (HERE / 'cities.json').write_text(json.dumps(out, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    main()
