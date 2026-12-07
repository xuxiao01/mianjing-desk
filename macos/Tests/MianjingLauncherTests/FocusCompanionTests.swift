import Foundation
import Testing
@testable import MianjingLauncher

struct FocusCompanionTests {
    @Test
    func serverClockAndPausedCountdown() {
        let start = 1_800_000_000_000.0
        let now = start + 5000
        let active = FocusSnapshot(phase: .running, mode: .countUp, minutes: 25, revision: 1,
                                   serverNow: now, taskLabel: "项目", canStart: false,
                                   round: .init(id: "round", elapsedMs: 2000, runningSince: start))
        #expect(active.menuTime(after: 10) == "00:17")
        #expect(active.action == .pause)
        let paused = FocusSnapshot(phase: .paused, mode: .countdown, minutes: 25, revision: 2,
                                   serverNow: now, taskLabel: "项目", canStart: false,
                                   round: .init(id: "round", elapsedMs: 7000, runningSince: nil))
        #expect(paused.menuTime(after: 100) == "24:53")
        #expect(paused.action == .resume)
    }

    @Test
    func badgeChangesWhileDisplayedTimeStaysTheSame() {
        let now = 1_800_000_000_000.0
        let running = FocusSnapshot(phase: .running, mode: .countUp, minutes: 25, revision: 1,
                                    serverNow: now, taskLabel: "", canStart: false,
                                    round: .init(id: "round", elapsedMs: 2000, runningSince: now))
        let paused = FocusSnapshot(phase: .paused, mode: .countUp, minutes: 25, revision: 2,
                                   serverNow: now + 250, taskLabel: "", canStart: false,
                                   round: .init(id: "round", elapsedMs: 2250, runningSince: nil))
        let activeDisplay = FocusMenuDisplay(snapshot: running, secondsSinceSync: 0.25, offline: false)
        let pausedDisplay = FocusMenuDisplay(snapshot: paused, secondsSinceSync: 20, offline: false)
        let offlineDisplay = FocusMenuDisplay(snapshot: paused, secondsSinceSync: 20, offline: true)
        #expect(activeDisplay.time == "00:02")
        #expect(pausedDisplay.time == activeDisplay.time)
        #expect(offlineDisplay.time == pausedDisplay.time)
        #expect(activeDisplay.badge == .running)
        #expect(pausedDisplay.badge == .paused)
        #expect(offlineDisplay.badge == .offline)
        #expect(activeDisplay.accessibilityLabel == "专注计时中 00:02")
        #expect(pausedDisplay.accessibilityLabel == "专注已暂停 00:02")
        #expect(offlineDisplay.accessibilityLabel == "账号计时离线 00:02")
    }

    @Test
    func formatsZeroAndLongDurations() {
        let now = 1_800_000_000_000.0
        let countdown = FocusSnapshot(phase: .running, mode: .countdown, minutes: 1, revision: 1,
                                       serverNow: now, taskLabel: "", canStart: false,
                                       round: .init(id: "round", elapsedMs: 59_800, runningSince: now))
        #expect(countdown.menuTime(after: 0) == "00:01")
        #expect(countdown.menuTime(after: 1) == "00:00")
        let long = FocusSnapshot(phase: .paused, mode: .countUp, minutes: 25, revision: 2,
                                 serverNow: now, taskLabel: "", canStart: false,
                                 round: .init(id: "round", elapsedMs: 3_661_000, runningSince: nil))
        #expect(long.menuTime(after: 1) == "1:01:01")
    }

    @Test(arguments: [FocusSnapshot.Phase.idle, .review])
    func showsMonogramWhenThereIsNoActiveRound(phase: FocusSnapshot.Phase) {
        let snapshot = FocusSnapshot(phase: phase, mode: .countUp, minutes: 25, revision: 1,
                                     serverNow: 1_800_000_000_000.0, taskLabel: "", canStart: false,
                                     round: nil)
        let display = FocusMenuDisplay(snapshot: snapshot, secondsSinceSync: 0, offline: false)
        #expect(display.time == nil)
        #expect(display.badge == nil)
        #expect(display.accessibilityLabel == "面经台快捷入口")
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
