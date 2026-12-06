import Foundation
import Testing
@testable import MianjingLauncher

struct LauncherTests {
    @Test
    func menuBarVisibilityCommands() {
        #expect(MenuBarVisibility(url: URL(string: "mianjing-launcher://show")!) == .show)
        #expect(MenuBarVisibility(url: URL(string: "mianjing-launcher://hide/")!) == .hide)
    }

    @Test(arguments: [
        "https://show",
        "mianjing-launcher://quit",
        "mianjing-launcher://show/no",
        "mianjing-launcher://hide?redirect=https://example.com",
        "mianjing-launcher://show#other",
    ])
    func ignoresUnrecognizedCommands(_ value: String) {
        #expect(MenuBarVisibility(url: URL(string: value)!) == nil)
    }

    @Test
    func productionDestinations() {
        let base = LauncherAction.baseURL

        #expect(
            LauncherAction.questions.destination(from: base)?.absoluteString
                == "https://xuxiaoapi.online/mianjing/questions"
        )
        #expect(
            LauncherAction.notebooks.destination(from: base)?.absoluteString
                == "https://xuxiaoapi.online/mianjing/notebooks"
        )
        #expect(LauncherAction.quit.destination(from: base) == nil)
    }

    @Test
    func destinationPreservesHostedBasePath() {
        let base = URL(string: "https://example.test/workspace/")!

        #expect(LauncherAction.questions.destination(from: base)?.path == "/workspace/questions")
        #expect(LauncherAction.notebooks.destination(from: base)?.path == "/workspace/notebooks")
    }

    @Test
    @MainActor
    func keyboardFocusWrapsAndResets() {
        let state = LauncherPanelState()

        #expect(state.focusedAction == nil)
        state.moveFocus(backward: false)
        #expect(state.focusedAction == .questions)
        state.moveFocus(backward: false)
        #expect(state.focusedAction == .notebooks)
        state.moveFocus(backward: false)
        #expect(state.focusedAction == .quit)
        state.moveFocus(backward: false)
        #expect(state.focusedAction == .questions)
        state.moveFocus(backward: true)
        #expect(state.focusedAction == .quit)

        state.openFailed = true
        state.reset()
        #expect(state.focusedAction == nil)
        #expect(!state.openFailed)
        state.moveFocus(backward: true)
        #expect(state.focusedAction == .quit)
    }
}
