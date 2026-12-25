import AVFoundation
import XCTest
@testable import RecorderCore

final class TrackWriterTests: XCTestCase {
    private var url: URL!
    private var clock = Date(timeIntervalSince1970: 1_000)
    private let start = Date(timeIntervalSince1970: 1_000)

    override func setUp() {
        url = FileManager.default.temporaryDirectory.appendingPathComponent("nt-\(UUID().uuidString).wav")
        clock = start
    }

    override func tearDown() { try? FileManager.default.removeItem(at: url) }

    private func writer() throws -> TrackWriter {
        try TrackWriter(url: url, startedAt: start, now: { [unowned self] in self.clock })
    }

    /// A 440 Hz tone at half volume.
    private func tone(seconds: Double, rate: Double = 44_100, channels: AVAudioChannelCount = 2) -> AVAudioPCMBuffer {
        let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: channels)!
        let frames = AVAudioFrameCount(seconds * rate)
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames)!
        buffer.frameLength = frames
        for channel in 0..<Int(channels) {
            let data = buffer.floatChannelData![channel]
            for i in 0..<Int(frames) { data[i] = 0.5 * Float(sin(2 * Double.pi * 440 * Double(i) / rate)) }
        }
        return buffer
    }

    /// Reads the file back as (sample rate, channel count, samples).
    private func read() throws -> (rate: Double, channels: AVAudioChannelCount, samples: [Float]) {
        let file = try AVAudioFile(forReading: url)
        let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))!
        if file.length > 0 { try file.read(into: buffer) }
        let samples = Array(UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength)))
        return (file.fileFormat.sampleRate, file.fileFormat.channelCount, samples)
    }

    private func peak(_ samples: ArraySlice<Float>) -> Float { samples.map { abs($0) }.max() ?? 0 }

    func testStereo44kInputIsStoredAs48kMono() throws {
        let w = try writer()
        clock = start.addingTimeInterval(1)
        w.append(tone(seconds: 1))
        w.close()
        let audio = try read()
        XCTAssertEqual(audio.rate, 48_000)
        XCTAssertEqual(audio.channels, 1)
        XCTAssertEqual(Double(audio.samples.count), 48_000, accuracy: 600)
        XCTAssertEqual(peak(audio.samples[...]), 0.5, accuracy: 0.05)
        XCTAssertEqual(w.peak, 0.5, accuracy: 0.05)
    }

    func testConsecutiveBuffersAreNotPaddedApart() throws {
        let w = try writer()
        for i in 1...10 {
            clock = start.addingTimeInterval(Double(i) * 0.1)
            w.append(tone(seconds: 0.1, rate: 48_000, channels: 1))
        }
        w.close()
        XCTAssertEqual(Double(try read().samples.count), 48_000, accuracy: 100)
    }

    func testAudioArrivingLateIsPlacedAtItsClockTime() throws {
        let w = try writer()
        clock = start.addingTimeInterval(10)                 // nothing arrived for nine seconds
        w.append(tone(seconds: 1, rate: 48_000, channels: 1))
        w.close()
        let samples = try read().samples
        XCTAssertEqual(Double(samples.count), 480_000, accuracy: 100)
        XCTAssertEqual(peak(samples[0..<430_000]), 0, "the gap is silence")
        XCTAssertGreaterThan(peak(samples[435_000...]), 0.4, "the tone sits in the last second")
    }

    func testCloseExtendsTheTrackToTheStopTime() throws {
        let w = try writer()
        clock = start.addingTimeInterval(1)
        w.append(tone(seconds: 1, rate: 48_000, channels: 1))
        clock = start.addingTimeInterval(5)
        w.close()
        XCTAssertEqual(Double(try read().samples.count), 240_000, accuracy: 100)
    }

    func testATrackThatHeardNothingIsStillAsLongAsTheSession() throws {
        let w = try writer()
        clock = start.addingTimeInterval(3)
        w.close()
        let samples = try read().samples
        XCTAssertEqual(samples.count, 144_000)
        XCTAssertEqual(w.peak, 0)
    }

    func testAudioAfterCloseIsIgnored() throws {
        let w = try writer()
        clock = start.addingTimeInterval(1)
        w.close()
        w.append(tone(seconds: 1, rate: 48_000, channels: 1))
        XCTAssertEqual(try read().samples.count, 48_000)
    }
}
