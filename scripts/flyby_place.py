"""Which place the Flyby bakes work on: Collioure, or the one named by the PLACE variable.

Every place uses the same grid. The origin is a round Lambert-93 kilometre, the
detailed square is 8 km wide and centred 1 km south of it, the region 32 km.
A new place is a folder in bench/demo-flyby/places with a survey.json.
"""
import json
import os
from pathlib import Path

DEMO = Path(__file__).resolve().parents[1] / 'bench/demo-flyby'
ID = os.environ.get('PLACE')
ASSETS = DEMO / 'places' / ID if ID else DEMO / 'assets'
_survey = json.loads((ASSETS / 'survey.json').read_text()) if ID else {}

COAST = not ID
EAST, NORTH = _survey.get('origin', (707000, 6159000))
SQUARE = 8000
WEST, TOP = EAST - SQUARE // 2, NORTH + 3000  # north-west corner of the detailed square
BOTTOM = TOP - SQUARE
# Historic centre: x, z and radius in flight metres. Its large buildings are drawn by landmarks.js.
TOWN = (0, 450, 940) if COAST else (0, 0, 0)
# Centre of the 1.6 km square with the sharper photo, on the 800 m grid of the colour bake.
CLOSE_UP = _survey.get('closeUp', (0, 800))
# sRGB pairs of render and joinery for a place without a colour chart of its own.
PAINTS = _survey.get('paints')
# Cells of 1.5 m between the origin and the north edge of the fine relief.
RELIEF_ROWS = _survey.get('reliefRows', 667)
# Queries that stay under the 5000 records of one WFS reply.
DISTRICTS = {
    'collioure': (705000, 6157400, 708100, 6159800),
    'port': (708100, 6155000, 710900, 6159800),
    'west': (703000, 6154500, 705000, 6162000),
    'south': (705000, 6154000, 708100, 6157400),
    'north': (705000, 6159800, 708100, 6162000),
} if COAST else {
    f'part{i}{j}': (WEST + i * 4000, BOTTOM + j * 4000, WEST + (i + 1) * 4000, BOTTOM + (j + 1) * 4000)
    for i in range(2) for j in range(2)
}
