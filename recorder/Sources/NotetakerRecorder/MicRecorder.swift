import AVFoundation
import RecorderCore

enum MicError: LocalizedError {
    case noInput
    var errorDescription: String? { "No microphone is available, or microphone access has not been allowed" }
}

/// Captures the owner's microphone. Restarts itself when the input device changes mid-meeting.
final class MicRecorder {
    private let engine = AVAudioEngine()
    private var onBuffer: ((AVAudioPCMBuffer) -> Void)?
    private var observer: NSObjectProtocol?
    private let retrier = Retrier()
    /// Called on the main thread when the microphone could not be brought back after the input device changed.
    var onProblem: ((String) -> Void)?

    func start(onBuffer: @escaping (AVAudioPCMBuffer) -> Void) throws {
        self.onBuffer = onBuffer
        try begin()
        observer = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            guard let self, self.onBuffer != nil else { return }
            // A new microphone or headset is often not ready the instant macOS announces it, so keep trying.
            self.retrier.run({ [weak self] in
                guard let self, self.onBuffer != nil else { return true }
                self.engine.inputNode.removeTap(onBus: 0)
                self.engine.stop()
                return (try? self.begin()) != nil
            }, onGiveUp: { [weak self] in
                self?.onProblem?("Your microphone stopped being recorded when the input device changed. Stop and start the recording from this menu.")
            })
        }
    }

    private func begin() throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw MicError.noInput }
        // No format is passed: the tap then follows whatever the device delivers. Naming a format that no longer
        // matches the device raises an exception that Swift cannot catch.
        input.installTap(onBus: 0, bufferSize: 4096, format: nil) { [weak self] buffer, _ in self?.onBuffer?(buffer) }
        engine.prepare()
        try engine.start()
    }

    func stop() {
        retrier.cancel()
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        onBuffer = nil
    }
}
