import XCTest
@testable import RecorderCore

final class MeetingAppsTests: XCTestCase {
    private func process(_ bundleID: String, mic: Bool = false, sound: Bool = false) -> AudioActivity {
        AudioActivity(bundleID: bundleID, usingMicrophone: mic, playingSound: sound)
    }

    func testZoomCountsAsInAMeetingWhenItOnlyPlaysSound() {
        let found = MeetingApps.active(in: [process("us.zoom.xos", sound: true)], includeBrowsers: true)
        XCTAssertEqual(found?.id, "zoom")
    }

    func testABrowserUsingTheMicrophoneIsACall() {
        let found = MeetingApps.active(in: [process("com.google.Chrome"), process("com.google.Chrome.helper", mic: true, sound: true)], includeBrowsers: true)
        XCTAssertEqual(found?.id, "chrome")
        XCTAssertEqual(found?.kind, .browser)
    }

    func testABrowserThatOnlyPlaysSoundIsNotACall() {
        XCTAssertNil(MeetingApps.active(in: [process("com.google.Chrome.helper", sound: true)], includeBrowsers: true))
    }

    func testBrowserCallsAreIgnoredWhenTheOwnerTurnedThemOff() {
        XCTAssertNil(MeetingApps.active(in: [process("com.google.Chrome.helper", mic: true)], includeBrowsers: false))
    }

    func testTurningBrowsersOffStillRecordsMeetingApps() {
        let found = MeetingApps.active(in: [process("com.microsoft.teams2", mic: true)], includeBrowsers: false)
        XCTAssertEqual(found?.id, "teams")
    }

    func testAMeetingAppWinsOverABrowser() {
        let found = MeetingApps.active(in: [process("com.google.Chrome.helper", mic: true), process("com.microsoft.teams2", mic: true)], includeBrowsers: true)
        XCTAssertEqual(found?.id, "teams")
    }

    func testAChatAppThatOnlyPlaysANotificationSoundIsNotACall() {
        XCTAssertNil(MeetingApps.active(in: [process("com.tinyspeck.slackmacgap.helper", sound: true)], includeBrowsers: true))
    }

    func testAnUnknownProgramUsingTheMicrophoneIsNotACall() {
        XCTAssertNil(MeetingApps.active(in: [process("app.spokenly", mic: true)], includeBrowsers: true))
    }

    func testSafariCallsAreSeenThroughItsWebProcess() {
        let found = MeetingApps.active(in: [process("com.apple.WebKit.GPU", mic: true)], includeBrowsers: true)
        XCTAssertEqual(found?.id, "safari")
    }

    func testARecordingFollowsItsOwnAppNotWhicheverAppIsActive() {
        let chrome = MeetingApps.all.first { $0.id == "chrome" }!
        let now = [process("com.google.Chrome.helper", sound: true), process("com.microsoft.teams2", mic: true)]
        XCTAssertFalse(chrome.inCall(now))
        XCTAssertTrue(chrome.owns("com.google.Chrome.helper"))
        XCTAssertFalse(chrome.owns("com.microsoft.teams2"))
    }

    func testEveryAppHasAUniqueIdAndAtLeastOnePrefix() {
        XCTAssertEqual(Set(MeetingApps.all.map(\.id)).count, MeetingApps.all.count)
        XCTAssertTrue(MeetingApps.all.allSatisfy { !$0.prefixes.isEmpty && !$0.name.isEmpty })
    }

    func testFindingAnAppByItsId() {
        XCTAssertEqual(MeetingApps.named("whatsapp")?.name, "WhatsApp")
        XCTAssertNil(MeetingApps.named("nope"))
    }
}
