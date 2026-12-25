import Foundation

/// What one running program is doing with sound right now, as macOS reports it.
public struct AudioActivity: Equatable, Sendable {
    public let bundleID: String
    public let usingMicrophone: Bool
    public let playingSound: Bool

    public init(bundleID: String, usingMicrophone: Bool, playingSound: Bool) {
        self.bundleID = bundleID
        self.usingMicrophone = usingMicrophone
        self.playingSound = playingSound
    }
}

/// A program whose calls are recorded automatically.
public struct MeetingApp: Equatable, Sendable {
    public enum Kind: Sendable { case app, browser }

    /// Short stable name written into each recording, e.g. "zoom" or "chrome".
    public let id: String
    public let name: String
    /// Bundle identifier prefixes of the program and its helper processes.
    public let prefixes: [String]
    public let kind: Kind
    /// True for programs that only ever make sound during a meeting, so sound alone means a meeting is on.
    /// Everything else also plays videos, music or notification sounds, so only the microphone counts.
    let soundMeansMeeting: Bool

    public func owns(_ bundleID: String) -> Bool {
        prefixes.contains { bundleID.hasPrefix($0) }
    }

    public func inCall(_ processes: [AudioActivity]) -> Bool {
        processes.contains { owns($0.bundleID) && ($0.usingMicrophone || (soundMeansMeeting && $0.playingSound)) }
    }
}

public enum MeetingApps {
    private static func app(_ id: String, _ name: String, _ prefixes: [String], soundMeansMeeting: Bool = false) -> MeetingApp {
        MeetingApp(id: id, name: name, prefixes: prefixes, kind: .app, soundMeansMeeting: soundMeansMeeting)
    }

    private static func browser(_ id: String, _ name: String, _ prefixes: [String]) -> MeetingApp {
        MeetingApp(id: id, name: name, prefixes: prefixes, kind: .browser, soundMeansMeeting: false)
    }

    /// In order of preference: when two are in a call at once, the earlier one is recorded.
    public static let all: [MeetingApp] = [
        app("zoom", "Zoom", ["us.zoom."], soundMeansMeeting: true),
        app("teams", "Microsoft Teams", ["com.microsoft.teams"]),
        app("webex", "Webex", ["com.cisco.webexmeetingsapp", "Cisco-Systems.Spark", "com.webex.meetingmanager"]),
        app("slack", "Slack", ["com.tinyspeck.slackmacgap"]),
        app("discord", "Discord", ["com.hnc.Discord"]),
        app("whatsapp", "WhatsApp", ["net.whatsapp.WhatsApp"]),
        app("signal", "Signal", ["org.whispersystems.signal-desktop"]),
        app("telegram", "Telegram", ["ru.keepcoder.Telegram"]),
        browser("chrome", "Google Chrome", ["com.google.Chrome"]),
        // Safari hands a page's microphone and sound to a separate WebKit process.
        browser("safari", "Safari", ["com.apple.Safari", "com.apple.WebKit.GPU"]),
        browser("edge", "Microsoft Edge", ["com.microsoft.edgemac"]),
        browser("firefox", "Firefox", ["org.mozilla.firefox"]),
        browser("arc", "Arc", ["company.thebrowser.Browser"]),
        browser("brave", "Brave", ["com.brave.Browser"]),
        browser("opera", "Opera", ["com.operasoftware.Opera"]),
        browser("vivaldi", "Vivaldi", ["com.vivaldi.Vivaldi"]),
    ]

    public static func named(_ id: String) -> MeetingApp? {
        all.first { $0.id == id }
    }

    /// The app that is in a call right now, if any.
    public static func active(in processes: [AudioActivity], includeBrowsers: Bool) -> MeetingApp? {
        all.first { (includeBrowsers || $0.kind != .browser) && $0.inCall(processes) }
    }
}
