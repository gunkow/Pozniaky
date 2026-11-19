#!/usr/bin/env python3
"""Build the playable district from cached or downloaded OpenStreetMap extracts."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
EXTRACTS = {
    'p1': '30.61,50.401,30.639,50.419',
    'west': '30.59,50.391,30.61,50.429',
    'east': '30.639,50.396,30.661,50.429',
    'north': '30.61,50.419,30.639,50.429',
    'south': '30.61,50.39,30.639,50.401',
}
ORIGIN = {'lon': 30.625, 'lat': 50.410}
# The central waterfront follows the planning outline. The landward edges reach
# into Berezniaky, Kharkivskyi Masyv and southern Osokorky within the extracts.
PLAYABLE_BOUNDARY = [
    (30.5925, 50.4200), (30.593279589586736, 50.417619308922056),
    (30.596423494689965, 50.41246096009457), (30.600067566514166, 50.407325537261876),
    (30.60381881692143, 50.40817379906906), (30.608856210325467, 50.40652312744427),
    (30.609070567491596, 50.40588119959018), (30.611214139152892, 50.405170493751726),
    (30.61339343700854, 50.40432223194454), (30.614072234701283, 50.403382266158204),
    (30.613357710814185, 50.40315300621031), (30.607462888745626, 50.40413882398623),
    (30.60442616222546, 50.404299305949756), (30.59899578068352, 50.405606087652714),
    (30.598424161573842, 50.40333641416862), (30.59863851873997, 50.40189207649693),
    (30.599531673598843, 50.400952110710584), (30.604283257448042, 50.3996911809972),
    (30.608570400770628, 50.39893462316917), (30.61178575826257, 50.39755906348184),
    (30.612928996481926, 50.39636691175283), (30.612607460732733, 50.395977169841416),
    (30.609213472269015, 50.3958166878779), (30.607248531579497, 50.39657324570592),
    (30.60624819813756, 50.39751321149227), (30.597995447241583, 50.399622403012835),
    (30.5960, 50.3943), (30.5957, 50.3914), (30.6384, 50.3914), (30.6458, 50.3968),
    (30.6524, 50.3968), (30.6568, 50.4028), (30.6602, 50.4055), (30.6602, 50.4278),
    (30.6000, 50.4280), (30.5950, 50.4259),
]


def inside(p, ring):
    x, y = p
    result = False
    for a, b in zip(ring, ring[1:] + ring[:1]):
        if (a[1] > y) != (b[1] > y) and x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:
            result = not result
    return result


def number(s):
    try:
        return float(s.replace(',', '.').split(';')[0].strip().removesuffix(' m'))
    except (ValueError, AttributeError):
        return None


def rings(parts):
    parts = [p[:] for p in parts if len(p) >= 2]
    result = []
    while parts:
        ring = parts.pop()
        while ring[0] != ring[-1]:
            for i, part in enumerate(parts):
                if part[0] == ring[-1]: ring.extend(part[1:])
                elif part[-1] == ring[-1]: ring.extend(part[-2::-1])
                elif part[-1] == ring[0]: ring = part[:-1] + ring
                elif part[0] == ring[0]: ring = part[:0:-1] + ring
                else: continue
                parts.pop(i)
                break
            else: break
        if len(ring) >= 4 and ring[0] == ring[-1]: result.append(ring[:-1])
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path('/tmp/poz-planning-research'))
    parser.add_argument('--output', type=Path, default=ROOT / 'public/data/poz.json')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    nodes, ways, relations, sources = {}, {}, {}, []
    for name, bbox in EXTRACTS.items():
        path = args.cache / f'{name}-osm.xml'
        url = f'https://api.openstreetmap.org/api/0.6/map?bbox={bbox}'
        if not path.exists():
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'PozCityImporter/1.0 (local game)'}), timeout=90) as response:
                    content = response.read()
                ET.fromstring(content)  # Never cache an error page or incomplete XML.
                path.write_bytes(content)
            except Exception as exc:
                raise SystemExit(f'Could not download {url}: {exc}') from exc
        content = path.read_bytes()
        sources.append({'url': url, 'sha256': hashlib.sha256(content).hexdigest()})
        try:
            root = ET.fromstring(content)
        except ET.ParseError as exc:
            raise SystemExit(f'Invalid cached extract {path}: {exc}') from exc
        for e in root:
            if e.tag not in ('node', 'way', 'relation'): continue
            tags = {t.get('k'): t.get('v') for t in e.findall('tag')}
            if e.tag == 'node': nodes[e.get('id')] = ([float(e.get('lon')), float(e.get('lat'))], tags)
            elif e.tag == 'way': ways[e.get('id')] = ([n.get('ref') for n in e.findall('nd')], tags)
            else: relations[e.get('id')] = ([(m.get('ref'), m.get('role')) for m in e.findall('member') if m.get('type') == 'way'], tags)
    zones = json.loads((ROOT / 'docs/planning/zones.geojson').read_text())['features']
    original, p1 = [f['geometry']['coordinates'][0] for f in zones]
    def coords(ids): return [nodes[n][0] for n in ids if n in nodes]
    def center(ps): return [(min(p[i] for p in ps)+max(p[i] for p in ps))/2 for i in (0, 1)]
    def metric(p): return [round((p[0]-ORIGIN['lon'])*111320*math.cos(math.radians(ORIGIN['lat'])), 2), round((ORIGIN['lat']-p[1])*111320, 2)]
    def classify(t):
        if t.get('building') not in (None, 'no'): return 'buildings'
        if t.get('natural') == 'water' or t.get('waterway') == 'riverbank' or t.get('landuse') in ('reservoir', 'basin'): return 'water'
        if t.get('leisure') in ('park', 'garden', 'playground') or t.get('landuse') in ('grass', 'recreation_ground', 'village_green', 'forest') or t.get('natural') in ('wood', 'grassland'): return 'green'
        return None
    feature_kinds = ('buildings', 'roads', 'paths', 'water', 'green', 'trees')
    out = {
        'origin': ORIGIN,
        'attribution': '© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)',
        'sources': sources,
        'boundary': [metric(p) for p in [*PLAYABLE_BOUNDARY, PLAYABLE_BOUNDARY[0]]],
        'priorityBoundary': [metric(p) for p in p1],
        **{kind: [] for kind in feature_kinds},
    }
    extension = {kind: [] for kind in feature_kinds if kind != 'trees'}
    used = set()
    def polygon(kind, osm_id, outer, holes, tags, in_original=True):
        if len(outer) < 3: return
        midpoint = center(outer)
        if not inside(midpoint, PLAYABLE_BOUNDARY): return
        entry = {'id': osm_id, 'points': [metric(p) for p in outer], 'holes': [[metric(p) for p in h] for h in holes], 'name': tags.get('name')}
        if kind == 'buildings':
            height, levels = number(tags.get('height')), number(tags.get('building:levels'))
            default = 9 if tags.get('building') == 'apartments' else 3 if tags.get('building') in ('school', 'commercial', 'industrial') else 1
            entry.update(height=height if height and height > 0 else (levels if levels and levels > 0 else default)*3.1, heightSource='height' if height and height > 0 else 'levels' if levels and levels > 0 else 'assumed', levels=levels or default, priority=1 if inside(midpoint, p1) else 2, address=' '.join(filter(None, [tags.get('addr:street'), tags.get('addr:housenumber')])) or None, building=tags.get('building'))
        target = out if in_original and inside(midpoint, original) else extension
        target[kind].append(entry)
    for rid, (members, tags) in relations.items():
        kind = classify(tags)
        if not kind or tags.get('type') not in ('multipolygon', 'building'): continue
        outer = rings([coords(ways[r][0]) for r, role in members if r in ways and role in ('outer', '')])
        inner = rings([coords(ways[r][0]) for r, role in members if r in ways and role == 'inner'])
        for index, ring in enumerate(outer): polygon(kind, f'relation/{rid}/{index}', ring, [h for h in inner if inside(h[0], ring)], tags)
        if outer: used.update(r for r, role in members if role in ('outer', '') and r in ways)
    road_width = {'motorway': 18, 'trunk': 15, 'primary': 13, 'secondary': 11, 'tertiary': 9, 'residential': 7, 'unclassified': 7, 'service': 4, 'living_street': 5}
    for wid, (ids, tags) in ways.items():
        ps = coords(ids)
        if len(ps) < 2 or not any(inside(p, PLAYABLE_BOUNDARY) for p in ps): continue
        in_original = any(inside(p, original) for p in ps)
        kind = classify(tags)
        if kind and wid not in used and len(ps) >= 4 and ids[0] == ids[-1]: polygon(kind, f'way/{wid}', ps[:-1], [], tags, in_original)
        target = out if in_original else extension
        highway = tags.get('highway', '')
        if highway in road_width or highway.endswith('_link'):
            width = number(tags.get('width')) or road_width.get(highway.removesuffix('_link'), 7)
            target['roads'].append({'points': [metric(p) for p in ps], 'width': width, 'name': tags.get('name'), 'type': highway})
        elif highway in ('footway', 'path', 'pedestrian', 'cycleway', 'steps'):
            target['paths'].append({'points': [metric(p) for p in ps]})
    # Preserve the original ordering used for procedural facade palettes and scenery.
    for kind, entries in extension.items():
        out[kind].extend(entries)
    for p, tags in nodes.values():
        if tags.get('natural') == 'tree' and inside(p, p1): out['trees'].append(metric(p))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
    print('Imported:', ', '.join(f'{kind}={len(out[kind])}' for kind in feature_kinds))

if __name__ == '__main__': main()
