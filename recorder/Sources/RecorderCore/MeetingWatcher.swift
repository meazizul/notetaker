import Foundation

/// Decides when to start and stop recording from one fact per tick: is the meeting app using audio right now?
/// Pure logic with no clocks or audio of its own, so it can be tested with made-up times.
public struct MeetingWatcher {
    public enum Action: Equatable {
        case none
        case start
        /// `keep` is false for sessions too short to be a real meeting (a ringtone, an audio test).
        case stop(keep: Bool)
    }

    private enum State {
        case idle
        case arming(since: TimeInterval)
        case recording(startedAt: TimeInterval, manual: Bool, quietSince: TimeInterval?)
        /// The owner stopped a recording by hand while the meeting was still going: wait for that meeting to end.
        case suppressed
    }

    private let startAfter: TimeInterval
    private let stopAfter: TimeInterval
    private let minDuration: TimeInterval
    private var state: State = .idle

    public init(startAfter: TimeInterval = 4, stopAfter: TimeInterval = 20, minDuration: TimeInterval = 60) {
        self.startAfter = startAfter
        self.stopAfter = stopAfter
        self.minDuration = minDuration
    }

    public var isRecording: Bool {
        if case .recording = state { return true }
        return false
    }

    public mutating func tick(now: TimeInterval, appActive: Bool) -> Action {
        switch state {
        case .idle:
            if appActive { state = .arming(since: now) }
            return .none
        case .arming(let since):
            guard appActive else { state = .idle; return .none }
            guard now - since >= startAfter else { return .none }
            state = .recording(startedAt: now, manual: false, quietSince: nil)
            return .start
        case .recording(_, manual: true, _):
            return .none
        case .recording(let startedAt, manual: false, let quietSince):
            if appActive {
                state = .recording(startedAt: startedAt, manual: false, quietSince: nil)
                return .none
            }
            let quiet = quietSince ?? now
            guard now - quiet >= stopAfter else {
                state = .recording(startedAt: startedAt, manual: false, quietSince: quiet)
                return .none
            }
            state = .idle
            return .stop(keep: quiet - startedAt >= minDuration)
        case .suppressed:
            if !appActive { state = .idle }
            return .none
        }
    }

    /// The owner pressed "Start recording".
    public mutating func forceStart(now: TimeInterval) -> Action {
        if isRecording { return .none }
        state = .recording(startedAt: now, manual: true, quietSince: nil)
        return .start
    }

    /// The owner pressed "Stop recording". Whatever was recorded is kept.
    public mutating func forceStop(now: TimeInterval) -> Action {
        guard case .recording(_, let manual, _) = state else { return .none }
        state = manual ? .idle : .suppressed
        return .stop(keep: true)
    }
}
