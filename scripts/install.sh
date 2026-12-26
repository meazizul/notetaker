#!/bin/bash
# Checks what Take Your Notes needs, then builds the dashboard and the recorder app.
# Usage: scripts/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."

MODEL="$HOME/.cache/whisper-cpp/ggml-large-v3-turbo.bin"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin"
missing=()

# True when version $1 is at least version $2 (numbers separated by dots).
at_least() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -t. -k1,1n -k2,2n -k3,3n | head -n1)" = "$2" ]; }

echo "Checking what Take Your Notes needs..."

macos="$(sw_vers -productVersion 2>/dev/null || echo 0)"
if at_least "$macos" 14.4; then echo "  ok       macOS $macos"; else missing+=("macOS 14.4 or later (this Mac has $macos). Update macOS in System Settings."); fi

if xcode-select -p >/dev/null 2>&1 && command -v swift >/dev/null; then echo "  ok       Xcode command-line tools"; else missing+=("Xcode command-line tools. Run: xcode-select --install"); fi

node_version="$(node -p 'process.versions.node' 2>/dev/null || echo 0)"
if at_least "$node_version" 22.5; then echo "  ok       Node $node_version"; else missing+=("Node 22.5 or later. Run: brew install node"); fi

if command -v ffmpeg >/dev/null; then echo "  ok       ffmpeg"; else missing+=("ffmpeg. Run: brew install ffmpeg"); fi
if command -v whisper-cli >/dev/null; then echo "  ok       whisper.cpp"; else missing+=("whisper.cpp. Run: brew install whisper-cpp"); fi
if command -v claude >/dev/null; then echo "  ok       Claude Code"; else missing+=("Claude Code, signed in. See https://claude.com/claude-code"); fi

if [ -f "$MODEL" ]; then
  echo "  ok       speech model"
elif [ -t 0 ]; then
  read -r -p "  The speech model (1.6 GB) is not on this Mac. Download it now? [y/N] " answer
  if [[ "$answer" =~ ^[Yy] ]]; then
    mkdir -p "$(dirname "$MODEL")"
    curl -L --fail --progress-bar -o "$MODEL.part" "$MODEL_URL" && mv "$MODEL.part" "$MODEL"
    echo "  ok       speech model"
  else
    missing+=("The speech model. Run: mkdir -p \"$(dirname "$MODEL")\" && curl -L -o \"$MODEL\" $MODEL_URL")
  fi
else
  missing+=("The speech model. Run: mkdir -p \"$(dirname "$MODEL")\" && curl -L -o \"$MODEL\" $MODEL_URL")
fi

if [ "${#missing[@]}" -gt 0 ]; then
  echo
  echo "Still needed before Take Your Notes can be built:"
  for item in "${missing[@]}"; do echo "  - $item"; done
  echo
  echo "Get those, then run scripts/install.sh again."
  exit 1
fi

echo
echo "Building the dashboard..."
npm install --no-fund --no-audit
npm run build

echo
echo "Building the recorder app..."
recorder/scripts/build-app.sh

cat <<DONE

Take Your Notes is ready.

  1. Open "recorder/build/Take Your Notes.app" (or copy it to Applications first).
     A waveform icon appears in the menu bar.
  2. Allow the microphone and notifications when macOS asks. System audio is asked
     for the first time a recording starts.
  3. Choose "Test microphone and sound capture..." from the menu-bar icon.
  4. Join a call. Choose "Open dashboard" to read the report afterwards.

Nobody else in a call can tell that you are recording. Tell them.
DONE
