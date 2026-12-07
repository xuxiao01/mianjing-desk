import CryptoKit
import Foundation
import Security

enum FocusSite {
    case production, local

    static var current: Self {
        ProcessInfo.processInfo.arguments.contains("--local") ? .local : .production
    }

    var web: URL {
        switch self {
        case .production: LauncherAction.baseURL
        case .local: URL(string: "http://127.0.0.1:5178/")!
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
        case .local: "local"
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
        return seconds >= 3600
            ? String(format: "%lld:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60)
            : String(format: "%02d:%02d", seconds / 60, seconds % 60)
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
        config.timeoutIntervalForResource = 10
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
            } catch {
                guard self.token == token, !working else { return }
                failed(error)
            }
        }
    }

    func menuDisplay() -> FocusMenuDisplay {
        FocusMenuDisplay(snapshot: snapshot,
                         secondsSinceSync: max(0, ProcessInfo.processInfo.systemUptime - syncedAt),
                         offline: offline)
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
