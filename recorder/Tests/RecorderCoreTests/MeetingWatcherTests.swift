import XCTest
@testable import RecorderCore

final class MeetingWatcherTests: XCTestCase {
    /// Feeds one tick per second from `from` up to and including `to`, returning every action that was not `.none`.
    private func run(_ w: inout MeetingWatcher, from: Int, to: Int, active: Bool) -> [MeetingWatcher.Action] {
        var actions: [MeetingWatcher.Action] = []
        for t in from...to {
            let a = w.tick(now: TimeInterval(t), appActive: active)
            if a != .none { actions.append(a) }
        }
        return actions
    }

    func testThreeSecondsOfActivityDoesNotStartARecording() {
        var w = MeetingWatcher()
        XCTAssertEqual(run(&w, from: 0, to: 3, active: true), [])
        XCTAssertEqual(run(&w, from: 4, to: 10, active: false), [])
        XCTAssertFalse(w.isRecording)
    }

    func testFourSecondsOfActivityStartsARecordingOnce() {
        var w = MeetingWatcher()
        XCTAssertEqual(run(&w, from: 0, to: 30, active: true), [.start])
        XCTAssertTrue(w.isRecording)
    }

    func testRecordingStopsAfterTwentyQuietSeconds() {
        var w = MeetingWatcher()
        _ = run(&w, from: 0, to: 100, active: true)
        XCTAssertEqual(run(&w, from: 101, to: 119, active: false), [], "19 quiet seconds is not enough")
        XCTAssertEqual(w.tick(now: 121, appActive: false), .stop(keep: true))
        XCTAssertFalse(w.isRecording)
    }

    func testARecordingWithUnderAMinuteOfActivityIsDiscarded() {
        var w = MeetingWatcher()
        _ = run(&w, from: 0, to: 49, active: true)          // recording starts at 4, active until 49: 45 s
        XCTAssertEqual(run(&w, from: 50, to: 80, active: false), [.stop(keep: false)])
    }

    func testARecordingWithOverAMinuteOfActivityIsKept() {
        var w = MeetingWatcher()
        _ = run(&w, from: 0, to: 70, active: true)
        XCTAssertEqual(run(&w, from: 71, to: 100, active: false), [.stop(keep: true)])
    }

    func testActivityResumingInsideTheQuietWindowCancelsTheStop() {
        var w = MeetingWatcher()
        _ = run(&w, from: 0, to: 100, active: true)
        XCTAssertEqual(run(&w, from: 101, to: 115, active: false), [])
        XCTAssertEqual(run(&w, from: 116, to: 120, active: true), [])
        XCTAssertEqual(run(&w, from: 121, to: 139, active: false), [], "the quiet window starts again")
        XCTAssertTrue(w.isRecording)
    }

    func testAManualRecordingIgnoresQuietAndIsAlwaysKept() {
        var w = MeetingWatcher()
        XCTAssertEqual(w.forceStart(now: 0), .start)
        XCTAssertEqual(run(&w, from: 1, to: 200, active: false), [])
        XCTAssertEqual(w.forceStop(now: 10), .stop(keep: true))
        XCTAssertFalse(w.isRecording)
    }

    func testForceStartWhileRecordingDoesNothing() {
        var w = MeetingWatcher()
        _ = run(&w, from: 0, to: 10, active: true)
        XCTAssertEqual(w.forceStart(now: 11), .none)
    }

    func testForceStopWhenNotRecordingDoesNothing() {
        var w = MeetingWatcher()
        XCTAssertEqual(w.forceStop(now: 5), .none)
    }

    func testStoppingByHandDoesNotRestartWhileTheSameMeetingContinues() {
        var w = MeetingWatcher()
        _ = run(&w, from: 0, to: 30, active: true)
        XCTAssertEqual(w.forceStop(now: 31), .stop(keep: true))
        XCTAssertEqual(run(&w, from: 32, to: 300, active: true), [], "the owner stopped it; do not start again in this meeting")
        XCTAssertEqual(run(&w, from: 301, to: 305, active: false), [])
        XCTAssertEqual(run(&w, from: 306, to: 320, active: true), [.start], "the next meeting records as usual")
    }

    func testThresholdsCanBeChanged() {
        var w = MeetingWatcher(startAfter: 1, stopAfter: 2, minDuration: 3)
        XCTAssertEqual(run(&w, from: 0, to: 1, active: true), [.start])
        XCTAssertEqual(run(&w, from: 2, to: 5, active: true), [])
        XCTAssertEqual(run(&w, from: 6, to: 8, active: false), [.stop(keep: true)])
    }
}
