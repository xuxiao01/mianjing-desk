import Foundation
import Network

// A small HTTP surface for the two trusted web origins, bound to IPv4 loopback.
@MainActor
final class FocusBridgeServer {
    private static let port: NWEndpoint.Port = 53147
    private static let maxRequestBytes = 8192
    private let companion: FocusCompanion
    private var listener: NWListener?
    private var connections: [UUID: NWConnection] = [:]
    var ready: () -> Void = {}

    init(companion: FocusCompanion) {
        self.companion = companion
    }

    func start() {
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: Self.port)
        guard let listener = try? NWListener(using: parameters) else { return }
        self.listener = listener
        listener.stateUpdateHandler = { [weak self] state in
            MainActor.assumeIsolated {
                if case .ready = state { self?.ready() }
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            MainActor.assumeIsolated { self?.accept(connection) }
        }
        listener.start(queue: .main)
    }

    private func accept(_ connection: NWConnection) {
        guard connections.count < 24 else {
            connection.cancel()
            return
        }
        let id = UUID()
        connections[id] = connection
        connection.start(queue: .main)
        receive(id, buffer: Data())
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            self?.close(id)
        }
    }

    private func close(_ id: UUID) {
        connections.removeValue(forKey: id)?.cancel()
        companion.removeWaiter(id: id)
    }

    private func receive(_ id: UUID, buffer: Data) {
        connections[id]?.receive(minimumIncompleteLength: 1, maximumLength: Self.maxRequestBytes) {
            [weak self] data, _, done, error in
            MainActor.assumeIsolated {
                guard let self, self.connections[id] != nil else { return }
                let bytes = buffer + (data ?? Data())
                if bytes.count > Self.maxRequestBytes || error != nil {
                    self.close(id)
                    return
                }
                switch BridgeRequest.parse(bytes, limit: Self.maxRequestBytes) {
                case .complete(let request): self.handle(request, id: id)
                case .invalid: self.reply(id, status: 400)
                case .incomplete:
                    if done { self.close(id) }
                    else { self.receive(id, buffer: bytes) }
                }
            }
        }
    }

    private struct PairBody: Decodable { let nonce: UUID }
    private struct ClientBody: Decodable { let client: UUID }
    private struct EventBody: Encodable { let command: FocusCommand? }

    private func handle(_ request: BridgeRequest, id: UUID) {
        guard request.headers["host"] == "127.0.0.1:53147",
              let origin = request.headers["origin"], let site = FocusSite(origin: origin)
        else {
            reply(id, status: 403)
            return
        }
        let paths = ["/v1/pair", "/v1/sync", "/v1/update", "/v1/leave", "/v1/disconnect"]
        guard paths.contains(request.path) else {
            reply(id, status: 404, origin: origin)
            return
        }
        if request.method == "OPTIONS",
           request.headers["access-control-request-method"] == "POST" {
            reply(id, status: 204, origin: origin)
            return
        }
        guard request.method == "POST", request.headers["content-type"] == "application/json" else {
            reply(id, status: 400, origin: origin)
            return
        }

        let decoder = JSONDecoder()
        if request.path == "/v1/pair" {
            guard let body = try? decoder.decode(PairBody.self, from: request.body) else {
                reply(id, status: 400, origin: origin)
                return
            }
            let result = companion.pair(site: site, nonce: body.nonce)
            let data = result.token.map { Data("{\"token\":\"\($0.uuidString)\"}".utf8) }
            reply(id, status: result.status, origin: origin, body: data)
            return
        }

        guard let bearer = request.headers["authorization"], bearer.hasPrefix("Bearer "),
              let token = UUID(uuidString: String(bearer.dropFirst(7))),
              let body = try? decoder.decode(ClientBody.self, from: request.body)
        else {
            reply(id, status: 401, origin: origin)
            return
        }
        let status = companion.authorize(site: site, token: token, client: body.client)
        guard status == 200 else {
            reply(id, status: status, origin: origin)
            return
        }
        if request.path == "/v1/leave" || request.path == "/v1/disconnect" {
            companion.leave(body.client, forget: request.path == "/v1/disconnect")
            reply(id, status: 204, origin: origin)
            return
        }
        guard let update = try? decoder.decode(FocusSync.self, from: request.body),
              update.revision >= 0, update.state.valid
        else {
            reply(id, status: 400, origin: origin)
            return
        }
        let first = !companion.connected
        companion.sync(update)
        if request.path == "/v1/update" {
            reply(id, status: 204, origin: origin)
            return
        }
        if first {
            reply(id, status: 200, origin: origin, body: Data("{}".utf8))
            return
        }
        companion.wait(id: id) { [weak self] command in
            let data = try? JSONEncoder().encode(EventBody(command: command))
            self?.reply(id, status: 200, origin: origin, body: data)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self] in
            self?.companion.removeWaiter(id: id)
        }
    }

    private func reply(_ id: UUID, status: Int, origin: String? = nil, body: Data? = nil) {
        let reason = [
            200: "OK", 202: "Accepted", 204: "No Content", 400: "Bad Request",
            401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 409: "Conflict",
        ][status] ?? "Error"
        var headers = "HTTP/1.1 \(status) \(reason)\r\nConnection: close\r\n"
        headers += "Content-Length: \(body?.count ?? 0)\r\nCache-Control: no-store\r\n"
        if body != nil { headers += "Content-Type: application/json\r\n" }
        if let origin {
            headers += "Access-Control-Allow-Origin: \(origin)\r\nVary: Origin\r\n"
            headers += "Access-Control-Allow-Methods: POST\r\n"
            headers += "Access-Control-Allow-Headers: Authorization, Content-Type\r\n"
            headers += "Access-Control-Allow-Private-Network: true\r\n"
        }
        let response = Data((headers + "\r\n").utf8) + (body ?? Data())
        connections[id]?.send(content: response, contentContext: .finalMessage, isComplete: true,
                              completion: .contentProcessed { [weak self] _ in
            MainActor.assumeIsolated { self?.close(id) }
        })
    }
}

struct BridgeRequest {
    let method: String
    let path: String
    let headers: [String: String]
    let body: Data

    enum ParseResult {
        case incomplete, invalid, complete(BridgeRequest)
    }

    static func parse(_ bytes: Data, limit: Int) -> ParseResult {
        guard let separator = bytes.range(of: Data("\r\n\r\n".utf8)) else {
            return bytes.count < min(limit, 4096) ? .incomplete : .invalid
        }
        guard separator.lowerBound < 4096,
              let head = String(data: bytes[..<separator.lowerBound], encoding: .ascii)
        else { return .invalid }
        let lines = head.components(separatedBy: "\r\n")
        let top = lines[0].split(separator: " ", omittingEmptySubsequences: false)
        guard top.count == 3, top[2] == "HTTP/1.1" else { return .invalid }
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            let field = line.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            guard field.count == 2, !field[0].isEmpty else { return .invalid }
            let name = field[0].lowercased()
            guard headers[name] == nil else { return .invalid }
            headers[name] = field[1].trimmingCharacters(in: .whitespaces)
        }
        guard headers["transfer-encoding"] == nil,
              let length = Int(headers["content-length"] ?? "0"), length >= 0,
              length <= limit - separator.upperBound
        else { return .invalid }
        let body = bytes.suffix(from: separator.upperBound)
        guard body.count >= length else { return .incomplete }
        guard body.count == length else { return .invalid }
        return .complete(BridgeRequest(method: String(top[0]), path: String(top[1]),
                                        headers: headers, body: body))
    }
}
