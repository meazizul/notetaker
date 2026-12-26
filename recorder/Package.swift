// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "TakeYourNotesRecorder",
    platforms: [.macOS("14.4")],
    targets: [
        .target(name: "RecorderCore"),
        .executableTarget(name: "TakeYourNotesRecorder", dependencies: ["RecorderCore"]),
        .testTarget(name: "RecorderCoreTests", dependencies: ["RecorderCore"]),
    ]
)
