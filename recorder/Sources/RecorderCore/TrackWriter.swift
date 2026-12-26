import AVFoundation

/// Writes one audio track as 48 kHz mono 16-bit WAV, whatever format the audio arrives in.
/// If audio stops arriving for a while (a device change, a dropped buffer) the gap is filled with
/// silence so the track stays lined up with the clock, and therefore with the other track.
public final class TrackWriter {
    public static let sampleRate: Double = 48_000

    private var file: AVAudioFile?
    private let format: AVAudioFormat
    private let startedAt: Date
    private let now: () -> Date
    private let lock = NSLock()
    private var converter: AVAudioConverter?
    private var converterFormat: AVAudioFormat?
    private var frames: Int64 = 0
    /// The loudest sample written so far, 0 to 1. Zero means the track heard nothing.
    public private(set) var peak: Float = 0

    public init(url: URL, startedAt: Date, now: @escaping () -> Date = Date.init) throws {
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: Self.sampleRate,
            AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
        ]
        let file = try AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
        self.file = file
        self.format = file.processingFormat
        self.startedAt = startedAt
        self.now = now
    }

    public func append(_ input: AVAudioPCMBuffer) {
        lock.lock()
        defer { lock.unlock() }
        guard file != nil, input.frameLength > 0, input.format.sampleRate > 0 else { return }
        if converter == nil || converterFormat != input.format {
            converter = AVAudioConverter(from: input.format, to: format)
            converter?.downmix = input.format.channelCount > 1
            converterFormat = input.format
        }
        guard let converter else { return }
        let capacity = AVAudioFrameCount(Double(input.frameLength) * format.sampleRate / input.format.sampleRate) + 64
        guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return }
        var fed = false
        var error: NSError?
        let status = converter.convert(to: output, error: &error) { _, inputStatus in
            if fed { inputStatus.pointee = .noDataNow; return nil }
            fed = true
            inputStatus.pointee = .haveData
            return input
        }
        guard status != .error, output.frameLength > 0 else { return }
        if let samples = output.floatChannelData?[0] {
            for i in 0..<Int(output.frameLength) { peak = max(peak, abs(samples[i])) }
        }
        fillGap(upTo: Int64(now().timeIntervalSince(startedAt) * format.sampleRate) - Int64(output.frameLength))
        write(output)
    }

    /// Pads the end with silence up to now and closes the file.
    public func close() {
        lock.lock()
        defer { lock.unlock() }
        guard file != nil else { return }
        fillGap(upTo: Int64(now().timeIntervalSince(startedAt) * format.sampleRate), tolerance: 0)
        file = nil
    }

    private func write(_ buffer: AVAudioPCMBuffer) {
        do {
            try file?.write(from: buffer)
            frames += Int64(buffer.frameLength)
        } catch {
            NSLog("Take Your Notes: could not write audio: \(error.localizedDescription)")
        }
    }

    private func fillGap(upTo expected: Int64, tolerance: Int64 = 24_000) {
        var missing = expected - frames
        guard missing > tolerance else { return }
        while missing > 0 {
            let count = AVAudioFrameCount(min(missing, 48_000))
            guard let silence = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count), let data = silence.floatChannelData?[0] else { return }
            silence.frameLength = count
            data.update(repeating: 0, count: Int(count))
            write(silence)
            missing -= Int64(count)
        }
    }
}
