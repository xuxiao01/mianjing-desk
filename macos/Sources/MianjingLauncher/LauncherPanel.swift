import SwiftUI

@MainActor
final class LauncherPanelState: ObservableObject {
    @Published private(set) var focusedAction: LauncherAction?
    @Published var openFailed = false
    @Published var focus: FocusSnapshot?
    @Published var authorized = false
    @Published var signedIn = false
    @Published var awaitingApproval = false
    @Published var working = false
    @Published var offline = false
    @Published var message: String?

    var actions: [LauncherAction] {
        let timer: [LauncherAction]
        if !signedIn { timer = [.loginTimer] }
        else if working || offline || focus == nil { timer = [] }
        else { timer = [.timerControl] }
        let account: [LauncherAction] = FocusCompanion.attributionEnabled
            ? [.attribution, .logoutTimer] : [.logoutTimer]
        return timer + [.timeRecords, .questions, .notebooks]
            + (signedIn && !working ? account : []) + [.quit]
    }

    var controlTitle: String {
        switch focus?.phase {
        case .running: "暂停"
        case .paused: "继续"
        case .review: "查看待确认记录"
        default: "开始专注"
        }
    }

    func reset() {
        focusedAction = nil
        openFailed = false
    }

    func moveFocus(backward: Bool) {
        guard let focusedAction, let index = actions.firstIndex(of: focusedAction) else {
            focusedAction = backward ? actions.last : actions.first
            return
        }
        let offset = backward ? actions.count - 1 : 1
        self.focusedAction = actions[(index + offset) % actions.count]
    }
}

struct LauncherPanel: View {
    @ObservedObject var state: LauncherPanelState
    let perform: (LauncherAction) -> Void

    @State private var hoveredAction: LauncherAction?

    var body: some View {
        VStack(spacing: 2) {
            VStack(alignment: .leading, spacing: 5) {
                if let focus = state.focus {
                    Text(focus.taskLabel)
                        .font(.system(size: 13, weight: .semibold))
                        .lineLimit(2)
                        .padding(.horizontal, 10)
                }
                if state.awaitingApproval || state.working || (state.signedIn && state.focus == nil && !state.offline) {
                    Text(state.awaitingApproval ? "请在浏览器完成授权…" : "正在同步账号计时…")
                        .font(.system(size: 13))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 10)
                        .frame(minHeight: 34)
                }
                if state.actions.contains(.loginTimer) { command(.loginTimer) }
                if state.actions.contains(.timerControl) { command(.timerControl) }
                if let message = state.message {
                    Text(message)
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 10)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 4)
            Divider().padding(.vertical, 4)
            command(.timeRecords)
            command(.questions)
            command(.notebooks)
            if state.openFailed {
                Text("无法打开浏览器，请重试。")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
            }
            Divider().padding(.vertical, 4)
            if state.actions.contains(.attribution) { command(.attribution) }
            if state.actions.contains(.logoutTimer) { command(.logoutTimer) }
            command(.quit)
        }
        .padding(8)
        .frame(width: 260)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func command(_ action: LauncherAction) -> some View {
        let shape = RoundedRectangle(cornerRadius: 6)
        return Button {
            perform(action)
        } label: {
            HStack(spacing: 10) {
                if let icon = action == .timerControl && state.focus?.phase == .running
                    ? "pause.fill" : action.systemImage {
                    Image(systemName: icon)
                        .font(.system(size: 17))
                        .frame(width: 22)
                        .accessibilityHidden(true)
                }
                Text(action == .timerControl ? state.controlTitle : (action == .attribution && state.authorized ? "撤销 Codex 归因" : action.title))
                    .font(.system(size: 14))
            }
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity, minHeight: action == .quit ? 32 : 42, alignment: .leading)
            .foregroundStyle(action == .quit ? .secondary : .primary)
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .background(shape.fill(Color.primary.opacity(hoveredAction == action ? 0.08 : 0)))
        .overlay {
            if state.focusedAction == action {
                shape.strokeBorder(Color.primary.opacity(0.65), lineWidth: 1.5)
                    .allowsHitTesting(false)
            }
        }
        .onHover { hovering in
            if hovering {
                hoveredAction = action
            } else if hoveredAction == action {
                hoveredAction = nil
            }
        }
    }
}
