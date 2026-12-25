import Foundation

/// Works out, from how loud each track has been, whether one side of the meeting is not being captured.
public enum CaptureCheck {
    /// Below this a track has heard nothing: a real microphone or a real voice is far louder.
    static let silence: Float = 0.0005
    /// How long into a recording before silence is worth mentioning. People are often quiet at the very start.
    static let settleSeconds: TimeInterval = 45

    public static func warning(microphonePeak: Float, othersPeak: Float, elapsed: TimeInterval, finished: Bool) -> String? {
        guard finished || elapsed >= settleSeconds else { return nil }
        let noMicrophone = microphonePeak < silence
        let noOthers = othersPeak < silence
        let where_ = "System Settings > Privacy & Security"
        switch (noMicrophone, noOthers) {
        case (false, false):
            return nil
        case (true, true):
            return "Nothing is being captured. Allow Notetaker Recorder under \(where_) > Microphone, and under Screen & System Audio Recording > System Audio Recording Only."
        case (true, false):
            return "Your microphone is not being captured. Allow Notetaker Recorder under \(where_) > Microphone."
        case (false, true):
            return finished
                ? "Nothing was heard from the other people. If they spoke, allow Notetaker Recorder under \(where_) > Screen & System Audio Recording > System Audio Recording Only."
                : "Nothing heard from the other people yet. If they are talking, allow Notetaker Recorder under \(where_) > Screen & System Audio Recording > System Audio Recording Only."
        }
    }
}

/// Tries something again after each delay until it works, for things that fail briefly while a device is switching.
public final class Retrier {
    public typealias Scheduler = (TimeInterval, @escaping () -> Void) -> Void

    private let delays: [TimeInterval]
    private let schedule: Scheduler
    private var generation = 0

    public init(
        delays: [TimeInterval] = [0.5, 1, 2, 4, 8],
        schedule: @escaping Scheduler = { delay, work in DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work) }
    ) {
        self.delays = delays
        self.schedule = schedule
    }

    /// Runs `attempt` now and again after each delay until it returns true. Replaces any run still in progress.
    public func run(_ attempt: @escaping () -> Bool, onGiveUp: @escaping () -> Void) {
        generation += 1
        step(0, generation, attempt, onGiveUp)
    }

    public func cancel() { generation += 1 }

    private func step(_ index: Int, _ mine: Int, _ attempt: @escaping () -> Bool, _ onGiveUp: @escaping () -> Void) {
        guard mine == generation else { return }
        if attempt() { return }
        guard index < delays.count else { onGiveUp(); return }
        schedule(delays[index]) { [weak self] in self?.step(index + 1, mine, attempt, onGiveUp) }
    }
}
