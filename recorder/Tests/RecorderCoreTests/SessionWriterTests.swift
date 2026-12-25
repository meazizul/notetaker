import XCTest
@testable import RecorderCore

final class SessionWriterTests: XCTestCase {
    private var dataDir: URL!

    override func setUpWithError() throws {
        dataDir = FileManager.default.temporaryDirectory.appendingPathComponent("nt-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: dataDir) }

    private func date(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }
    private func exists(_ url: URL) -> Bool { FileManager.default.fileExists(atPath: url.path) }

    func testBeginCreatesASessionFolderNamedAfterTheLocalStartTime() throws {
        var utc = Calendar(identifier: .gregorian); utc.timeZone = TimeZone(identifier: "UTC")!
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: date("2026-12-20T15:04:05Z"), calendar: utc)
        XCTAssertEqual(s.id, "20261220-150405")
        XCTAssertEqual(s.directory.path, dataDir.appendingPathComponent("sessions/20261220-150405").path)
        XCTAssertTrue(exists(s.directory))
        XCTAssertEqual(s.microphoneFile.lastPathComponent, "me.wav")
        XCTAssertEqual(s.othersFile.lastPathComponent, "others.wav")
    }

    func testTwoSessionsInTheSameSecondGetDifferentFolders() throws {
        let start = date("2026-12-20T15:04:05Z")
        let a = try SessionWriter.begin(dataDir: dataDir, app: "manual", startedAt: start)
        let b = try SessionWriter.begin(dataDir: dataDir, app: "manual", startedAt: start)
        XCTAssertNotEqual(a.id, b.id)
        XCTAssertTrue(exists(b.directory))
    }

    func testFinishWritesTheDetailsAndThenTheCompleteMarker() throws {
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: date("2026-12-20T15:00:00Z"))
        XCTAssertFalse(exists(s.directory.appendingPathComponent("complete")))
        try s.finish(endedAt: date("2026-12-20T15:30:00Z"))
        let meta = try JSONSerialization.jsonObject(with: Data(contentsOf: s.directory.appendingPathComponent("meta.json"))) as! [String: Any]
        XCTAssertEqual(meta["id"] as? String, s.id)
        XCTAssertEqual(meta["app"] as? String, "us.zoom.xos")
        XCTAssertEqual(meta["startedAt"] as? String, "2026-12-20T15:00:00Z")
        XCTAssertEqual(meta["endedAt"] as? String, "2026-12-20T15:30:00Z")
        XCTAssertEqual(meta["tracks"] as? [String], ["me.wav", "others.wav"])
        XCTAssertTrue(exists(s.directory.appendingPathComponent("complete")))
    }

    func testDiscardRemovesTheSessionFolder() throws {
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: Date())
        try Data("x".utf8).write(to: s.microphoneFile)
        s.discard()
        XCTAssertFalse(exists(s.directory))
    }

    func testHeartbeatRecordsWhatTheRecorderIsDoing() throws {
        try Heartbeat.write(dataDir: dataDir, state: .recording, since: date("2026-12-20T15:00:00Z"), now: date("2026-12-20T15:00:09Z"))
        let beat = try JSONSerialization.jsonObject(with: Data(contentsOf: dataDir.appendingPathComponent("recorder.json"))) as! [String: Any]
        XCTAssertEqual(beat["state"] as? String, "recording")
        XCTAssertEqual(beat["since"] as? String, "2026-12-20T15:00:00Z")
        XCTAssertEqual(beat["updatedAt"] as? String, "2026-12-20T15:00:09Z")
    }

    func testHeartbeatWhileIdleHasNoSince() throws {
        try Heartbeat.write(dataDir: dataDir, state: .idle, since: nil, now: Date())
        let beat = try JSONSerialization.jsonObject(with: Data(contentsOf: dataDir.appendingPathComponent("recorder.json"))) as! [String: Any]
        XCTAssertEqual(beat["state"] as? String, "idle")
        XCTAssertTrue(beat["since"] is NSNull)
    }

    // MARK: - Sessions left behind by a crash

    private func meta(_ dir: URL) throws -> [String: Any] {
        try JSONSerialization.jsonObject(with: Data(contentsOf: dir.appendingPathComponent("meta.json"))) as! [String: Any]
    }

    private func setModified(_ url: URL, _ date: Date) throws {
        try FileManager.default.setAttributes([.modificationDate: date], ofItemAtPath: url.path)
    }

    func testBeginRecordsTheAppAndStartTimeStraightAway() throws {
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: date("2026-12-20T15:00:00Z"))
        let m = try meta(s.directory)
        XCTAssertEqual(m["app"] as? String, "us.zoom.xos")
        XCTAssertEqual(m["startedAt"] as? String, "2026-12-20T15:00:00Z")
        XCTAssertFalse(exists(s.directory.appendingPathComponent("complete")))
    }

    func testARecordingInterruptedByACrashIsFinishedOnTheNextLaunch() throws {
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: date("2026-12-20T15:00:00Z"))
        try Data(repeating: 1, count: 50_000).write(to: s.microphoneFile)
        try Data(repeating: 1, count: 50_000).write(to: s.othersFile)
        try setModified(s.microphoneFile, date("2026-12-20T15:49:00Z"))
        try setModified(s.othersFile, date("2026-12-20T15:50:00Z"))

        XCTAssertEqual(SessionWriter.recoverInterrupted(dataDir: dataDir), [s.id])

        XCTAssertTrue(exists(s.directory.appendingPathComponent("complete")))
        let m = try meta(s.directory)
        XCTAssertEqual(m["app"] as? String, "us.zoom.xos")
        XCTAssertEqual(m["startedAt"] as? String, "2026-12-20T15:00:00Z")
        XCTAssertEqual(m["endedAt"] as? String, "2026-12-20T15:50:00Z", "the end is when audio was last written")
    }

    func testAnInterruptedRecordingWithNoAudioIsRemoved() throws {
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: Date())
        try Data().write(to: s.microphoneFile)
        XCTAssertEqual(SessionWriter.recoverInterrupted(dataDir: dataDir), [])
        XCTAssertFalse(exists(s.directory))
    }

    func testAnEmptyTrackIsDroppedSoTheOtherOneCanStillBeUsed() throws {
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: Date())
        try Data(repeating: 1, count: 50_000).write(to: s.microphoneFile)
        try Data().write(to: s.othersFile)
        XCTAssertEqual(SessionWriter.recoverInterrupted(dataDir: dataDir), [s.id])
        XCTAssertTrue(exists(s.microphoneFile))
        XCTAssertFalse(exists(s.othersFile))
        XCTAssertEqual(try meta(s.directory)["tracks"] as? [String], ["me.wav"])
    }

    func testFinishedSessionsAreLeftAlone() throws {
        let s = try SessionWriter.begin(dataDir: dataDir, app: "us.zoom.xos", startedAt: date("2026-12-20T15:00:00Z"))
        try Data(repeating: 1, count: 50_000).write(to: s.microphoneFile)
        try s.finish(endedAt: date("2026-12-20T15:30:00Z"))
        XCTAssertEqual(SessionWriter.recoverInterrupted(dataDir: dataDir), [])
        XCTAssertEqual(try meta(s.directory)["endedAt"] as? String, "2026-12-20T15:30:00Z")
    }

    func testRecoveryWithNoSessionsFolderDoesNothing() {
        XCTAssertEqual(SessionWriter.recoverInterrupted(dataDir: dataDir.appendingPathComponent("missing")), [])
    }
}
