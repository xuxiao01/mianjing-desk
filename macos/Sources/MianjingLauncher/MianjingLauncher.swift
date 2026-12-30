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
    private var statusItem: NSStatusItem?
    private var keyMonitor: Any?
    private var pendingVisibility: MenuBarVisibility?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        switch FocusSite.current {
        case .local: item.autosaveName = "MianjingLauncherLocal"
        case .production: item.autosaveName = "MianjingLauncher"
        }
        item.button?.image = monogram
        item.button?.toolTip = "X² 快捷入口"
        item.button?.setAccessibilityLabel("X² 快捷入口")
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
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(woke),
            name: NSWorkspace.didWakeNotification, object: nil)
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

    @objc private func woke(_ notification: Notification) {
        focus.woke()
    }

    private func refreshFocus() {
        state.focus = focus.snapshot
        state.authorized = focus.authorized
        state.signedIn = focus.signedIn
        state.awaitingApproval = focus.awaitingApproval
        state.working = focus.working
        state.offline = focus.offline
        state.message = focus.message
        refreshStatusItem()
    }

    private func refreshStatusItem() {
        guard let item = statusItem, let button = item.button else { return }
        let title = focus.menuTime() ?? ""
        if title != button.title {
            item.length = title.isEmpty ? NSStatusItem.squareLength : NSStatusItem.variableLength
            button.image = title.isEmpty ? monogram : nil
            button.attributedTitle = NSAttributedString(string: title, attributes: [
                .font: NSFont.monospacedDigitSystemFont(ofSize: 13, weight: .medium),
            ])
        }
        let status = focus.offline ? "账号计时离线" :
            (focus.snapshot?.phase == .paused ? "专注已暂停" : "专注计时中")
        let label = title.isEmpty ? (focus.offline ? status : "X² 快捷入口") :
            status + " " + String(title.dropFirst(2))
        if button.toolTip != label {
            button.toolTip = label
            button.setAccessibilityLabel(label)
        }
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
        case .attribution:
            guard FocusCompanion.attributionEnabled else { return }
            popover.performClose(nil)
            if focus.authorized {
                let alert = NSAlert()
                alert.messageText = "撤销 Codex 归因授权？"
                alert.informativeText = "同时停止后台更新和清除本机索引。保留原始聊天、项目文件和计时同步。"
                alert.addButton(withTitle: "撤销授权")
                alert.addButton(withTitle: "取消")
                guard alert.runModal() == .alertFirstButtonReturn else { return }
            } else {
                let alert = NSAlert()
                alert.messageText = "允许 X² 读取本机 Codex 对话用于专注归因？"
                alert.informativeText = "同一账号在网页点击分析时，将读取本轮时段内此 Mac 用户的 Codex 对话和会话名称。过滤后通过 X² 发送给设置中授权的模型及备用服务。过滤可能遗漏敏感内容。可随时撤销，已发送的内容无法收回。"
                alert.addButton(withTitle: "允许归因")
                alert.addButton(withTitle: "取消")
                guard alert.runModal() == .alertFirstButtonReturn else { return }
            }
            focus.changeAuthorization()
            return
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
            let mark = NSAttributedString(string: "X²", attributes: [
                .font: NSFont.systemFont(ofSize: 14, weight: .bold),
                .foregroundColor: NSColor.black,
            ])
            let size = mark.size()
            mark.draw(at: NSPoint(x: (18 - size.width) / 2, y: (18 - size.height) / 2))
            return true
        }
        image.isTemplate = true
        return image
    }
}
