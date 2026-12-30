import Foundation
import Testing
@testable import MianjingLauncher

struct FocusCompanionTests {
    @MainActor @Test
    func timerOnlyPanel() {
        let panel = LauncherPanelState()
        #expect(panel.actions.contains(.loginTimer))
        panel.signedIn = true
        panel.authorized = true
        panel.focus = FocusSnapshot(phase: .running, mode: .countUp, minutes: 25, revision: 1,
                                    serverNow: 5000, taskLabel: "项目", canStart: false,
                                    round: .init(id: "round", elapsedMs: 2000, runningSince: 4000))
        #expect(!FocusCompanion.attributionEnabled)
        #expect(!panel.actions.contains(.attribution))
        #expect(panel.actions.contains(.logoutTimer))
        #expect(panel.actions.contains(.timerControl))
        #expect(panel.controlTitle == "暂停")
    }

    @Test
    func serverClockAndOfflineDisplay() {
        let start = 1_800_000_000_000.0
        let now = start + 5000
        let active = FocusSnapshot(phase: .running, mode: .countUp, minutes: 25, revision: 1,
                                   serverNow: now, taskLabel: "项目", canStart: false,
                                   round: .init(id: "round", elapsedMs: 2000, runningSince: start))
        #expect(active.menuTime(after: 10) == "▶ 00:17")
        #expect(active.action == .pause)
        let paused = FocusSnapshot(phase: .paused, mode: .countdown, minutes: 25, revision: 2,
                                   serverNow: now, taskLabel: "项目", canStart: false,
                                   round: .init(id: "round", elapsedMs: 7000, runningSince: nil))
        #expect(paused.menuTime(after: 100) == "Ⅱ 24:53")
        #expect(paused.action == .resume)
    }

    @Test
    func browserOnlyReceivesTheVerifierHash() throws {
        let verifier = try FocusLogin.random()
        let login = FocusLogin(verifier: verifier, deadline: Date())
        let url = login.url(site: .production)
        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        #expect(verifier.count == 43)
        #expect(components?.path == "/mianjing/focus/mac-authorize")
        #expect(components?.queryItems?.map(\.name) == ["challenge"])
        #expect(components?.queryItems?.first?.value?.count == 43)
        #expect(!url.absoluteString.contains(verifier))
    }

    @Test
    func localAndProductionUseSeparateHostsAndKeys() {
        #expect(FocusSite.production.api.absoluteString == "https://xuxiaoapi.online/api/mianjing/")
        #expect(FocusSite.local.api.absoluteString.hasPrefix("http://127.0.0.1:5178/api/mianjing"))
        #expect(FocusSite.local.keychainAccount != FocusSite.production.keychainAccount)
    }
}
