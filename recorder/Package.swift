// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "NotetakerRecorder",
    platforms: [.macOS("14.4")],
    targets: [
        .target(name: "RecorderCore"),
        .executableTarget(name: "NotetakerRecorder", dependencies: ["RecorderCore"]),
        .testTarget(name: "RecorderCoreTests", dependencies: ["RecorderCore"]),
    ]
)
