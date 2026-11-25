#!/usr/bin/env bash
# Dev helper: relaunches the release app already shown (--show) and prints its memory footprint.
set -euo pipefail
cd "$(dirname "$0")/.."

APP=src-tauri/target/release/bundle/macos/Termati.app

pkill -f "Termati.app/Contents/MacOS/termati" || true
sleep 1
open "$APP" --args --show
sleep 4

main=$(pgrep -f "Termati.app/Contents/MacOS/termati" | head -1)
total=0
for pid in $main $(pgrep -f "com.apple.WebKit"); do
  [ "$pid" -ge "$main" ] && [ "$pid" -le $((main + 40)) ] || continue
  line=$(footprint -p "$pid" 2>/dev/null | grep -m1 "Footprint:")
  kb=$(echo "$line" | awk '{for(i=1;i<=NF;i++) if($i=="Footprint:"){v=$(i+1); u=$(i+2)}} END{ if(u=="MB") print v*1024; else if(u=="GB") print v*1048576; else print v }')
  echo "$line"
  total=$((total + ${kb%.*}))
done
echo "TOTAL: $((total / 1024)) MB"
