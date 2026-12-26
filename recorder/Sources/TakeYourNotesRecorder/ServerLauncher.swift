import Foundation

/// Starts the dashboard server alongside the recorder, unless one is already answering.
/// Where the project and Node live is written into the app's Info.plist when the app is built.
final class ServerLauncher {
    static let dashboardURL = URL(string: "http://127.0.0.1:4747")!
    private var process: Process?

    func startIfNeeded() {
        var request = URLRequest(url: Self.dashboardURL.appendingPathComponent("api/status"))
        request.timeoutInterval = 1.5
        URLSession.shared.dataTask(with: request) { [weak self] _, response, _ in
            if (response as? HTTPURLResponse)?.statusCode == 200 { return } // already running
            DispatchQueue.main.async { self?.launch() }
        }.resume()
    }

    private func launch() {
        let info = Bundle.main.infoDictionary ?? [:]
        guard let repo = info["TakeYourNotesRepoPath"] as? String, let node = info["TakeYourNotesNodePath"] as? String else { return }
        let tsx = "\(repo)/node_modules/tsx/dist/cli.mjs"
        guard FileManager.default.fileExists(atPath: tsx), FileManager.default.isExecutableFile(atPath: node) else {
            NSLog("Take Your Notes: cannot start the dashboard server; expected \(tsx) and \(node)")
            return
        }
        let logs = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/TakeYourNotes")
        try? FileManager.default.createDirectory(at: logs, withIntermediateDirectories: true)
        let logFile = logs.appendingPathComponent("server.log")
        FileManager.default.createFile(atPath: logFile.path, contents: nil)

        let process = Process()
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = [tsx, "src/index.ts"]
        process.currentDirectoryURL = URL(fileURLWithPath: "\(repo)/server")
        var environment = ProcessInfo.processInfo.environment
        let nodeDir = (node as NSString).deletingLastPathComponent
        environment["PATH"] = [nodeDir, "/opt/homebrew/bin", "/usr/local/bin", "\(NSHomeDirectory())/.local/bin", environment["PATH"] ?? "/usr/bin:/bin"].joined(separator: ":")
        process.environment = environment
        if let handle = try? FileHandle(forWritingTo: logFile) {
            process.standardOutput = handle
            process.standardError = handle
        }
        do {
            try process.run()
            self.process = process
        } catch {
            NSLog("Take Your Notes: could not start the dashboard server: \(error.localizedDescription)")
        }
    }

    func stop() {
        process?.terminate()
        process = nil
    }
}
