import AppKit
import SwiftUI

@main
@MainActor
enum MianjingLauncher {
    static func main() {
        let application = NSApplication.shared
        let delegate = LauncherDelegate()
        application.setActivationPolicy(.accessory)
        application.delegate = delegate
        withExtendedLifetime(delegate) {
            application.run()
        }
    }
}

@MainActor
private final class LauncherDelegate: NSObject, NSApplicationDelegate, NSPopoverDelegate {
    private let popover = NSPopover()
    private let state = LauncherPanelState()
    private let focus = FocusCompanion()
    private lazy var bridge = FocusBridgeServer(companion: focus)
    private var bridgeReady = false
    private var clock: Timer?
    private var pendingPairing: FocusPairing?
    private lazy var monogram = statusImage()
    private var statusItem: NSStatusItem?
    private var keyMonitor: Any?
    private var pendingVisibility: MenuBarVisibility?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.autosaveName = "MianjingLauncher"
        item.button?.image = monogram
        item.button?.toolTip = "面经台快捷入口"
        item.button?.setAccessibilityLabel("面经台快捷入口")
        item.button?.target = self
        item.button?.action = #selector(togglePopover)
        statusItem = item

        popover.behavior = .transient
        popover.delegate = self
        let panel = LauncherPanel(state: state) { [weak self] action in
            self?.perform(action)
        }
        popover.contentViewController = NSHostingController(rootView: panel)
        focus.changed = { [weak self] in self?.refreshFocus() }
        bridge.ready = { [weak self] in
            guard let self else { return }
            self.bridgeReady = true
            if let pairing = self.pendingPairing {
                self.pendingPairing = nil
                self.requestPairing(pairing)
            }
        }
        bridge.start()
        let timer = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                let now = Date()
                self?.focus.expire(at: now)
                self?.refreshStatusItem(at: now)
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        clock = timer
        if let pendingVisibility {
            self.pendingVisibility = nil
            setMenuBarVisibility(pendingVisibility)
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls {
            if let visibility = MenuBarVisibility(url: url) {
                setMenuBarVisibility(visibility)
            } else if let pairing = FocusPairing(url: url) {
                if bridgeReady { requestPairing(pairing) }
                else { pendingPairing = pairing }
            }
        }
    }

    private func requestPairing(_ pairing: FocusPairing) {
        guard focus.offer(pairing) else { return }
        state.originName = pairing.site == .local ? "本地面经台" : "面经台"
        setMenuBarVisibility(.show)
        showPopover()
    }

    private func refreshFocus() {
        state.focus = focus.snapshot
        state.awaitingApproval = focus.awaitingApproval
        state.waitingForCommand = focus.waitingForCommand
        state.commandFailed = focus.commandFailed
        refreshStatusItem(at: Date())
    }

    private func refreshStatusItem(at now: Date) {
        guard let item = statusItem, let button = item.button else { return }
        let title = focus.snapshot?.menuTime(at: now) ?? ""
        guard title != button.title else { return }
        item.length = title.isEmpty ? NSStatusItem.squareLength : NSStatusItem.variableLength
        button.image = title.isEmpty ? monogram : nil
        button.attributedTitle = NSAttributedString(string: title, attributes: [
            .font: NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .medium),
        ])
        let label = title.isEmpty ? "面经台快捷入口" :
            (focus.snapshot?.phase == .paused ? "专注已暂停 " : "专注计时中 ") + String(title.dropFirst(2))
        button.toolTip = label
        button.setAccessibilityLabel(label)
    }

    private func setMenuBarVisibility(_ visibility: MenuBarVisibility) {
        guard let statusItem else {
            pendingVisibility = visibility
            return
        }
        if visibility == .hide, popover.isShown {
            popover.performClose(nil)
        }
        statusItem.isVisible = visibility == .show
    }

    @objc private func togglePopover() {
        if popover.isShown {
            popover.performClose(nil)
            return
        }

        showPopover()
    }

    private func showPopover() {
        guard !popover.isShown, let button = statusItem?.button else { return }
        state.reset()
        popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        // The status item belongs to a background agent. Make the popover receive keyboard input.
        if #available(macOS 14, *) {
            NSApp.activate()
        } else {
            NSApp.activate(ignoringOtherApps: true)
        }
        popover.contentViewController?.view.window?.makeKey()
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self else { return event }
            return self.handleKey(event)
        }
    }

    func popoverDidClose(_ notification: Notification) {
        if let keyMonitor {
            NSEvent.removeMonitor(keyMonitor)
            self.keyMonitor = nil
        }
    }

    private func perform(_ action: LauncherAction) {
        guard state.actions.contains(action) else { return }
        let url: URL?
        switch action {
        case .approveTimer:
            focus.approve()
            return
        case .disconnectTimer:
            focus.detach(forget: true)
            return
        case .timerControl:
            if focus.snapshot?.action != nil {
                focus.sendAction()
                return
            }
            if focus.connected {
                focus.sendAction(.show)
                return
            }
            url = focus.timeRecordsURL
        case .timeRecords:
            if focus.connected {
                focus.sendAction(.show)
                return
            }
            url = focus.timeRecordsURL
        case .quit:
            NSApp.terminate(nil)
            return
        case .questions, .notebooks:
            url = action.destination(from: LauncherAction.baseURL)
        }
        if let url, NSWorkspace.shared.open(url) {
            popover.performClose(nil)
        } else {
            state.openFailed = true
        }
    }

    private func handleKey(_ event: NSEvent) -> NSEvent? {
        guard
            popover.isShown,
            event.window == popover.contentViewController?.view.window,
            event.modifierFlags.intersection([.command, .control, .option]).isEmpty
        else { return event }

        switch event.keyCode {
        case 53:  // Escape
            popover.performClose(nil)
        case 48:  // Tab
            state.moveFocus(backward: event.modifierFlags.contains(.shift))
        case 36, 76:  // Return and keypad Enter
            if !event.isARepeat, let action = state.focusedAction {
                perform(action)
            }
        default:
            return event
        }
        return nil
    }

    private func statusImage() -> NSImage {
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { _ in
            // Same monogram as the site's favicon, fitted to the menu bar without a background.
            let path = NSBezierPath()
            path.move(to: NSPoint(x: 2, y: 15))
            path.line(to: NSPoint(x: 2, y: 3))
            path.line(to: NSPoint(x: 9, y: 10))
            path.line(to: NSPoint(x: 16, y: 3))
            path.line(to: NSPoint(x: 16, y: 15))
            path.move(to: NSPoint(x: 9, y: 10))
            path.line(to: NSPoint(x: 9, y: 15))
            path.lineWidth = 2
            path.lineCapStyle = .round
            path.lineJoinStyle = .round
            NSColor.black.setStroke()
            path.stroke()
            return true
        }
        image.isTemplate = true
        return image
    }
}
