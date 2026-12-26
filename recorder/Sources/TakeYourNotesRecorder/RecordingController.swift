import AVFoundation
import CoreAudio
import Foundation
import RecorderCore

/// Ties everything together: watches the meeting apps, and records two tracks while a meeting is on.
final class RecordingController {
    struct Status {
        var recordingSince: Date?
        /// The app whose call is being recorded; nil for a recording the owner started by hand.
        var appName: String?
        var lastMessage: String?
        /// Set while a recording is running and one side of it is not being captured.
        var warning: String?
    }

    let dataDir: URL
    var onChange: ((Status) -> Void)?
    private(set) var status = Status()

    private var watcher = MeetingWatcher()
    private var timer: Timer?
    private var ticks = 0
    private var session: SessionWriter?
    private var micWriter: TrackWriter?
    private var othersWriter: TrackWriter?
    private let tap = ProcessTap()
    private let mic = MicRecorder()
    private var tappedProcesses: [AudioObjectID] = []
    private var outputListener: AudioObjectPropertyListenerBlock?
    private let tapRetrier = Retrier()
    private var startProblems: [String] = []
    /// The app whose call is being recorded right now, and the one seen in a call on the latest tick.
    private var currentApp: MeetingApp?
    private var candidate: MeetingApp?

    /// Calls in a web browser (Google Meet and the like) are recorded unless the owner turns this off.
    var recordBrowserCalls: Bool {
        get { UserDefaults.standard.object(forKey: "recordBrowserCalls") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "recordBrowserCalls") }
    }

    init(dataDir: URL) {
        self.dataDir = dataDir
    }

    func run() {
        // Nothing is being recorded yet, so any unfinished session on disk was cut short by a crash or power loss.
        let recovered = SessionWriter.recoverInterrupted(dataDir: dataDir)
        if !recovered.isEmpty {
            status.lastMessage = recovered.count == 1
                ? "A recording that was cut short has been saved. Its report will be ready in a few minutes."
                : "\(recovered.count) recordings that were cut short have been saved."
        }
        mic.onProblem = { [weak self] message in
            guard let self, self.isRecording else { return }
            self.startProblems.append(message)
            self.refreshWarning()
        }
        beat()
        let timer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
        watchOutputDevice()
    }

    var isRecording: Bool { watcher.isRecording }

    func startManually() { apply(watcher.forceStart(now: now), manual: true) }
    func stopManually() { apply(watcher.forceStop(now: now), manual: false) }

    /// Stops any recording in progress, keeping it. Called when the app quits.
    func shutdown() {
        if watcher.isRecording { apply(watcher.forceStop(now: now), manual: false) }
        try? FileManager.default.removeItem(at: dataDir.appendingPathComponent("recorder.json"))
    }

    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

    private func tick() {
        let processes = AudioProcesses.all().map { AudioActivity(bundleID: $0.bundleID, usingMicrophone: $0.runningInput, playingSound: $0.runningOutput) }
        let active: Bool
        if let currentApp {
            // A recording ends when its own app leaves the call, whatever other apps are doing.
            active = currentApp.inCall(processes)
        } else {
            candidate = MeetingApps.active(in: processes, includeBrowsers: recordBrowserCalls)
            active = candidate != nil
        }
        apply(watcher.tick(now: now, appActive: active), manual: false)
        ticks += 1
        if ticks % 3 == 0 { beat() }
        if isRecording {
            refreshWarning()
            onChange?(status)
        }
    }

    /// Works out whether either side of the current recording is not being captured.
    private func refreshWarning() {
        guard let since = status.recordingSince else { return }
        status.warning = startProblems.first ?? CaptureCheck.warning(
            microphonePeak: micWriter?.peak ?? 0, othersPeak: othersWriter?.peak ?? 0,
            elapsed: Date().timeIntervalSince(since), finished: false)
    }

    private func beat() {
        try? Heartbeat.write(dataDir: dataDir, state: isRecording ? .recording : .idle, since: status.recordingSince)
    }

    private func apply(_ action: MeetingWatcher.Action, manual: Bool) {
        switch action {
        case .none: return
        case .start: begin(manual: manual)
        case .stop(let keep): end(keep: keep)
        }
        beat()
        onChange?(status)
    }

    private func begin(manual: Bool) {
        let startedAt = Date()
        let app = manual ? nil : candidate
        do {
            let session = try SessionWriter.begin(dataDir: dataDir, app: app?.id ?? "manual", startedAt: startedAt)
            self.session = session
            currentApp = app
            startProblems = []

            // With no app to follow (a recording started by hand), everything the Mac plays is captured.
            tappedProcesses = app.map { app in AudioProcesses.all().filter { app.owns($0.bundleID) }.map(\.objectID) } ?? []
            do {
                let writer = try TrackWriter(url: session.othersFile, startedAt: startedAt)
                othersWriter = writer
                try tap.start(processes: tappedProcesses) { writer.append($0) }
            } catch {
                startProblems.append("The other people are not being recorded: \(error.localizedDescription)")
            }
            do {
                let writer = try TrackWriter(url: session.microphoneFile, startedAt: startedAt)
                micWriter = writer
                try mic.start { writer.append($0) }
            } catch {
                startProblems.append("Your microphone is not being recorded: \(error.localizedDescription)")
            }
            status = Status(recordingSince: startedAt, appName: app?.name, lastMessage: nil, warning: startProblems.first)
        } catch {
            currentApp = nil
            status = Status(recordingSince: nil, lastMessage: "Could not start recording: \(error.localizedDescription)")
            _ = watcher.forceStop(now: now)
        }
    }

    private func end(keep: Bool) {
        tapRetrier.cancel()
        tap.stop()
        mic.stop()
        micWriter?.close()
        othersWriter?.close()
        let problem = startProblems.first ?? CaptureCheck.warning(microphonePeak: micWriter?.peak ?? 0, othersPeak: othersWriter?.peak ?? 0, elapsed: 0, finished: true)
        startProblems = []
        micWriter = nil
        othersWriter = nil
        currentApp = nil
        if let session {
            if keep {
                do {
                    try session.finish(endedAt: Date())
                    status = Status(recordingSince: nil, lastMessage: problem.map { "Last recording saved, with a problem. \($0)" } ?? "Last recording saved. The report will be ready in a few minutes.")
                } catch {
                    status = Status(recordingSince: nil, lastMessage: "Could not save the recording: \(error.localizedDescription)")
                }
            } else {
                session.discard()
                status = Status(recordingSince: nil, lastMessage: nil)
            }
        }
        session = nil
    }

    /// When the owner switches speakers or headphones mid-meeting, the capture has to be rebuilt on the new device.
    private func watchOutputDevice() {
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        let listener: AudioObjectPropertyListenerBlock = { [weak self] _, _ in
            guard let self, self.isRecording, let writer = self.othersWriter else { return }
            // The new speakers or headphones are often not ready the instant macOS announces them, so keep trying.
            self.tapRetrier.run({ [weak self] in
                guard let self, self.isRecording else { return true }
                self.tap.stop()
                do {
                    try self.tap.start(processes: self.tappedProcesses) { writer.append($0) }
                    return true
                } catch {
                    return false
                }
            }, onGiveUp: { [weak self] in
                guard let self, self.isRecording else { return }
                self.startProblems.append("The other people stopped being recorded when the sound output changed. Stop and start the recording from this menu.")
                self.refreshWarning()
                self.onChange?(self.status)
            })
        }
        outputListener = listener
        AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &address, .main, listener)
    }

    /// Records a few seconds and reports whether each track picked anything up. Used to check permissions.
    func selfTest(seconds: TimeInterval, completion: @escaping (_ microphone: Float, _ systemAudio: Float, _ problem: String?) -> Void) {
        guard !isRecording else { completion(0, 0, "A recording is in progress."); return }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("takeyournotes-test-\(UUID().uuidString)")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let startedAt = Date()
        var problems: [String] = []
        let testTap = ProcessTap()
        let testMic = MicRecorder()
        let micWriter = try? TrackWriter(url: dir.appendingPathComponent("me.wav"), startedAt: startedAt)
        let othersWriter = try? TrackWriter(url: dir.appendingPathComponent("others.wav"), startedAt: startedAt)
        do { try testTap.start(processes: []) { othersWriter?.append($0) } } catch { problems.append(error.localizedDescription) }
        do { try testMic.start { micWriter?.append($0) } } catch { problems.append(error.localizedDescription) }
        let chime = Process()
        chime.executableURL = URL(fileURLWithPath: "/usr/bin/afplay")
        chime.arguments = ["/System/Library/Sounds/Glass.aiff"]
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { try? chime.run() }
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
            testTap.stop()
            testMic.stop()
            micWriter?.close()
            othersWriter?.close()
            try? FileManager.default.removeItem(at: dir)
            completion(micWriter?.peak ?? 0, othersWriter?.peak ?? 0, problems.isEmpty ? nil : problems.joined(separator: ". "))
        }
    }
}
