#!/usr/bin/env python3
"""A sínek és a vasútállomások letöltése az OpenStreetMapből (a történelmi Magyarország területére).

Az OSM-adat az Overture Maps havi, szabadon letölthető kiadásán át jön: abban benne vannak a
felhagyott (abandoned) és használaton kívüli (disused) pályák is. Licenc: ODbL, © OpenStreetMap közreműködők.

Kell hozzá:  pip install pyarrow
Használat:   python3 osm_sinek_letoltese.py CELMAPPA [KIADAS]      (kb. 1 perc, 60 MB)
"""
import os, sys
import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq

cel = sys.argv[1]
kiadas = sys.argv[2] if len(sys.argv) > 2 else '2026-12-16.0'
kw = {}
if os.environ.get('HTTPS_PROXY'): kw['proxy_options'] = os.environ['HTTPS_PROXY']
if os.environ.get('SSL_CERT_FILE'): kw['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
S = fs.S3FileSystem(anonymous=True, region='us-west-2', **kw)
gyoker = f'overturemaps-us-west-2/release/{kiadas}/theme=%s/type=%s/'
terulet = ((pc.field('bbox', 'xmin') > 14.3) & (pc.field('bbox', 'xmax') < 27.2)
           & (pc.field('bbox', 'ymin') > 43.9) & (pc.field('bbox', 'ymax') < 50.1))
os.makedirs(cel, exist_ok=True)
for nev, tema, tipus, szuro, oszlopok in [
    ('allomasok', 'base', 'infrastructure', pc.field('class').isin(['railway_station', 'railway_halt']), ['class', 'names', 'geometry']),
    ('sinek', 'transportation', 'segment', pc.field('subtype') == 'rail', ['class', 'names', 'geometry', 'sources', 'connectors', 'rail_flags'])]:
    t = ds.dataset(gyoker % (tema, tipus), filesystem=S).to_table(columns=oszlopok, filter=terulet & szuro)
    pq.write_table(t, os.path.join(cel, nev + '.parquet'))
    print(nev, t.num_rows)
