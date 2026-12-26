import AppKit
import AVFoundation
import ServiceManagement
import UserNotifications

let dataDir: URL = {
    if let custom = ProcessInfo.processInfo.environment["TAKEYOURNOTES_DATA_DIR"], !custom.isEmpty { return URL(fileURLWithPath: custom) }
    return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/TakeYourNotes")
}()

// `--list-audio` prints the programs using audio right now, to check what the recorder sees during a meeting.
if CommandLine.arguments.contains("--list-audio") {
    for p in AudioProcesses.all() where !p.bundleID.isEmpty {
        let state = [p.runningInput ? "microphone" : nil, p.runningOutput ? "speaker" : nil].compactMap { $0 }.joined(separator: "+")
        print("\(p.bundleID)\tpid \(p.pid)\t\(state.isEmpty ? "idle" : state)")
    }
    exit(0)
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let controller = RecordingController(dataDir: dataDir)
    private let server = ServerLauncher()
    private var statusItem: NSStatusItem!
    private let statusLine = NSMenuItem(title: "Watching for meetings", action: nil, keyEquivalent: "")
    private let messageLine = NSMenuItem(title: "", action: nil, keyEquivalent: "")
    private let recordItem = NSMenuItem(title: "Start recording now", action: #selector(toggleRecording), keyEquivalent: "r")
    private let browserItem = NSMenuItem(title: "Record calls in web browsers", action: #selector(toggleBrowsers), keyEquivalent: "")
    private let loginItem = NSMenuItem(title: "Open at login", action: #selector(toggleLogin), keyEquivalent: "")
    private var lastNotified: String?
    /// Notifications need a real app bundle; the bare program run from a terminal has none.
    private let canNotify = Bundle.main.bundleIdentifier != nil

    func applicationDidFinishLaunching(_ notification: Notification) {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        menu.delegate = self
        statusLine.isEnabled = false
        messageLine.isEnabled = false
        messageLine.isHidden = true
        menu.addItem(statusLine)
        menu.addItem(messageLine)
        menu.addItem(.separator())
        for item in [
            recordItem,
            NSMenuItem(title: "Open dashboard", action: #selector(openDashboard), keyEquivalent: "d"),
            NSMenuItem(title: "Test microphone and sound capture…", action: #selector(runTest), keyEquivalent: ""),
            browserItem,
            loginItem,
        ] {
            item.target = self
            menu.addItem(item)
        }
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Quit Take Your Notes", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        statusItem.menu = menu

        controller.onChange = { [weak self] _ in self?.refresh() }
        controller.run()
        server.startIfNeeded()
        refresh()

        // Ask for the microphone up front, so the question does not appear in the middle of a first meeting.
        AVCaptureDevice.requestAccess(for: .audio) { _ in }
        if canNotify { UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in } }
    }

    func applicationWillTerminate(_ notification: Notification) {
        controller.shutdown()
        server.stop()
    }

    func menuWillOpen(_ menu: NSMenu) { refresh() }

    private func refresh() {
        let status = controller.status
        if let since = status.recordingSince {
            let seconds = Int(Date().timeIntervalSince(since))
            let label = status.appName.map { "Recording \($0)" } ?? "Recording"
            statusLine.title = String(format: "%@  %d:%02d", label, seconds / 60, seconds % 60)
            recordItem.title = "Stop recording"
            if status.warning != nil {
                statusItem.button?.image = NSImage(systemSymbolName: "exclamationmark.triangle.fill", accessibilityDescription: "Take Your Notes is recording, with a problem")
                statusItem.button?.contentTintColor = .systemYellow
            } else {
                statusItem.button?.image = NSImage(systemSymbolName: "record.circle.fill", accessibilityDescription: "Take Your Notes is recording")
                statusItem.button?.contentTintColor = .systemRed
            }
        } else {
            statusLine.title = "Watching for meetings"
            recordItem.title = "Start recording now"
            statusItem.button?.image = NSImage(systemSymbolName: "waveform", accessibilityDescription: "Take Your Notes")
            statusItem.button?.contentTintColor = nil
        }
        let message = status.warning ?? status.lastMessage
        messageLine.title = message ?? ""
        messageLine.isHidden = message == nil
        notify(status.warning)
        browserItem.state = controller.recordBrowserCalls ? .on : .off
        loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
    }

    /// Tells the owner once, while the meeting is still going, that one side is not being captured.
    private func notify(_ warning: String?) {
        guard warning != lastNotified else { return }
        lastNotified = warning
        guard let warning, canNotify else { return }
        let content = UNMutableNotificationContent()
        content.title = "Take Your Notes is missing part of this meeting"
        content.body = warning
        content.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "capture-warning", content: content, trigger: nil))
    }

    @objc private func toggleRecording() {
        if controller.isRecording { controller.stopManually() } else { controller.startManually() }
    }

    @objc private func toggleBrowsers() {
        controller.recordBrowserCalls.toggle()
        refresh()
    }

    @objc private func openDashboard() {
        NSWorkspace.shared.open(ServerLauncher.dashboardURL)
    }

    @objc private func toggleLogin() {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() }
        } catch {
            alert("Could not change the login setting", error.localizedDescription)
        }
        refresh()
    }

    @objc private func runTest() {
        statusLine.title = "Testing for 4 seconds…"
        controller.selfTest(seconds: 4) { [weak self] microphone, systemAudio, problem in
            let mic = microphone > 0.001 ? "Microphone: working." : "Microphone: nothing was heard. Allow Take Your Notes under System Settings > Privacy & Security > Microphone, and say something during the test."
            let system = systemAudio > 0.001 ? "Meeting sound: working." : "Meeting sound: nothing was captured. Allow Take Your Notes under System Settings > Privacy & Security > Screen & System Audio Recording > System Audio Recording Only, and make sure the Mac is not muted."
            self?.alert("Recording test", [mic, system, problem].compactMap { $0 }.joined(separator: "\n\n"))
            self?.refresh()
        }
    }

    private func alert(_ title: String, _ text: String) {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = text
        alert.runModal()
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
