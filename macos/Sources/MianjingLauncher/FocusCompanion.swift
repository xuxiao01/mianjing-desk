import CryptoKit
import Foundation
import Security
import OSLog

enum FocusSite {
    case production, local

    static var current: Self {
        ProcessInfo.processInfo.arguments.contains("--local") ? .local : .production
    }

    private var localPort: Int {
        guard let text = ProcessInfo.processInfo.environment["X2_LOCAL_PORT"],
              let port = Int(text), (1024...65535).contains(port) else { return 5178 }
        return port
    }

    var web: URL {
        switch self {
        case .production: LauncherAction.baseURL
        case .local: URL(string: "http://127.0.0.1:\(localPort)/")!
        }
    }

    var api: URL {
        switch self {
        case .production: URL(string: "https://xuxiaoapi.online/api/mianjing/")!
        case .local: web.appendingPathComponent("api/mianjing/")
        }
    }

    var keychainAccount: String {
        switch self {
        case .production: "production"
        case .local: localPort == 5178 ? "local" : "local-\(localPort)"
        }
    }

    var timeRecordsURL: URL { web.appendingPathComponent("time-records") }
}

struct FocusLogin {
    let verifier: String
    let deadline: Date

    static func random() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw FocusFailure.storage
        }
        return base64URL(Data(bytes))
    }

    static func base64URL(_ bytes: Data) -> String {
        bytes.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    func url(site: FocusSite) -> URL {
        let challenge = Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        var url = URLComponents(url: site.web.appendingPathComponent("focus/mac-authorize"),
                                resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "challenge", value: challenge)]
        return url.url!
    }
}

struct FocusSnapshot: Decodable, Equatable {
    enum Phase: String, Decodable { case idle, running, paused, review }
    enum Mode: String, Decodable { case countUp = "count-up", countdown }
    enum Action: String, Encodable { case start, pause, resume }
    struct Round: Decodable, Equatable {
        let id: String
        let elapsedMs: Double
        let runningSince: Double?
    }

    let phase: Phase
    let mode: Mode
    let minutes: Double
    let revision: Int
    let serverNow: Double
    let taskLabel: String
    let canStart: Bool
    let round: Round?
    struct Pending: Decodable, Equatable { let id: String }
    var pending: Pending? = nil
    var aiGrant: String? = nil
    var aiWaiting: Bool? = nil
    var aiJobId: String? = nil
    var workspaceVersion: Int? = nil
    var workspaceCommand: WorkspaceCommand? = nil

    var action: Action? {
        switch phase {
        case .idle: canStart ? .start : nil
        case .running: .pause
        case .paused: .resume
        case .review: nil
        }
    }

    func menuTime(after secondsSinceSync: TimeInterval) -> String? {
        guard (phase == .running || phase == .paused), let round else { return nil }
        let additional = round.runningSince.map {
            max(0, serverNow + secondsSinceSync * 1000 - $0)
        } ?? 0
        let elapsed = round.elapsedMs + additional
        let seconds = Int(mode == .countdown
            ? ceil(max(0, minutes * 60_000 - elapsed) / 1000)
            : floor(elapsed / 1000))
        let clock = seconds >= 3600
            ? String(format: "%lld:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60)
            : String(format: "%02d:%02d", seconds / 60, seconds % 60)
        return (phase == .running ? "▶ " : "Ⅱ ") + clock
    }
}

private enum FocusFailure: Error {
    case storage, rejected(Int, String?), response
}

private struct DeviceKeychain {
    let account: String

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "online.xuxiaoapi.mianjing-launcher.focus",
         kSecAttrAccount as String: account]
    }

    func load() -> String? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func save(_ token: String) throws {
        let attributes = [kSecValueData as String: Data(token.utf8)]
        let status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecSuccess { return }
        guard status == errSecItemNotFound,
              SecItemAdd(query.merging(attributes) { _, rhs in rhs } as CFDictionary, nil) == errSecSuccess
        else { throw FocusFailure.storage }
    }

    func remove() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw FocusFailure.storage }
    }
}

private final class FocusHTTPDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
final class FocusCompanion {
    // Keep timer login independent of retired Codex permissions, even with an old server.
    static var attributionEnabled: Bool { false }

    private struct Envelope<Value: Decodable>: Decodable {
        let success: Bool
        let data: Value?
        let message: String?
    }
    private struct Exchange: Encodable { let verifier: String }
    private struct Credential: Decodable { let token: String }
    private struct Command: Encodable {
        let action: FocusSnapshot.Action
        let revision: Int
        let roundId: String?
    }
    private struct ActionResult: Decodable { let session: FocusSnapshot }
    private struct EmptyResult: Decodable {}

    private let site: FocusSite
    private let keychain: DeviceKeychain
    private let http: URLSession
    private var token: String?
    private var authorization: FocusLogin?
    private var polling = false
    private var analysis: Task<Void, Never>?
    private var activeJob: String?
    private let workspace = WorkspaceController()

    private func stopAnalysis() {
        analysis?.cancel()
        analysis = nil
        activeJob = nil
    }

    private func revokeLocal() {
        stopAnalysis()
        if Self.attributionEnabled, let grant = localGrant {
            workspace.connect(site: site, grant: grant)
            workspace.disconnect(erase: true)
        }
        localGrant = nil
    }
    private var grantKey: String { "x2.attribution." + site.keychainAccount }
    private var localGrant: String? {
        get { UserDefaults.standard.string(forKey: grantKey) }
        set { UserDefaults.standard.set(newValue, forKey: grantKey) }
    }
    var authorized: Bool { Self.attributionEnabled && localGrant != nil && snapshot?.aiGrant == localGrant }
    private var nextPoll = 0.0
    private var syncedAt = 0.0
    private(set) var snapshot: FocusSnapshot?
    private(set) var working = false
    private(set) var offline = false
    private(set) var message: String?
    var changed: () -> Void = {}

    init(site: FocusSite = .current) {
        self.site = site
        keychain = DeviceKeychain(account: site.keychainAccount)
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 120
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        http = URLSession(configuration: config, delegate: FocusHTTPDelegate(), delegateQueue: nil)
    }

    var signedIn: Bool { token != nil }
    var awaitingApproval: Bool { authorization != nil }
    var timeRecordsURL: URL { site.timeRecordsURL }
    var webURL: URL { site.web }

    func start() {
        token = keychain.load()
        offline = false
        changed()
        tick()
    }

    func loginURL() -> URL? {
        do {
            let login = try FocusLogin(verifier: FocusLogin.random(), deadline: Date().addingTimeInterval(300))
            authorization = login
            nextPoll = 0
            message = nil
            changed()
            return login.url(site: site)
        } catch {
            message = "无法启动授权，请重试。"
            changed()
            return nil
        }
    }

    private func pollAuthorization(_ login: FocusLogin) {
        guard !polling, ProcessInfo.processInfo.systemUptime >= nextPoll else { return }
        polling = true
        nextPoll = ProcessInfo.processInfo.systemUptime + 4
        Task {
            defer { polling = false }
            do {
                let body = try JSONEncoder().encode(Exchange(verifier: login.verifier))
                let result: Credential = try await request("focus-devices/exchange", method: "POST", body: body)
                guard authorization?.verifier == login.verifier else { return }
                self.authorization = nil
                try keychain.save(result.token)
                token = result.token
                message = nil
                nextPoll = 0
                changed()
            } catch FocusFailure.rejected(404, _) {
                // Pending browser approval.
            } catch {
                guard authorization?.verifier == login.verifier || authorization == nil else { return }
                message = authorization == nil ? "无法保存授权，请重新登录。" : "等待授权同步…"
                changed()
            }
        }
    }

    func woke() {
        if Self.attributionEnabled { workspace.woke() }
        nextPoll = 0
        tick()
    }

    func tick() {
        if let authorization {
            if authorization.deadline <= Date(), !polling {
                self.authorization = nil
                message = "授权已超时，请重新登录。"
                changed()
            } else {
                pollAuthorization(authorization)
            }
            return
        }
        guard let token, !working, !polling, ProcessInfo.processInfo.systemUptime >= nextPoll else { return }
        polling = true
        nextPoll = ProcessInfo.processInfo.systemUptime + 3
        Task {
            defer { polling = false }
            do {
                let state: FocusSnapshot = try await request("focus-session", token: token)
                guard self.token == token, !working else { return }
                accept(state)
                guard Self.attributionEnabled, state.revision == snapshot?.revision else { return }
                if state.aiGrant != localGrant { revokeLocal(); return }
                guard let grant = localGrant, authorized else { return }
                if state.workspaceVersion != nil {
                    workspace.connect(site: site, grant: grant)
                    if activeJob != state.aiJobId { stopAnalysis() }
                    if let command = state.workspaceCommand {
                        await workspace.handle(command)
                    }
                    guard self.token == token, localGrant == grant else { return }
                    if let report = workspace.report(grant: grant) {
                        let _: EmptyResult? = try? await request("focus-attributions/device/workspace",
                            method: "POST", body: JSONEncoder().encode(report), token: token)
                    }
                    guard self.token == token, localGrant == grant else { return }
                    if state.aiWaiting != true { workspace.refresh() }
                }
                if state.aiWaiting == true, analysis == nil {
                    activeJob = state.aiJobId
                    analysis = Task {
                        defer {
                            if self.activeJob == state.aiJobId { self.analysis = nil; self.activeJob = nil }
                        }
                        try? await self.process(state, token: token, grant: grant)
                    }
                }
            } catch {
                guard self.token == token, !working else { return }
                failed(error)
            }
        }
    }

    func menuTime() -> String? {
        snapshot?.menuTime(after: max(0, ProcessInfo.processInfo.systemUptime - syncedAt))
    }

    func sendAction() {
        guard let token, !working, !offline, let snapshot, let action = snapshot.action else { return }
        working = true
        changed()
        Task {
            defer { working = false; changed(); tick() }
            do {
                let body = try JSONEncoder().encode(Command(action: action, revision: snapshot.revision,
                                                            roundId: snapshot.round?.id))
                let result: ActionResult = try await request("focus-session/actions", method: "POST",
                                                             body: body, token: token)
                guard self.token == token else { return }
                accept(result.session)
            } catch {
                guard self.token == token else { return }
                failed(error)
                nextPoll = 0
            }
        }
    }

    private struct Grant: Codable {
        let grant: String?
        var indexed: Bool? = nil
        var jobId: String? = nil
        var selective: Bool? = nil
        var compact: Bool? = nil
    }
    private struct Receipt: Decodable { let ticket: String? }
    private struct Upload: Encodable {
        let ticket: String
        let grant: String
        let last: Bool
        let failed: Bool
        let events: [Evidence]
        let manifest: [String]?
    }
    func changeAuthorization() {
        guard Self.attributionEnabled, let token, !working else { return }
        let revoke = authorized
        if revoke { revokeLocal() }
        working = true
        changed()
        Task {
            defer { working = false; changed(); nextPoll = 0 }
            do {
                let result: Grant = try await request("focus-attributions/device/grant",
                    method: revoke ? "DELETE" : "POST", token: token)
                guard self.token == token else { return }
                localGrant = result.grant
                snapshot?.aiGrant = result.grant
            } catch {
                message = "归因授权未同步，请检查网络或在网页撤销。"
            }
        }
    }

    // Only a random job identifier, durations and counts. Never log evidence or credentials.
    private static let analysisLog = Logger(subsystem: "work.xuxiao.mianjing", category: "focus-analysis")

    private func process(_ state: FocusSnapshot, token: String, grant: String) async throws {
        guard state.phase == .review, let pending = state.pending,
              let job: AnalysisRequest = try await requestOptional("focus-attributions/device/claim",
                method: "POST", body: JSONEncoder().encode(Grant(grant: grant, indexed: workspace.enabled, jobId: state.aiJobId, selective: true, compact: true)), token: token),
              state.revision == job.revision, pending.id == job.roundId,
              self.token == token, localGrant == grant else { return }
        guard let trace = UUID(uuidString: job.id)?.uuidString.lowercased() else { return }
        let started = ProcessInfo.processInfo.systemUptime
        func elapsed() -> Int { Int((ProcessInfo.processInfo.systemUptime - started) * 1000) }
        var readMs = 0, prepareMs = 0, uploadMs = 0, uploadBytes = 0, retries = 0
        defer {
            Self.analysisLog.info("job=\(trace, privacy: .public) readMs=\(readMs) prepareMs=\(prepareMs) uploadMs=\(uploadMs) bytes=\(uploadBytes) retries=\(retries) clientMs=\(elapsed())")
        }
        var ticket = job.ticket
        var batches: [[Evidence]]
        var manifest: [String]?
        let failed: Bool
        do {
            try Task.checkCancellation()
            if state.workspaceVersion != nil {
                guard job.id == state.aiJobId else { return }
                batches = try await workspace.read(job)
            } else {
                batches = try await CodexEvidence.read(job)
            }
            readMs = elapsed()
            (batches, manifest) = try CodexEvidence.select(batches, for: job)
            prepareMs = elapsed() - readMs
            failed = false
        }
        catch { batches = [[]]; failed = true }
        for (i, events) in batches.enumerated() {
            try Task.checkCancellation()
            guard self.token == token, localGrant == grant, snapshot?.revision == job.revision,
                  UUID(uuidString: job.id) != nil else { return }
            if state.workspaceVersion != nil {
                let current: FocusSnapshot = try await request("focus-session", token: token)
                try Task.checkCancellation()
                guard current.aiGrant == grant, current.aiJobId == job.id, current.revision == job.revision,
                      current.pending?.id == job.roundId, self.token == token, localGrant == grant else { return }
            }
            let data = Upload(ticket: ticket, grant: grant, last: i == batches.count-1, failed: failed, events: events, manifest: i == 0 ? manifest : nil)
            let endpoint = "focus-attributions/device/" + job.id + "/evidence"
            let encoding = elapsed()
            let payload = try JSONEncoder().encode(data)
            prepareMs += elapsed() - encoding
            uploadBytes += payload.count
            let uploading = elapsed()
            defer { uploadMs += elapsed() - uploading }
            let result: Receipt
            do {
                result = try await request(endpoint, method: "POST", body: payload, token: token)
            } catch let error as URLError where job.selective == true &&
                [.timedOut, .networkConnectionLost].contains(error.code) {
                try Task.checkCancellation()
                guard self.token == token, localGrant == grant else { return }
                retries += 1
                uploadBytes += payload.count
                // Replaying the exact ticket returns the cached acknowledgement.
                result = try await request(endpoint, method: "POST", body: payload, token: token)
            }
            guard let next = result.ticket else { return }
            ticket = next
        }
    }

    func logout() {
        guard let token, !working else { return }
        working = true
        changed()
        Task {
            defer { working = false; changed() }
            do {
                let _: EmptyResult? = try await requestOptional("focus-devices/current", method: "DELETE", token: token)
                try forgetCredential()
            } catch FocusFailure.rejected(401, _) {
                try? forgetCredential()
            } catch {
                message = "暂时无法撤销授权，请联网后重试。"
            }
        }
    }

    private func forgetCredential() throws {
        try keychain.remove()
        revokeLocal()
        token = nil
        snapshot = nil
        offline = false
        message = nil
    }

    private func accept(_ state: FocusSnapshot) {
        if let snapshot, state.revision < snapshot.revision { return }
        snapshot = state
        syncedAt = ProcessInfo.processInfo.systemUptime
        offline = false
        message = nil
        changed()
    }

    private func failed(_ error: Error) {
        switch error {
        case FocusFailure.rejected(401, _):
            try? forgetCredential()
            token = nil
            snapshot = nil
            message = "授权已失效，请重新登录。"
        case FocusFailure.rejected(400, let detail), FocusFailure.rejected(409, let detail):
            message = detail ?? "计时状态已变化。"
        default:
            if Self.attributionEnabled { workspace.disconnect(erase: false) }
            offline = true
            message = "账号计时暂时离线。"
        }
        changed()
    }

    private func request<Value: Decodable>(
        _ path: String, method: String = "GET", body: Data? = nil, token: String? = nil
    ) async throws -> Value {
        let data: Value? = try await requestOptional(path, method: method, body: body, token: token)
        guard let data else { throw FocusFailure.response }
        return data
    }

    private func requestOptional<Value: Decodable>(
        _ path: String, method: String, body: Data? = nil, token: String? = nil
    ) async throws -> Value? {
        var request = URLRequest(url: site.api.appendingPathComponent(path))
        request.httpMethod = method
        if path.hasSuffix("/evidence") { request.timeoutInterval = 110 }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await http.data(for: request)
        guard let status = (response as? HTTPURLResponse)?.statusCode else { throw FocusFailure.response }
        let result = try? JSONDecoder().decode(Envelope<Value>.self, from: data)
        guard status == 200, let result, result.success else {
            throw FocusFailure.rejected(status, result?.message)
        }
        return result.data
    }
}
