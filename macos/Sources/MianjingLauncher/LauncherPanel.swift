import SwiftUI

@MainActor
final class LauncherPanelState: ObservableObject {
    @Published private(set) var focusedAction: LauncherAction?
    @Published var openFailed = false

    func reset() {
        focusedAction = nil
        openFailed = false
    }

    func moveFocus(backward: Bool) {
        let actions = LauncherAction.allCases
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
                if let icon = action.systemImage {
                    Image(systemName: icon)
                        .font(.system(size: 17))
                        .frame(width: 22)
                        .accessibilityHidden(true)
                }
                Text(action.title)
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
