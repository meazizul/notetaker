import XCTest
@testable import RecorderCore

final class CaptureCheckTests: XCTestCase {
    func testNothingIsReportedInTheFirstMoments() {
        XCTAssertNil(CaptureCheck.warning(microphonePeak: 0, othersPeak: 0, elapsed: 20, finished: false))
    }

    func testBothSidesHeardIsHealthy() {
        XCTAssertNil(CaptureCheck.warning(microphonePeak: 0.2, othersPeak: 0.1, elapsed: 120, finished: false))
        XCTAssertNil(CaptureCheck.warning(microphonePeak: 0.2, othersPeak: 0.1, elapsed: 120, finished: true))
    }

    func testADeadMicrophoneIsNamed() {
        let w = CaptureCheck.warning(microphonePeak: 0, othersPeak: 0.1, elapsed: 60, finished: false)
        XCTAssertTrue(w?.contains("microphone") ?? false)
        XCTAssertTrue(w?.contains("Privacy & Security") ?? false)
    }

    func testASilentOtherSideIsNamedWithTheSettingToCheck() {
        let w = CaptureCheck.warning(microphonePeak: 0.2, othersPeak: 0, elapsed: 60, finished: false)
        XCTAssertTrue(w?.contains("other people") ?? false)
        XCTAssertTrue(w?.contains("System Audio Recording") ?? false)
    }

    func testNothingAtAllIsItsOwnMessage() {
        let w = CaptureCheck.warning(microphonePeak: 0, othersPeak: 0, elapsed: 60, finished: false)
        XCTAssertTrue(w?.contains("Nothing is being captured") ?? false)
    }

    func testAFinishedRecordingIsJudgedHoweverShortItWas() {
        let w = CaptureCheck.warning(microphonePeak: 0.2, othersPeak: 0, elapsed: 10, finished: true)
        XCTAssertTrue(w?.contains("other people") ?? false)
    }
}

final class RetrierTests: XCTestCase {
    /// Collects scheduled work so the test decides when time passes.
    private final class Clock {
        var pending: [(delay: TimeInterval, work: () -> Void)] = []
        func schedule(_ delay: TimeInterval, _ work: @escaping () -> Void) { pending.append((delay, work)) }
        func runNext() { pending.removeFirst().work() }
    }

    func testItKeepsTryingUntilTheAttemptWorks() {
        let clock = Clock()
        let retrier = Retrier(delays: [0.5, 1, 2], schedule: clock.schedule)
        var attempts = 0
        var gaveUp = false
        retrier.run({ attempts += 1; return attempts == 3 }, onGiveUp: { gaveUp = true })
        XCTAssertEqual(attempts, 1, "the first attempt is immediate")
        XCTAssertEqual(clock.pending.map(\.delay), [0.5])
        clock.runNext()
        clock.runNext()
        XCTAssertEqual(attempts, 3)
        XCTAssertTrue(clock.pending.isEmpty, "nothing more is scheduled once it works")
        XCTAssertFalse(gaveUp)
    }

    func testItGivesUpAfterTheLastDelay() {
        let clock = Clock()
        let retrier = Retrier(delays: [0.5, 1], schedule: clock.schedule)
        var attempts = 0
        var gaveUp = 0
        retrier.run({ attempts += 1; return false }, onGiveUp: { gaveUp += 1 })
        while !clock.pending.isEmpty { clock.runNext() }
        XCTAssertEqual(attempts, 3)
        XCTAssertEqual(gaveUp, 1)
    }

    func testCancelStopsFurtherAttempts() {
        let clock = Clock()
        let retrier = Retrier(delays: [0.5, 1], schedule: clock.schedule)
        var attempts = 0
        var gaveUp = false
        retrier.run({ attempts += 1; return false }, onGiveUp: { gaveUp = true })
        retrier.cancel()
        while !clock.pending.isEmpty { clock.runNext() }
        XCTAssertEqual(attempts, 1)
        XCTAssertFalse(gaveUp)
    }

    func testANewRunReplacesTheOneInProgress() {
        let clock = Clock()
        let retrier = Retrier(delays: [0.5], schedule: clock.schedule)
        var first = 0
        var second = 0
        retrier.run({ first += 1; return false }, onGiveUp: {})
        retrier.run({ second += 1; return true }, onGiveUp: {})
        while !clock.pending.isEmpty { clock.runNext() }
        XCTAssertEqual(first, 1, "the older run does not fire again")
        XCTAssertEqual(second, 1)
    }
}
