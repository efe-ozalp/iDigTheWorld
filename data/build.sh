#!/bin/sh
# Downloads the open data and fills the local content database with every populated
# place on Earth. Needs about 3 GB of disk and 10 minutes; nothing is installed.
#
#   npm run db:full                    everything, into .data (git-ignored)
#   data/build.sh <work> outlines      also cuts data/world and server/places/coast.json again,
#                                      which is only needed when Natural Earth changes
set -e
here=$(cd "$(dirname "$0")" && pwd)
work=${1:-$here/../.data}
mkdir -p "$work/geonames" "$work/dumps" "$work/ne" "$work/dl"
work=$(cd "$work" && pwd)

# Leaves a file that is already there alone, and carries on with half a one.
get() { [ -f "$2" ] || { curl -fL --retry 5 -C - -A 'iDigTheWorld/1.0' -o "$2.part" "$1" && mv "$2.part" "$2"; }; }

G=https://download.geonames.org/export/dump
for name in allCountries alternateNamesV2; do
  get "$G/$name.zip" "$work/dl/$name.zip"
  [ -f "$work/geonames/$name.txt" ] || unzip -qo "$work/dl/$name.zip" "$name.txt" -d "$work/geonames"
done
for name in admin1CodesASCII countryInfo; do get "$G/$name.txt" "$work/geonames/$name.txt"; done

W=https://dumps.wikimedia.org
get "$W/enwiki/latest/enwiki-latest-page_props.sql.gz" "$work/dumps/enwiki.sql.gz"
get "$W/enwikivoyage/latest/enwikivoyage-latest-page_props.sql.gz" "$work/dumps/voyage.sql.gz"

[ -f "$work/gazetteer.sqlite" ] || python3 "$here/gazetteer.py" "$work"

if [ "$2" = outlines ]; then
  for name in admin_0_map_units admin_1_states_provinces coastline geography_marine_polys lakes; do
    case $name in admin*) kind=cultural ;; *) kind=physical ;; esac
    get "https://naciscdn.org/naturalearth/10m/$kind/ne_10m_$name.zip" "$work/dl/ne_10m_$name.zip"
    unzip -qo "$work/dl/ne_10m_$name.zip" -d "$work/ne/ne_10m_$name"
  done
  python3 "$here/outlines.py" "$work" "$here/world"
  python3 "$here/countries.py" "$work" "$here/../server/places/countries.ts"
  python3 "$here/coast.py" "$work" "$here/../server/places/coast.json"
  python3 "$here/sample.py" "$work"
fi

node "$here/load.mjs" --full "$work"
