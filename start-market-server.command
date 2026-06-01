#!/bin/zsh
cd "$(dirname "$0")"

echo "Starting Market Radar data server..."
echo "URL: http://127.0.0.1:8787"
echo ""
echo "Keep this Terminal window open while using the mini program."
echo "Press Control-C to stop."
echo ""

node server/index.js
