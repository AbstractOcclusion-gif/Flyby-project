#!/bin/bash
# Bakes every file of an inland place from open data (IGN, RPG, Enedis).
#   PLACE=<id> scripts/bake-place.sh <cache folder> [step ...]
# Before: places/<id>/survey.json. Before the last two steps, which read the
# page's own code: places/<id>/place.js, with the building count printed by
# the buildings step. Needs Python with numpy, numba, scipy, pillow, rasterio, shapely
# and pyproj, and TerraSketch on PYTHONPATH. About 1.5 GB of downloads stay in
# the cache, so a second run is quick.
set -euo pipefail
: "${PLACE:?Set PLACE to a folder of bench/demo-flyby/places}"
repo=$(cd "$(dirname "$0")/.." && pwd)
data=$repo/bench/demo-flyby/places/$PLACE
[ -f "$data/survey.json" ] || { echo "Missing $data/survey.json"; exit 1; }
cache=${1:?Give a cache folder outside the repository}
shift
mkdir -p "$cache"
export PYTHONPATH=$repo/scripts:${PYTHONPATH:-} PYTHONDONTWRITEBYTECODE=1
# Collioure's hand-made evidence has no counterpart here: empty stand-ins.
for file in landmarks.json insets.json insets.webp rows.json lone-plants.gz bare-ground.gz; do
  [ -f "$data/$file" ] || cp "$repo/bench/demo-flyby/places/lacabarede/$file" "$data/"
done
steps=("$@")
[ ${#steps[@]} -gt 0 ] || steps=(terrain ground networks utilities buildings boundaries cover relief streams materials trees colours streets glow)
for step in "${steps[@]}"; do
  echo "== $step $(date +%T)"
  case $step in
    terrain) (cd "$cache" && python3 "$repo/scripts/bake-flyby.py") ;;
    # The streams settle in the LiDAR ground that the relief is made of.
    ground) (cd "$cache" && python3 -c "import importlib; importlib.import_module('bake-flyby-relief').sample_mnt()") ;;
    streets | glow) (cd "$repo" && node --import ./tests/place-hook.mjs "scripts/bake-flyby-$step.mjs") ;;
    *) (cd "$cache" && python3 "$repo/scripts/bake-flyby-$step.py") ;;
  esac
done
echo "== done $(date +%T)"
