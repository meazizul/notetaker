#!/bin/bash
# Builds a sample two-track recording session (a short scripted interview)
# using the Mac's built-in voices, for testing without a real meeting.
# Usage: scripts/make-sample.sh <session-dir>
set -euo pipefail
OUT="${1:?usage: make-sample.sh <session-dir>}"
ME_VOICE="${ME_VOICE:-Daniel}"
OTHER_VOICE="${OTHER_VOICE:-Samantha}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"

LINES=(
"me|Hi Priya, thanks for joining today. Um, could you start by telling me about your current role?"
"ot|Sure. I am a senior backend engineer at a logistics company. I lead a team of four, and we own the routing service that plans about two million deliveries a day."
"me|That is a lot of traffic. What was the hardest technical problem you solved there?"
"ot|Last year our routing jobs were taking forty minutes. I redesigned the pipeline to process regions in parallel and added caching, and we got it down to six minutes."
"me|Nice. How did you measure that, and, you know, how did you make sure nothing broke?"
"ot|We ran the old and new pipelines side by side for two weeks and compared every route. We found three mismatches, fixed them, and then switched over gradually."
"me|Good. Why are you looking to leave?"
"ot|Honestly, I want to work on a product that customers use directly. I am also hoping for a role with more system design ownership."
"me|That makes sense. The role here is hybrid, three days in the office in Austin. Does that work for you?"
"ot|Yes, that works. I would need about four weeks notice for my current employer. Could you tell me what the next steps are?"
"me|Sure. I will send you the take home exercise by Friday, and we will schedule a system design interview with the team next week."
"ot|Great. I will send over my references by Monday. Thank you for your time."
)

i=0
: > "$TMP/me.txt"; : > "$TMP/ot.txt"
for line in "${LINES[@]}"; do
  who="${line%%|*}"; text="${line#*|}"
  n=$(printf "%02d" "$i")
  voice="$OTHER_VOICE"; [ "$who" = "me" ] && voice="$ME_VOICE"
  say -v "$voice" -o "$TMP/say$n.aiff" "$text"
  ffmpeg -loglevel error -y -i "$TMP/say$n.aiff" -af "apad=pad_dur=0.5" -ar 48000 -ac 1 "$TMP/speech$n.wav"
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$TMP/speech$n.wav")
  ffmpeg -loglevel error -y -f lavfi -i "anullsrc=r=48000:cl=mono" -t "$dur" "$TMP/silence$n.wav"
  if [ "$who" = "me" ]; then
    echo "file '$TMP/speech$n.wav'" >> "$TMP/me.txt"; echo "file '$TMP/silence$n.wav'" >> "$TMP/ot.txt"
  else
    echo "file '$TMP/silence$n.wav'" >> "$TMP/me.txt"; echo "file '$TMP/speech$n.wav'" >> "$TMP/ot.txt"
  fi
  i=$((i+1))
done
ffmpeg -loglevel error -y -f concat -safe 0 -i "$TMP/me.txt" -c:a pcm_s16le "$OUT/me.wav"
ffmpeg -loglevel error -y -f concat -safe 0 -i "$TMP/ot.txt" -c:a pcm_s16le "$OUT/others.wav"
total=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/me.wav")
start=$(date -u -v-"${total%.*}"S +"%Y-%m-%dT%H:%M:%SZ")
end=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
cat > "$OUT/meta.json" <<JSON
{ "id": "$(basename "$OUT")", "app": "zoom", "startedAt": "$start", "endedAt": "$end", "tracks": ["me.wav", "others.wav"] }
JSON
touch "$OUT/complete"
echo "Sample session written to $OUT (${total%.*} seconds)"
