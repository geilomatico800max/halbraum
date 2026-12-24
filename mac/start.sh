#!/bin/bash
# Startet Halbraum auf dem Mac. Beim ersten Mal werden Python und die KI eingerichtet.
set -euo pipefail
ORT="$HOME/Halbraum/programm"
mkdir -p "$ORT"
export PATH="$HOME/.local/bin:$PATH"
if ! command -v uv >/dev/null; then
  echo "Richte Python ein ..."
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
echo "Lade die aktuelle Version ..."
curl -LsSf https://github.com/geilomatico800max/halbraum/archive/refs/heads/main.tar.gz | tar xz --strip-components=1 -C "$ORT"
cd "$ORT/mac"
echo "Starte Halbraum. Beim ersten Mal dauert das einige Minuten."
exec uv run --python 3.12 --with-requirements requirements.txt server.py
