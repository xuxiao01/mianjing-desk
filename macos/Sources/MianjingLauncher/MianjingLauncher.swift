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
    private var clock: Timer?
    private lazy var monogram = statusImage()
    private lazy var focusBadges: [FocusMenuDisplay.Badge: NSImage] = [
        .running: FocusMenuDisplay.Badge.running.makeImage(),
        .paused: FocusMenuDisplay.Badge.paused.makeImage(),
        .offline: FocusMenuDisplay.Badge.offline.makeImage(),
    ]
    private var statusItem: NSStatusItem?
    private var displayedFocus: FocusMenuDisplay?
    private var keyMonitor: Any?
    private var pendingVisibility: MenuBarVisibility?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        switch FocusSite.current {
        case .local: item.autosaveName = "MianjingLauncherLocal"
        case .production: item.autosaveName = "MianjingLauncher"
        }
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
        focus.start()
        let timer = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.focus.tick()
                self?.refreshStatusItem()
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        clock = timer
        if let pendingVisibility {
            self.pendingVisibility = nil
            setMenuBarVisibility(pendingVisibility)
        }
        if case .local = FocusSite.current {
            DispatchQueue.main.async { [weak self] in self?.showPopover() }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showPopover()
        return false
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls {
            if let visibility = MenuBarVisibility(url: url) {
                setMenuBarVisibility(visibility)
            }
        }
    }

    private func refreshFocus() {
        state.focus = focus.snapshot
        state.signedIn = focus.signedIn
        state.awaitingApproval = focus.awaitingApproval
        state.working = focus.working
        state.offline = focus.offline
        state.message = focus.message
        refreshStatusItem()
    }

    private func refreshStatusItem() {
        guard let item = statusItem, let button = item.button else { return }
        let display = focus.menuDisplay()
        guard display != displayedFocus else { return }
        let showsTime = display.time != nil
        if displayedFocus == nil || showsTime != (displayedFocus?.time != nil) {
            item.length = showsTime ? NSStatusItem.variableLength : NSStatusItem.squareLength
            button.imagePosition = showsTime ? .imageLeft : .imageOnly
        }
        if displayedFocus == nil || display.badge != displayedFocus?.badge {
            button.image = display.badge.flatMap { focusBadges[$0] } ?? monogram
        }
        if display.time != displayedFocus?.time {
            button.attributedTitle = NSAttributedString(string: display.time ?? "", attributes: [
                .font: NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .medium),
            ])
        }
        button.toolTip = display.accessibilityLabel
        button.setAccessibilityLabel(display.accessibilityLabel)
        displayedFocus = display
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
        case .loginTimer:
            url = focus.loginURL()
        case .logoutTimer:
            focus.logout()
            return
        case .timerControl:
            if focus.snapshot?.action != nil {
                focus.sendAction()
                return
            }
            url = focus.timeRecordsURL
        case .timeRecords:
            url = focus.timeRecordsURL
        case .quit:
            NSApp.terminate(nil)
            return
        case .questions, .notebooks:
            url = action.destination(from: focus.webURL)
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
