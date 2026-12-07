import SwiftUI

@MainActor
final class LauncherPanelState: ObservableObject {
    @Published private(set) var focusedAction: LauncherAction?
    @Published var openFailed = false
    @Published var focus: FocusSnapshot?
    @Published var awaitingApproval = false
    @Published var waitingForCommand = false
    @Published var commandFailed = false
    @Published var originName = ""

    var actions: [LauncherAction] {
        let timer: [LauncherAction]
        if awaitingApproval { timer = [.approveTimer] }
        else if waitingForCommand { timer = [] }
        else { timer = [.timerControl] }
        return timer + [.timeRecords, .questions, .notebooks]
            + (focus == nil ? [] : [.disconnectTimer]) + [.quit]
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
                if state.awaitingApproval {
                    Text("连接\(state.originName)的计时？")
                        .font(.system(size: 13, weight: .semibold))
                        .padding(.horizontal, 10)
                    command(.approveTimer)
                } else {
                    if let focus = state.focus {
                        Text(focus.label ?? "网页计时")
                            .font(.system(size: 13, weight: .semibold))
                            .lineLimit(2)
                            .padding(.horizontal, 10)
                    }
                    if state.waitingForCommand {
                        Text("等待网页确认…")
                            .font(.system(size: 13))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 10)
                            .frame(minHeight: 42)
                    } else {
                        command(.timerControl)
                    }
                    if state.commandFailed {
                        Text("计时没有切换，请在网页查看。")
                            .font(.system(size: 12))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 10)
                    }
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
            if state.focus != nil { command(.disconnectTimer) }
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
                Text(action == .timerControl ? state.controlTitle : action.title)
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
