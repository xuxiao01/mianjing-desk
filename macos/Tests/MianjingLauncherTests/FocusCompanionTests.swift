import Foundation
import Testing
@testable import MianjingLauncher

struct FocusCompanionTests {
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    @Test
    func timerDisplayUsesWholeSecondsAndBrowserTimestamps() {
        let since = start.timeIntervalSince1970 * 1000
        #expect(snapshot(.running, since: since).menuTime(at: start + 75) == "▶ 01:15")
        #expect(snapshot(.paused, elapsed: 3_612_000).menuTime(at: start + 75) == "Ⅱ 1:00:12")
        #expect(snapshot(.running, mode: .countdown, since: since).menuTime(at: start + 0.01) == "▶ 25:00")
        #expect(snapshot(.running, mode: .countdown, since: since).menuTime(at: start + 1501) == "▶ 00:00")
        #expect(snapshot(.review).menuTime(at: start) == nil)
        #expect(snapshot(.review).action == nil)
    }

    @Test
    @MainActor
    func approvalOriginAndOneActiveClient() throws {
        let nonce = UUID()
        let pairing = try #require(
            FocusPairing(url: URL(string: "mianjing-launcher://timer/connect?site=local&nonce=\(nonce)")!)
        )
        let companion = FocusCompanion()
        #expect(companion.offer(pairing, at: start))
        #expect(companion.awaitingApproval)
        #expect(companion.pair(site: .local, nonce: nonce, at: start).status == 202)
        companion.approve(at: start)
        #expect(companion.pair(site: .production, nonce: nonce, at: start).token == nil)
        #expect(companion.pair(site: .local, nonce: UUID(), at: start).token == nil)
        let token = try #require(companion.pair(site: .local, nonce: nonce, at: start).token)
        let client = UUID()
        #expect(companion.authorize(site: .local, token: token, client: client, at: start) == 200)
        companion.sync(FocusSync(client: client, state: snapshot(.idle), revision: 1, commandId: nil),
                       at: start)
        #expect(companion.authorize(site: .local, token: token, client: UUID(), at: start) == 409)
        #expect(companion.authorize(site: .production, token: token, client: client, at: start) == 401)
        #expect(companion.timeRecordsURL.path == "/time-records")
        #expect(!companion.offer(pairing, at: start))

        companion.leave(client, forget: false)
        #expect(!companion.connected)
        #expect(companion.authorize(site: .local, token: token, client: UUID(), at: start) == 200)
        companion.sync(FocusSync(client: client, state: snapshot(.idle), revision: 0, commandId: nil),
                       at: start)
        companion.expire(at: start + 17)
        #expect(!companion.connected)
        companion.detach(forget: true)
        #expect(companion.authorize(site: .local, token: token, client: client, at: start + 17) == 401)
    }

    @Test
    @MainActor
    func commandRequiresBrowserAcknowledgementAndIsNeverRedelivered() throws {
        let nonce = UUID()
        let pairing = try #require(
            FocusPairing(url: URL(string: "mianjing-launcher://timer/connect?site=local&nonce=\(nonce)")!)
        )
        let companion = FocusCompanion()
        _ = companion.offer(pairing, at: start)
        companion.approve(at: start)
        _ = companion.pair(site: .local, nonce: nonce, at: start)
        let client = UUID()
        companion.sync(FocusSync(client: client, state: snapshot(.idle), revision: 1, commandId: nil),
                       at: start)
        var delivered: [FocusCommand] = []
        companion.wait(id: UUID()) { if let incoming = $0 { delivered.append(incoming) } }
        companion.sendAction(at: start)
        companion.sendAction(at: start)
        companion.wait(id: UUID()) { if let incoming = $0 { delivered.append(incoming) } }
        #expect(companion.snapshot?.phase == .idle)
        #expect(companion.waitingForCommand)
        #expect(delivered.count == 1)
        let command = try #require(delivered.first)
        #expect(command.action == .start)
        #expect(command.revision == 1)
        companion.sync(FocusSync(client: client, state: snapshot(.running, since: 1), revision: 2,
                                 commandId: command.id), at: start)
        companion.sync(FocusSync(client: client, state: snapshot(.idle), revision: 1, commandId: nil),
                       at: start)
        #expect(companion.snapshot?.phase == .running)
        #expect(!companion.waitingForCommand)
        #expect(!companion.commandFailed)
        companion.sendAction(at: start)
        companion.expire(at: start + 6)
        #expect(companion.commandFailed)
        #expect(!companion.waitingForCommand)
    }

    @Test
    func parsingRejectsAmbiguousRequests() {
        let head = "POST /v1/pair HTTP/1.1\r\nHost: 127.0.0.1:53147\r\n"
        if case .complete(let request) = parse(head + "Content-Length: 2\r\n\r\n{}") {
            #expect(request.path == "/v1/pair")
            #expect(request.body == Data("{}".utf8))
        } else {
            Issue.record("Expected complete request")
        }
        if case .incomplete = parse(head + "Content-Length: 2\r\n\r\n{") {} else {
            Issue.record("Expected incomplete body")
        }
        for headers in [
            "Content-Length: 0\r\ncontent-length: 0\r\n",
            "Transfer-Encoding: chunked\r\n",
            "Content-Length: 9000\r\n",
        ] {
            if case .invalid = parse(head + headers + "\r\n") {} else {
                Issue.record("Expected invalid framing")
            }
        }
        #expect(FocusSite(origin: "http://localhost:5175") == nil)
        #expect(FocusPairing(url: URL(string: "mianjing-launcher://timer/connect?site=other&nonce=\(UUID())")!) == nil)
    }

    private func parse(_ raw: String) -> BridgeRequest.ParseResult {
        BridgeRequest.parse(Data(raw.utf8), limit: 8192)
    }

    private func snapshot(_ phase: FocusSnapshot.Phase, mode: FocusSnapshot.Mode = .countUp,
                          elapsed: Double = 0, since: Double? = nil) -> FocusSnapshot {
        FocusSnapshot(phase: phase, mode: mode, targetMs: 1_500_000, elapsedMs: elapsed,
                      runningSince: since, label: "任务", canStart: phase == .idle)
    }
}
