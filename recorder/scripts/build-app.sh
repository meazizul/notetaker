#!/bin/bash
# Builds "Notetaker Recorder.app" from the Swift package.
# Usage: recorder/scripts/build-app.sh [output-dir]   (default: recorder/build)
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
OUT="${1:-$HERE/build}"
APP="$OUT/Notetaker Recorder.app"
NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "node was not found on PATH" >&2; exit 1; }

cd "$HERE"
swift build -c release
BIN="$(swift build -c release --show-bin-path)/NotetakerRecorder"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp "$BIN" "$APP/Contents/MacOS/NotetakerRecorder"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Notetaker Recorder</string>
  <key>CFBundleDisplayName</key><string>Notetaker Recorder</string>
  <key>CFBundleIdentifier</key><string>local.notetaker.recorder</string>
  <key>CFBundleExecutable</key><string>NotetakerRecorder</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>14.4</string>
  <key>LSUIElement</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>Notetaker records your side of the meetings you join so it can write the transcript.</string>
  <key>NSAudioCaptureUsageDescription</key><string>Notetaker records what the other people in your meeting say so it can write the transcript.</string>
  <key>NotetakerRepoPath</key><string>$REPO</string>
  <key>NotetakerNodePath</key><string>$NODE</string>
</dict>
</plist>
PLIST
codesign --force --sign - "$APP" >/dev/null
echo "Built: $APP"
