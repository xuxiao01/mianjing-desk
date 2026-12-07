import Foundation

enum FocusSite: String {
    case local, production

    var origin: String {
        switch self {
        case .local: "http://127.0.0.1:5175"
        case .production: "https://xuxiaoapi.online"
        }
    }

    var timeRecordsURL: URL {
        switch self {
        case .local: URL(string: origin + "/time-records")!
        case .production: LauncherAction.baseURL.appendingPathComponent("time-records")
        }
    }

    init?(origin: String) {
        switch origin {
        case FocusSite.local.origin: self = .local
        case FocusSite.production.origin: self = .production
        default: return nil
        }
    }
}

struct FocusPairing {
    let site: FocusSite
    let nonce: UUID

    init?(url: URL) {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.scheme == "mianjing-launcher", components.host == "timer",
              components.path == "/connect", components.fragment == nil,
              components.user == nil, components.password == nil, components.port == nil,
              let items = components.queryItems, items.count == 2,
              let site = items.first(where: { $0.name == "site" })?.value.flatMap(FocusSite.init(rawValue:)),
              let value = items.first(where: { $0.name == "nonce" })?.value,
              let nonce = UUID(uuidString: value)
        else { return nil }
        self.site = site
        self.nonce = nonce
    }
}

struct FocusSnapshot: Decodable, Equatable {
    enum Phase: String, Decodable { case idle, running, paused, review }
    enum Mode: String, Decodable { case countUp = "count-up", countdown }
    enum Action: String, Encodable { case start, pause, resume, show }
    let phase: Phase
    let mode: Mode
    let targetMs: Double
    let elapsedMs: Double
    let runningSince: Double?
    let label: String?
    let canStart: Bool

    var valid: Bool {
        let maxMs = Double(Int.max / 10_000)
        return (0...maxMs).contains(targetMs) && (0...maxMs).contains(elapsedMs)
            && ((phase == .running) == (runningSince != nil))
            && (runningSince.map { (0...maxMs).contains($0) } ?? true)
    }

    var action: Action? {
        switch phase {
        case .idle: canStart ? .start : nil
        case .running: .pause
        case .paused: .resume
        case .review: nil
        }
    }

    func menuTime(at now: Date) -> String? {
        guard phase == .running || phase == .paused else { return nil }
        let additional = runningSince.map { max(0, now.epochMilliseconds - $0) } ?? 0
        let elapsed = elapsedMs + additional
        let seconds = Int(mode == .countdown
            ? ceil(max(0, targetMs - elapsed) / 1000)
            : floor(elapsed / 1000))
        let clock = seconds >= 3600
            ? String(format: "%lld:%02d:%02d", seconds / 3600, (seconds / 60) % 60, seconds % 60)
            : String(format: "%02d:%02d", seconds / 60, seconds % 60)
        return (phase == .running ? "▶ " : "Ⅱ ") + clock
    }
}

extension Date {
    fileprivate var epochMilliseconds: Double { timeIntervalSince1970 * 1000 }
}

struct FocusCommand: Encodable {
    let id = UUID()
    let action: FocusSnapshot.Action
    let revision: Int
    let expiresAt: Double
}

struct FocusSync: Decodable {
    let client: UUID
    let state: FocusSnapshot
    let revision: Int
    let commandId: UUID?
}

@MainActor
final class FocusCompanion {
    private struct PairingRequest {
        let pairing: FocusPairing
        let deadline: Date
        var token: UUID?
    }

    private struct Binding {
        let site: FocusSite
        let token: UUID
        var client: UUID?
        var lastSeen: Date?
        var departedClient: UUID?
        var revision = -1
    }

    private var pairing: PairingRequest?
    private var binding: Binding?
    private var waiter: (id: UUID, reply: (FocusCommand?) -> Void)?
    private var command: FocusCommand?
    private var delivered = false
    private(set) var snapshot: FocusSnapshot?
    private(set) var commandFailed = false
    var changed: () -> Void = {}

    var awaitingApproval: Bool { pairing != nil && pairing?.token == nil }
    var connected: Bool { binding?.client != nil && snapshot != nil }
    var waitingForCommand: Bool { command != nil }
    var timeRecordsURL: URL { (binding?.site ?? pairing?.pairing.site ?? .production).timeRecordsURL }

    func offer(_ request: FocusPairing, at now: Date = Date()) -> Bool {
        expire(at: now)
        guard !connected else { return false }
        pairing = PairingRequest(pairing: request, deadline: now.addingTimeInterval(60))
        changed()
        return true
    }

    func approve(at now: Date = Date()) {
        expire(at: now)
        guard awaitingApproval, !connected else { return }
        pairing?.token = UUID()
        changed()
    }

    func pair(site: FocusSite, nonce: UUID, at now: Date = Date()) -> (status: Int, token: UUID?) {
        expire(at: now)
        if connected { return (409, nil) }
        guard let pairing, pairing.pairing.site == site, pairing.pairing.nonce == nonce,
              let token = pairing.token
        else { return (202, nil) }
        if binding?.token != token {
            binding = Binding(site: site, token: token)
        }
        return (200, token)
    }

    func authorize(site: FocusSite, token: UUID, client: UUID, at now: Date = Date()) -> Int {
        expire(at: now)
        guard binding?.site == site, binding?.token == token else { return 401 }
        if binding?.departedClient == client { return 409 }
        if let current = binding?.client, current != client { return 409 }
        return 200
    }

    func sync(_ message: FocusSync, at now: Date = Date()) {
        if binding?.client == nil {
            binding?.client = message.client
            binding?.revision = -1
            pairing = nil
            commandFailed = false
        }
        binding?.lastSeen = now
        if let current = binding?.revision, message.revision >= current {
            binding?.revision = message.revision
            snapshot = message.state
        }
        if let command, command.id == message.commandId {
            commandFailed = snapshot?.action == command.action
            self.command = nil
        }
        changed()
    }

    func wait(id: UUID, reply: @escaping (FocusCommand?) -> Void) {
        removeWaiter()
        if let command, !delivered {
            delivered = true
            reply(command)
        } else {
            waiter = (id, reply)
        }
    }

    func removeWaiter(id: UUID? = nil) {
        guard let waiter, id == nil || waiter.id == id else { return }
        self.waiter = nil
        waiter.reply(nil)
    }

    func sendAction(_ requested: FocusSnapshot.Action? = nil, at now: Date = Date()) {
        expire(at: now)
        guard connected, command == nil, let action = requested ?? snapshot?.action,
              let revision = binding?.revision else { return }
        let command = FocusCommand(action: action, revision: revision, expiresAt: now.epochMilliseconds + 5000)
        self.command = command
        delivered = false
        commandFailed = false
        if let waiter {
            self.waiter = nil
            delivered = true
            waiter.reply(command)
        }
        changed()
    }

    func leave(_ client: UUID, forget: Bool) {
        guard binding?.client == client else { return }
        binding?.departedClient = client
        detach(forget: forget)
    }

    func detach(forget: Bool) {
        removeWaiter()
        command = nil
        snapshot = nil
        commandFailed = false
        if forget {
            binding = nil
            pairing = nil
        } else {
            binding?.client = nil
            binding?.lastSeen = nil
        }
        changed()
    }

    func expire(at now: Date) {
        if let deadline = pairing?.deadline, now >= deadline {
            pairing = nil
            changed()
        }
        if let lastSeen = binding?.lastSeen, now.timeIntervalSince(lastSeen) >= 16 {
            detach(forget: false)
        }
        if let pending = command, now.epochMilliseconds >= pending.expiresAt {
            command = nil
            commandFailed = true
            changed()
        }
    }
}
