#!/usr/bin/env bash
# One-command HTS data refresh.
#   scripts/refresh-data.sh              # rebuild from files already in data/raw
#   scripts/refresh-data.sh --download   # discover latest USITC revision, download, rebuild
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${1:-}" == "--download" ]]; then
  python3 scripts/build_data.py --download
else
  python3 scripts/build_data.py
fi
