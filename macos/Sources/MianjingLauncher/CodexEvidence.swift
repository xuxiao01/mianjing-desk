import Foundation
import CryptoKit
import SQLite3

struct AnalysisRequest: Decodable {
    let id: String
    let ticket: String
    let revision: Int
    let roundId: String
    let fromMs: Int64
    let toMs: Int64
    let spans: [[Int64]]
    var version: Int? = nil
    var selective: Bool? = nil
    var compact: Bool? = nil
    var retryKeys: [String]? = nil

    func validate() throws {
        if let keys = retryKeys {
            guard selective == true, !keys.isEmpty, keys.count <= 4000, Set(keys).count == keys.count,
                  keys.allSatisfy({ $0.utf8.count == 64 && $0.allSatisfy { $0.isHexDigit } })
            else { throw EvidenceError.invalid }
        }
        guard UUID(uuidString: id) != nil, fromMs > 0, toMs > fromMs, toMs - fromMs <= 86_400_000,
              !spans.isEmpty, spans.allSatisfy({ $0.count == 2 && $0[0] >= fromMs &&
                  $0[1] <= toMs && $0[1] > $0[0] }) else { throw EvidenceError.invalid }
    }
}

enum EvidenceError: Error { case invalid, oversized }

struct Evidence: Encodable, Hashable {
    let at: Int64
    let thread: String
    let project: String
    let label: String
    let role: String
    let text: String
    var threadTitle: String? = nil
    var replyChars: Int? = nil
}

enum CodexEvidence {
    static func title(_ raw: String) throws -> String? {
        guard !raw.isEmpty, raw.utf8.count <= 4096 else { return nil }
        let safe = try redact(raw)
        return safe.isEmpty ? nil : String(safe.unicodeScalars.prefix(80))
    }

    static func hash(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private static let filters = [
        #"(?is)-----BEGIN [^-]*PRIVATE KEY-----.*?(?:-----END [^-]*PRIVATE KEY-----|\z)"#,
        #"(?s)\x60{3}.*?(?:\x60{3}|\z)"#,
        #"(?im)^.*(?:pass(?:word|wd)?\b|secret|token|authorization|bearer|api[-_ ]?key|cookie|密码|密钥|口令|验证码|身份证|手机号|access[-_ ]?key).*$"#,
        #"(?i)(?:https?://|postgres(?:ql)?://|mysql://|file:|/(?:Users|home|private|var|tmp|etc|opt)/|~/)\S+"#,
        #"(?i)(?<![\w.+-])[\w.+-]+@[\w.-]+\.\w+|\d{7,}|(?:sk-|gh[pousr]_|mjf_)[\w-]+|[a-zA-Z0-9_+/.=-]{28,}"#,
        #"(?im)^\s*(?:import |export |const |function |def |class |<[^>]+>|[$>]\s|Traceback |at \w+\.|[{}]).*$"#
    ]
    private static let compiledFilters = Result { try filters.map { try NSRegularExpression(pattern: $0) } }
    static func redact(_ source: String) throws -> String {
        var s = source
        for exp in try compiledFilters.get() {
            s = exp.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: " [已过滤] ")
        }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // Some Codex versions write only response_item. Never read reasoning,
    // tool payloads, attachments, or injected environment and instruction blocks.
    static func visibleMessage(_ type: String, _ payload: [String:Any]) -> (String, String)? {
        if type == "event_msg", let kind = payload["type"] as? String,
           ["user_message", "agent_message"].contains(kind), let text = payload["message"] as? String {
            return (kind == "user_message" ? "user" : "assistant", text)
        }
        guard type == "response_item", payload["type"] as? String == "message",
              let role = payload["role"] as? String, ["user", "assistant"].contains(role),
              let parts = payload["content"] as? [[String:Any]] else { return nil }
        if let phase = payload["phase"] as? String, phase != "final_answer" { return nil }
        let kind = role == "user" ? "input_text" : "output_text"
        let text = parts.compactMap { part -> String? in
            guard part["type"] as? String == kind, let value = part["text"] as? String else { return nil }
            let clean = value.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !clean.hasPrefix("<"), !clean.hasPrefix("# AGENTS.md") else { return nil }
            if clean.hasPrefix("# Files mentioned by the user:") {
                guard let marker = clean.range(of: "## My request:") else { return nil }
                return String(clean[marker.upperBound...])
            }
            return clean
        }.joined(separator: "\n")
        return text.isEmpty ? nil : (role, text)
    }

    static func read(_ job: AnalysisRequest, home: URL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent(".codex")) async throws -> [[Evidence]] {
        try job.validate()
        let root = home.standardizedFileURL.resolvingSymlinksInPath()
        let index = root.appendingPathComponent("state_5.sqlite")
        var db: OpaquePointer?
        guard sqlite3_open_v2(index.path, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else {
            sqlite3_close(db)
            throw EvidenceError.invalid
        }
        defer { sqlite3_close(db) }
        var stmt: OpaquePointer?
        let named = job.version == 2 && sqlite3_table_column_metadata(db, nil, "threads", "name", nil, nil, nil, nil, nil) == SQLITE_OK
        let sql = "SELECT id, cwd, rollout_path, " + (named ? "name" : "NULL") + " FROM threads WHERE created_at <= ? AND updated_at >= ?"
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { throw EvidenceError.invalid }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_int64(stmt, 1, job.toMs / 1000 + 1)
        sqlite3_bind_int64(stmt, 2, job.fromMs / 1000 - 1)
        var events = Set<Evidence>()
        var status = sqlite3_step(stmt)
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        var byteCount = 0
        while status == SQLITE_ROW {
            defer { status = sqlite3_step(stmt) }
            try Task.checkCancellation()
            guard let a = sqlite3_column_text(stmt, 0), let b = sqlite3_column_text(stmt, 1),
                  let c = sqlite3_column_text(stmt, 2) else { continue }
            let hint = try title(sqlite3_column_text(stmt, 3).map { String(cString: $0) } ?? "")
            let thread = hash(String(cString: a))
            let file = URL(fileURLWithPath: String(cString: c)).standardizedFileURL.resolvingSymlinksInPath()
            guard ["sessions","archived_sessions"].contains(where: { file.path.hasPrefix(root.appendingPathComponent($0).path + "/") }),
                  file.pathExtension == "jsonl", file.lastPathComponent.hasPrefix("rollout-"),
                  FileManager.default.fileExists(atPath: file.path) else { continue }
            let cwd = repository(URL(fileURLWithPath: String(cString: b)).resolvingSymlinksInPath())
            let label = String(try redact(cwd.lastPathComponent).prefix(48))
            let project = hash(cwd.path)
            var primary = Set<Evidence>()
            var fallback = Set<Evidence>()
            var bytes = 0
            var subagent = false
            for try await line in file.lines {
                try Task.checkCancellation()
                guard line.contains("event_msg") || line.contains("session_meta") || line.contains("response_item"),
                      let row = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String:Any],
                      let payload = row["payload"] as? [String:Any] else { continue }
                if row["type"] as? String == "session_meta",
                   let source = payload["source"] as? [String:Any], source["subagent"] != nil { subagent = true; break }
                guard let type = row["type"] as? String, ["event_msg", "response_item"].contains(type),
                      let stamp = row["timestamp"] as? String,
                      let date = iso.date(from: stamp) ?? plain.date(from: stamp) else { continue }
                let at = Int64((date.timeIntervalSince1970 * 1000).rounded())
                guard job.spans.contains(where: { at >= $0[0] && at < $0[1] }),
                      let (role, message) = visibleMessage(type, payload) else { continue }
                guard let event = try evidence(job, at: at, thread: thread, project: project, label: label,
                    role: role, message: message, title: hint, phase: payload["phase"] as? String) else { continue }
                if type == "event_msg" { primary.insert(event) } else { fallback.insert(event) }
                bytes += event.text.utf8.count
                guard bytes <= 2_000_000, primary.count + fallback.count <= 8000 else { throw EvidenceError.oversized }
            }
            if subagent { continue }
            // Both encodings can describe the same turn with slightly different timestamps.
            let selected = primary.contains(where: { $0.role == "user" }) ? primary : fallback
            for event in selected where events.insert(event).inserted { byteCount += event.text.utf8.count }
            guard byteCount <= 1_000_000, events.count <= 4000 else { throw EvidenceError.oversized }
        }
        guard status == SQLITE_DONE else { throw EvidenceError.invalid }
        return try batches(events, version: job.version, compact: job.compact == true)
    }

    static func batches(_ events: Set<Evidence>, version: Int? = nil, compact: Bool = false) throws -> [[Evidence]] {
        // Keep a request and its visible replies together within the upload budget.
        let ordered = events.sorted {
            ($0.thread, $0.at, $0.role != "user" ? 1 : 0, $0.text) <
            ($1.thread, $1.at, $1.role != "user" ? 1 : 0, $1.text)
        }
        var batches: [[Evidence]] = [[]]
        var size = 0, userTurns = 0
        var turn: [Evidence] = []
        func flush() throws {
            guard turn.first?.role == "user" else { turn = []; return }
            // A turn can contain many progress updates. Keep just the last substantive reply.
            if compact, turn.count > 2 { turn = [turn[0], turn[turn.count - 1]] }
            let bytes = try JSONEncoder().encode(turn).count
            guard bytes < 90000 else { throw EvidenceError.oversized }
            if size + bytes > 90000 || batches.last!.count + turn.count > 200 || (version == 2 && !compact && userTurns >= 15) {
                batches.append([]); size = 0; userTurns = 0
            }
            batches[batches.count-1] += turn
            userTurns += 1
            size += bytes
            turn = []
        }
        for e in ordered {
            if e.role == "user" || e.thread != turn.last?.thread { try flush() }
            turn.append(e)
        }
        try flush()
        guard batches.count <= 16 else { throw EvidenceError.oversized }
        return batches
    }

    // Keep the wire format in sync with attribution-batches.ts. Display names are mutable.
    static func turnKey(_ turn: [Evidence]) -> String {
        hash(turn.map { event in
            let parts = [event.thread, event.project, String(event.at), event.role, hash(event.text)]
            return (parts + (event.replyChars.map { [String($0)] } ?? [])).joined(separator: ":")
        }.joined(separator: "\n"))
    }

    static func select(_ batches: [[Evidence]], for job: AnalysisRequest) throws
        -> (batches: [[Evidence]], manifest: [String]?) {
        try job.validate()
        guard job.selective == true else { return (batches, nil) }
        let requested = job.retryKeys.map { Set($0) }
        var keys: [String] = [], seen = Set<String>(), output: [[Evidence]] = []
        for batch in batches {
            var selected: [Evidence] = []
            var i = 0
            while i < batch.count {
                let start = i
                guard batch[i].role == "user" else { throw EvidenceError.invalid }
                i += 1
                while i < batch.count && batch[i].role == "assistant" { i += 1 }
                let turn = Array(batch[start..<i])
                guard turn.allSatisfy({ e in e.thread == turn[0].thread &&
                    job.spans.contains { e.at >= $0[0] && e.at < $0[1] }
                }) else { throw EvidenceError.invalid }
                let key = turnKey(turn)
                guard seen.insert(key).inserted else { throw EvidenceError.invalid }
                keys.append(key)
                if requested?.contains(key) ?? true { selected += turn }
            }
            if !selected.isEmpty { output.append(selected) }
        }
        // Missing turns are never replaced with nearby messages or a full upload.
        return (output.isEmpty ? [[]] : output, requested == nil ? keys : nil)
    }

    static func repository(_ start: URL) -> URL {
        var dir = start
        while dir.path != "/" && !dir.path.isEmpty {
            let git = dir.appendingPathComponent(".git")
            var folder: ObjCBool = false
            if FileManager.default.fileExists(atPath: git.path, isDirectory: &folder) {
                if folder.boolValue { return dir }
                guard let info = try? git.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey, .fileSizeKey]),
                      info.isRegularFile == true, info.isSymbolicLink == false,
                      let size = info.fileSize, size < 8192 else { return dir }
                if let data = try? String(contentsOf: git, encoding: .utf8), data.hasPrefix("gitdir: "),
                   let range = data.range(of: "/.git/worktrees/") {
                    return URL(fileURLWithPath: String(data[..<range.lowerBound].dropFirst(8)))
                }
                return dir
            }
            dir.deleteLastPathComponent()
        }
        return start
    }
}
