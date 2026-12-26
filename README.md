# Take Your Notes

A free, open-source meeting notetaker that runs on your Mac. It records the calls you join in Zoom, Google Meet, Microsoft Teams and other apps, writes the transcript, and builds a report for each one: summary, action items, key discussion points, chapters, speaker statistics and scores. A dashboard lets you read, search, export and ask questions about any meeting or all of them.

There is no bot in the call and no subscription. Audio is transcribed on the Mac with Whisper. Summaries and answers come from Claude through the Claude Code app on the same Mac, so there is no separate API bill.

Website: https://takeyournotes.github.io

**Early release.** The report pipeline and the dashboard are covered by tests. Automatic recording of live calls is new and has had little real-world use; if a call is not picked up, use **Start recording now** in the menu and please open an issue.

## What is in the box

| Part | What it does |
|---|---|
| `recorder/` | "Take Your Notes", a menu-bar app. It notices when a meeting app or a browser starts a call, records your microphone and the meeting's sound as two separate tracks, and stops when the meeting ends. |
| `server/` | Turns each recording into a transcript and a report, and stores everything in a local database. |
| `web/` | The dashboard: Reports, a report page (Recap, Transcript, Deep Dive), Ask, Skills, Folders, Coaching, Settings. |

## Install

Needs macOS 14.4 or later, Xcode command-line tools, Node 22.5 or later, `ffmpeg`, `whisper-cli` (whisper.cpp) with the model at `~/.cache/whisper-cpp/ggml-large-v3-turbo.bin`, and the `claude` command signed in.

```bash
git clone https://github.com/takeyournotes/takeyournotes.git
cd takeyournotes
scripts/install.sh
```

The script checks each requirement, tells you how to get anything that is missing (and offers to download the 1.6 GB speech model), then builds the dashboard and `recorder/build/Take Your Notes.app`. To do the same by hand: `npm install`, `npm run build`, `recorder/scripts/build-app.sh`.

Then open `recorder/build/Take Your Notes.app` (or copy it to Applications first). A waveform icon appears in the menu bar. The app also starts the dashboard server; "Open dashboard" in its menu takes you to <http://127.0.0.1:4747>.

If you move this folder, run `recorder/scripts/build-app.sh` again: the app remembers where the project lives.

To run the dashboard without the recorder app: `npm start`.

## First run: permissions

macOS asks for these once. Only you can grant them.

1. **Microphone**: asked when the app first opens. This is your side of the conversation.
2. **System Audio Recording**: asked the first time a recording starts. This is what the other people say. If you miss the prompt, turn it on under System Settings > Privacy & Security > Screen & System Audio Recording > System Audio Recording Only.

3. **Notifications**: asked when the app first opens. Allow it so the recorder can tell you during a meeting if one side is not being captured.

Then choose **Test microphone and sound capture…** from the menu. It records four seconds, plays a chime, and tells you whether each side was heard.

Rebuilding the app can make macOS ask again, because the app is signed locally.

## Daily use

- Join a call as usual. After about four seconds the menu-bar icon turns into a red record dot. When the meeting ends, the recording stops by itself and the report appears in the dashboard a few minutes later.
- Recorded automatically: Zoom, Microsoft Teams, Webex, Slack huddles, Discord, WhatsApp, Signal and Telegram, and calls in a web browser such as Google Meet (Chrome, Safari, Edge, Firefox, Arc, Brave, Opera, Vivaldi).
- A browser counts as being in a call whenever a page is using the microphone, so voice typing on a web page is recorded too. Untick **Record calls in web browsers** in the menu to turn that off.
- Recordings under a minute are thrown away (ringtones, audio tests).
- If the icon turns into a yellow warning triangle during a meeting, one side is not being captured. Open the menu to see which, and what to allow.
- If the app or the Mac goes down in the middle of a meeting, what was recorded up to that point is saved the next time the recorder opens.
- **Start recording now** records any other call or anything playing on the Mac. **Stop recording** ends a recording early; it will not start again during the same meeting.
- **Upload** on the Reports page accepts an audio or video file you already have.
- On a report: switch the template between Meeting recap and Interview, rename speakers, edit the title, add private notes, download the report or transcript, play the audio from any line, and ask questions in the panel on the right. If the words came out wrong (for example in the wrong language), set the spoken language in Settings and choose **Transcribe again** from the "…" menu.
- **Open at login** in the menu makes the recorder start with the Mac.

### Tell people you are recording

Nobody else in the call sees or hears any sign that Take Your Notes is recording. Telling them, and getting their agreement where the law requires it, is up to you. Say it at the start of every interview.

## What the numbers mean

Scores, talk share, pace and filler-word counts are worked out from the audio and the words only. There is no video analysis. Treat the scores as rough estimates.

Your microphone is always "you". Everyone on the other side of the call currently shares one speaker label, because the app does not yet tell remote voices apart; Claude guesses names from the conversation, and you can rename speakers on the report. When several people are on the other side, the report still names who said what where the conversation makes it clear, but the transcript and the statistics show them as one speaker. An uploaded file is a single track, so everyone in it appears as "All speakers".

## Where your data lives

Everything is in `~/Library/Application Support/TakeYourNotes/`:

- `takeyournotes.sqlite`: transcripts, reports, folders, chats, settings
- `meetings/<id>/audio.m4a`: the audio of each meeting, for playback
- `meetings/<id>/tracks.m4a`: your side and the other side kept apart, used by Transcribe again
- `sessions/`: recordings waiting to be processed

Nothing in that folder is ever committed to git. Text is sent to Claude to write reports and answers; audio never leaves the Mac. The dashboard only answers on this Mac (`127.0.0.1`).

Set `TAKEYOURNOTES_DATA_DIR` or `TAKEYOURNOTES_PORT` to use a different folder or port.

## Deleting a meeting

Open the "…" menu on the meeting in Reports, or on the report page, and choose Delete. This removes the transcript, report, chats about that meeting and the audio file. It cannot be undone.

To remove everything, quit the recorder and delete `~/Library/Application Support/TakeYourNotes/`.

## If something goes wrong

- **A report says "Could not finish"**: open the Incomplete tab on Reports. The reason is shown, and Retry picks up where it stopped without transcribing again.
- **One side of the conversation is missing**: the report shows a warning naming the silent track. Run the test from the menu and check the two permissions above.
- **Nothing was recorded**: check that the menu-bar icon is there, and that Settings in the dashboard shows the recorder as running.
- Server log: `~/Library/Logs/TakeYourNotes/server.log`.

## Development

```bash
npm test                       # server tests (FAST=1 skips the real-Whisper test)
cd recorder && swift test      # recorder tests
npm run dev                    # server + dashboard with live reload
scripts/make-sample.sh "$HOME/Library/Application Support/TakeYourNotes/sessions/sample-1"   # a scripted two-voice interview to try it out
```

## Not built yet

Video, calendar and meeting prep, integrations (Slack, Notion and so on), share links, telling remote voices apart, FaceTime, a one-click installer, a way to write summaries without Claude Code, Windows and Linux, and access from outside the Mac.

## Contributing

Issues and pull requests are welcome. Run `npm test` and `cd recorder && swift test` before sending a change. To add a meeting app, add its bundle identifier to `recorder/Sources/RecorderCore/MeetingApps.swift` and its label to `server/src/sources.ts` and `web/src/format.ts`. `recorder/build/Take Your Notes.app/Contents/MacOS/TakeYourNotesRecorder --list-audio` prints the identifiers of the programs using sound right now.

## Licence

MIT. See [LICENSE](LICENSE). Take Your Notes is an independent project and is not affiliated with Zoom, Google, Microsoft or any other meeting service.
