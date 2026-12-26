import Foundation

private func isoString(_ date: Date) -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime]
    f.timeZone = TimeZone(identifier: "UTC")
    return f.string(from: date)
}

/// One recording on disk: a folder under `sessions/` that the server imports once `complete` exists.
public struct SessionWriter {
    public let id: String
    public let app: String
    public let startedAt: Date
    public let directory: URL

    public var microphoneFile: URL { directory.appendingPathComponent("me.wav") }
    public var othersFile: URL { directory.appendingPathComponent("others.wav") }

    public static func begin(dataDir: URL, app: String, startedAt: Date, calendar: Calendar = .current) throws -> SessionWriter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = "yyyyMMdd-HHmmss"
        let base = formatter.string(from: startedAt)
        let sessions = dataDir.appendingPathComponent("sessions")
        try FileManager.default.createDirectory(at: sessions, withIntermediateDirectories: true)

        var id = base
        var attempt = 1
        while FileManager.default.fileExists(atPath: sessions.appendingPathComponent(id).path) {
            attempt += 1
            id = "\(base)-\(attempt)"
        }
        let directory = sessions.appendingPathComponent(id)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        let session = SessionWriter(id: id, app: app, startedAt: startedAt, directory: directory)
        // Written now so that, if the recording is cut short by a crash, what it was and when it began are not lost.
        try session.writeMeta(endedAt: nil, tracks: ["me.wav", "others.wav"])
        return session
    }

    private func writeMeta(endedAt: Date?, tracks: [String]) throws {
        var meta: [String: Any] = ["id": id, "app": app, "startedAt": isoString(startedAt), "tracks": tracks]
        if let endedAt { meta["endedAt"] = isoString(endedAt) }
        let data = try JSONSerialization.data(withJSONObject: meta, options: [.prettyPrinted, .sortedKeys])
        try data.write(to: directory.appendingPathComponent("meta.json"), options: .atomic)
    }

    /// Finishes recordings that were cut short (the app crashed or was force-quit, or the Mac lost power), so they
    /// still become reports. Call once at launch, before any new recording starts. Returns the sessions it finished.
    @discardableResult
    public static func recoverInterrupted(dataDir: URL) -> [String] {
        let fm = FileManager.default
        let sessions = dataDir.appendingPathComponent("sessions")
        guard let names = try? fm.contentsOfDirectory(atPath: sessions.path) else { return [] }
        var recovered: [String] = []
        for name in names.sorted() {
            let dir = sessions.appendingPathComponent(name)
            var isDirectory: ObjCBool = false
            guard fm.fileExists(atPath: dir.path, isDirectory: &isDirectory), isDirectory.boolValue,
                  !fm.fileExists(atPath: dir.appendingPathComponent("complete").path) else { continue }

            // A track with nothing but its header would make the whole meeting fail to process: drop it.
            var tracks: [String] = []
            var lastWritten: Date?
            for track in ["me.wav", "others.wav"] {
                let file = dir.appendingPathComponent(track)
                guard let attributes = try? fm.attributesOfItem(atPath: file.path) else { continue }
                let size = (attributes[.size] as? NSNumber)?.intValue ?? 0
                if size <= emptyTrackBytes { try? fm.removeItem(at: file); continue }
                tracks.append(track)
                if let modified = attributes[.modificationDate] as? Date { lastWritten = max(lastWritten ?? modified, modified) }
            }
            guard !tracks.isEmpty else { try? fm.removeItem(at: dir); continue }

            let old = (try? Data(contentsOf: dir.appendingPathComponent("meta.json"))).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let parser = ISO8601DateFormatter()
            let created = (try? fm.attributesOfItem(atPath: dir.path))?[.creationDate] as? Date
            let startedAt = (old?["startedAt"] as? String).flatMap(parser.date(from:)) ?? created ?? lastWritten ?? Date()
            let session = SessionWriter(id: name, app: old?["app"] as? String ?? "unknown", startedAt: startedAt, directory: dir)
            do {
                try session.writeMeta(endedAt: lastWritten ?? startedAt, tracks: tracks)
                try Data().write(to: dir.appendingPathComponent("complete"))
                recovered.append(name)
            } catch {
                NSLog("Take Your Notes: could not recover \(name): \(error.localizedDescription)")
            }
        }
        return recovered
    }

    /// A WAV file at or under this size holds its header and no usable audio.
    private static let emptyTrackBytes = 8_192

    /// Writes the session details, then the marker that tells the server the files are finished.
    public func finish(endedAt: Date) throws {
        try writeMeta(endedAt: endedAt, tracks: ["me.wav", "others.wav"])
        try Data().write(to: directory.appendingPathComponent("complete"))
    }

    public func discard() {
        try? FileManager.default.removeItem(at: directory)
    }
}

/// A small file the dashboard reads to show whether the recorder is running and what it is doing.
public enum Heartbeat {
    public enum State: String { case idle, recording }

    public static func write(dataDir: URL, state: State, since: Date?, now: Date = Date()) throws {
        try FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
        let beat: [String: Any] = ["state": state.rawValue, "since": since.map(isoString) ?? NSNull(), "updatedAt": isoString(now)]
        let data = try JSONSerialization.data(withJSONObject: beat, options: [.sortedKeys])
        try data.write(to: dataDir.appendingPathComponent("recorder.json"), options: .atomic)
    }
}
