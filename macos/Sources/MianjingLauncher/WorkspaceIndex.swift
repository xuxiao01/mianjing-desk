import Foundation
import SQLite3
import CryptoKit

// Short-lived connections. The Codex database is always opened read-only.
private final class LocalDatabase {
    private let db: OpaquePointer

    init(_ url: URL, readOnly: Bool = false) throws {
        var connection: OpaquePointer?
        let flags = readOnly ? SQLITE_OPEN_READONLY : SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE
        guard let dir = realpath(url.deletingLastPathComponent().path, nil) else { throw EvidenceError.invalid }
        defer { free(dir) }
        let path = String(cString: dir) + "/" + url.lastPathComponent
        guard sqlite3_open_v2(path, &connection, flags | SQLITE_OPEN_NOFOLLOW, nil) == SQLITE_OK,
              let connection else {
            sqlite3_close(connection)
            throw EvidenceError.invalid
        }
        db = connection
        sqlite3_busy_timeout(db, 1200)
    }
    deinit { sqlite3_close(db) }

    func run(_ sql: String, _ params: [String] = [], row: (([String]) throws -> Void)? = nil) throws {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { throw EvidenceError.invalid }
        defer { sqlite3_finalize(statement) }
        for (i, value) in params.enumerated() {
            let copy = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
            guard sqlite3_bind_text(statement, Int32(i + 1), value, -1, copy) == SQLITE_OK else {
                throw EvidenceError.invalid
            }
        }
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW:
                try Task.checkCancellation()
                try row?((0..<sqlite3_column_count(statement)).map {
                    sqlite3_column_text(statement, $0).map { String(cString: $0) } ?? ""
                })
            case SQLITE_DONE: return
            default: throw EvidenceError.invalid
            }
        }
    }

    func transaction(_ work: () throws -> Void) throws {
        try run("BEGIN IMMEDIATE")
        do {
            try work()
            try Task.checkCancellation()
            try run("COMMIT")
        } catch {
            try? run("ROLLBACK")
            throw error
        }
    }
}

struct WorkspaceCounts: Codable {
    var threads = 0, messages = 0, projects = 0
    var bytes: Int64 = 0
    var updated: Int64 = 0
}

private struct SessionFile {
    let id: String
    let url: URL
    let cwd: URL
    let title: String?
}

private struct FileStamp: Equatable {
    let key: String
    let size: Int64
    let modified: String
    init(_ file: FileHandle, _ url: URL) throws {
        var info = stat(), path = stat()
        guard fstat(file.fileDescriptor, &info) == 0, lstat(url.path, &path) == 0,
              (info.st_mode & S_IFMT) == S_IFREG, path.st_ino == info.st_ino,
              path.st_dev == info.st_dev else { throw EvidenceError.invalid }
        key = "\(info.st_dev):\(info.st_ino):\(info.st_birthtimespec.tv_sec):\(info.st_birthtimespec.tv_nsec)"
        size = info.st_size
        modified = "\(info.st_mtimespec.tv_sec):\(info.st_mtimespec.tv_nsec)"
    }
}

private struct MessageReader {
    let iso = ISO8601DateFormatter()
    let plain = ISO8601DateFormatter()
    init() { iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds] }
    enum Line {
        case subagent
        case message(Int64, String, String, String)
    }
    func parse(_ data: Data) -> Line? {
        guard let row = try? JSONSerialization.jsonObject(with: data) as? [String:Any],
              let type = row["type"] as? String, let payload = row["payload"] as? [String:Any] else { return nil }
        if type == "session_meta", let source = payload["source"] as? [String:Any],
           source["subagent"] != nil { return .subagent }
        guard let (role, text) = CodexEvidence.visibleMessage(type, payload),
              let stamp = row["timestamp"] as? String,
              let date = iso.date(from: stamp) ?? plain.date(from: stamp) else { return nil }
        return .message(Int64((date.timeIntervalSince1970 * 1000).rounded()), type, role, text)
    }
}

// Owned by a single worker. No text column: look up the original bytes only on demand.
final class WorkspaceIndex {
    let home: URL
    private let db: LocalDatabase
    private let location: URL
    private let reader = MessageReader()
    private(set) var scannedBytes: Int64 = 0
    private var projects = [String: String]()

    init(home: URL, directory: URL) throws {
        self.home = home.standardizedFileURL.resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        location = directory.resolvingSymlinksInPath().appendingPathComponent("workspace.sqlite")
        db = try LocalDatabase(location)
        try db.run("PRAGMA foreign_keys=ON")
        try db.run("""
        CREATE TABLE IF NOT EXISTS files (
          id TEXT PRIMARY KEY, identity TEXT, modified TEXT, cursor INTEGER, since INTEGER, tail TEXT, excluded INTEGER
        )
        """)
        try db.run("""
        CREATE TABLE IF NOT EXISTS messages (
          thread TEXT REFERENCES files(id) ON DELETE CASCADE, at INTEGER, pos INTEGER, bytes INTEGER,
          role TEXT, source TEXT, PRIMARY KEY(thread,pos)
        ) WITHOUT ROWID
        """)
        try db.run("CREATE INDEX IF NOT EXISTS lookup ON messages(thread,at)")
        try db.run("CREATE TABLE IF NOT EXISTS projects (path TEXT PRIMARY KEY, canonical TEXT)")
        try db.run("SELECT path,canonical FROM projects") { self.projects[$0[0]] = $0[1] }
    }

    private func sessions(_ since: Int64, _ until: Int64, named: Bool = false) throws -> [SessionFile] {
        let catalog = try LocalDatabase(home.appendingPathComponent("state_5.sqlite"), readOnly: true)
        var files: [SessionFile] = []
        var column = "NULL"
        if named {
            try catalog.run("PRAGMA table_info(threads)") { if $0[1] == "name" { column = "name" } }
        }
        try catalog.run("SELECT id,cwd,rollout_path," + column + " FROM threads WHERE updated_at >= ? AND created_at <= ?",
                        [String(since / 1000 - 1), String(until / 1000 + 1)]) { row in
            guard !row[0].isEmpty, row[1].hasPrefix("/"), row[2].hasPrefix("/") else { return }
            let url = URL(fileURLWithPath: row[2]).standardizedFileURL.resolvingSymlinksInPath()
            guard ["sessions","archived_sessions"].contains(where: {
                url.path.hasPrefix(self.home.appendingPathComponent($0).path + "/")
            }), url.pathExtension == "jsonl", url.lastPathComponent.hasPrefix("rollout-"),
                FileManager.default.fileExists(atPath: url.path) else { return }
            files.append(SessionFile(id: CodexEvidence.hash(row[0]), url: url,
                                     cwd: URL(fileURLWithPath: row[1]).resolvingSymlinksInPath(), title: try CodexEvidence.title(row[3])))
        }
        return files
    }

    private func open(_ session: SessionFile) throws -> FileHandle {
        guard session.url.resolvingSymlinksInPath().path == session.url.path else { throw EvidenceError.invalid }
        let fd = Darwin.open(session.url.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else { throw EvidenceError.invalid }
        return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    }

    // A short checkpoint detects truncate-and-regrow between two observations.
    private func checkpoint(_ file: FileHandle, _ end: Int64) throws -> String {
        let start = max(0, end - 256)
        try file.seek(toOffset: UInt64(start))
        let data = try file.read(upToCount: Int(end - start)) ?? Data()
        return Data(SHA256.hash(data: data)).base64EncodedString()
    }

    private func refresh(_ session: SessionFile, file: FileHandle, stamp: FileStamp, since: Int64) throws -> Bool {
        var cursor: Int64 = 0
        var previous: [String] = []
        try db.run("SELECT identity,modified,cursor,since,tail,excluded FROM files WHERE id=?", [session.id]) {
            previous = $0
        }
        if !previous.isEmpty, previous[0] == stamp.key, let end = Int64(previous[2]), end <= stamp.size,
           let covered = Int64(previous[3]), covered <= since {
            if stamp.size == end && stamp.modified == previous[1] { return previous[5] == "0" }
            if stamp.size > end, end > 0, try checkpoint(file, end) == previous[4] {
                if previous[5] == "1" { return false }
                cursor = end
            }
        }
        var excluded = false
        let lower = cursor > 0 ? Int64(previous[3])! : since
        try db.transaction {
            if cursor == 0 {
                try db.run("DELETE FROM files WHERE id=?", [session.id])
                try db.run("INSERT INTO files(id,identity,since) VALUES(?,?,?)", [session.id, stamp.key, String(lower)])
            }
            try file.seek(toOffset: UInt64(cursor))
            var remaining = stamp.size - cursor
            var partial = Data()
            while remaining > 0 && !excluded {
                try Task.checkCancellation()
                guard let chunk = try file.read(upToCount: Int(min(remaining, 512 * 1024))), !chunk.isEmpty
                    else { throw EvidenceError.invalid }
                scannedBytes += Int64(chunk.count)
                remaining -= Int64(chunk.count)
                var start = chunk.startIndex
                while start < chunk.endIndex {
                    try Task.checkCancellation()
                    let end = chunk[start...].firstIndex(of: 10) ?? chunk.endIndex
                    partial.append(chunk[start..<end])
                    guard partial.count < 64 * 1024 * 1024 else { throw EvidenceError.oversized }
                    if end == chunk.endIndex { break }
                    switch reader.parse(partial) {
                    case .subagent:
                        excluded = true
                        try db.run("DELETE FROM messages WHERE thread=?", [session.id])
                    case let .message(at, type, role, _) where at >= lower:
                        try db.run("INSERT INTO messages VALUES(?,?,?,?,?,?)",
                                   [session.id, String(at), String(cursor), String(partial.count), role, type])
                    default: break
                    }
                    cursor += Int64(partial.count + 1)
                    partial.removeAll(keepingCapacity: partial.count < 65536)
                    start = end + 1
                    if excluded { cursor = stamp.size; break }
                }
            }
            // Never advance past an incomplete JSONL line.
            let tail = try checkpoint(file, cursor)
            let after = try FileStamp(file, session.url)
            guard after == stamp || (after.key == stamp.key && after.size > stamp.size) else {
                throw EvidenceError.invalid
            }
            try db.run("UPDATE files SET modified=?,cursor=?,tail=?,excluded=? WHERE id=?",
                       [stamp.modified, String(cursor), tail, excluded ? "1" : "0", session.id])
        }
        return !excluded
    }

    func update(since: Int64, now: Int64) throws -> WorkspaceCounts {
        let files = try sessions(since, now)
        let ids = Set(files.map(\.id))
        var stale = Set<String>()
        try db.run("SELECT id FROM files") {
            if !ids.contains($0[0]) { stale.insert($0[0]) }
        }
        // An on-demand historical file may be older than the background window.
        if !stale.isEmpty {
            let catalog = try LocalDatabase(home.appendingPathComponent("state_5.sqlite"), readOnly: true)
            try catalog.run("SELECT id,rollout_path FROM threads WHERE updated_at < ?", [String(since / 1000 - 1)]) {
                let id = CodexEvidence.hash($0[0])
                if stale.contains(id), FileManager.default.fileExists(atPath: $0[1]) { stale.remove(id) }
            }
            try db.transaction {
                for id in stale { try db.run("DELETE FROM files WHERE id=?", [id]) }
            }
        }
        for session in files {
            try Task.checkCancellation()
            let file = try open(session)
            defer { try? file.close() }
            _ = try refresh(session, file: file, stamp: FileStamp(file, session.url), since: since)
        }
        var counts = WorkspaceCounts()
        try db.run("SELECT count(DISTINCT thread),count(*) FROM messages") {
            counts.threads = Int($0[0]) ?? 0
            counts.messages = Int($0[1]) ?? 0
        }
        counts.projects = Set(projects.values).count
        counts.bytes = Int64(try location.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0)
        counts.updated = now
        return counts
    }

    func indexProjects(_ roots: [URL]) throws {
        let fm = FileManager.default
        let skip: Set<String> = ["node_modules", "venv", "dist", "build", "Pods", "vendor",
                                  "target", "DerivedData", "coverage", "Library", "Caches"]
        var found = [String:String]()
        for root in roots {
            try Task.checkCancellation()
            let base = root.standardizedFileURL.resolvingSymlinksInPath()
            guard base.path == root.standardizedFileURL.path, base.path != "/", fm.isReadableFile(atPath: base.path),
                  let entries = fm.enumerator(at: base, includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey],
                                              options: [.skipsHiddenFiles, .skipsPackageDescendants]) else {
                throw EvidenceError.invalid
            }
            if fm.fileExists(atPath: base.appendingPathComponent(".git").path) {
                found[base.path] = CodexEvidence.repository(base).path
            }
            for case let url as URL in entries {
                try Task.checkCancellation()
                if skip.contains(url.lastPathComponent) { entries.skipDescendants(); continue }
                let info = try? url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
                guard info?.isDirectory == true, info?.isSymbolicLink != true else { continue }
                if fm.fileExists(atPath: url.appendingPathComponent(".git").path) {
                    found[url.path] = CodexEvidence.repository(url).path
                    entries.skipDescendants()
                }
            }
        }
        try db.transaction {
            try db.run("DELETE FROM projects")
            for (path, canonical) in found {
                try db.run("INSERT INTO projects VALUES(?,?)", [path,canonical])
            }
        }
        projects = found
    }

    private func project(_ cwd: URL) -> URL {
        var folder = cwd
        while folder.path != "/" && !folder.path.isEmpty {
            if let path = projects[folder.path] { return URL(fileURLWithPath: path) }
            folder.deleteLastPathComponent()
        }
        return CodexEvidence.repository(cwd)
    }

    func read(_ job: AnalysisRequest) throws -> [[Evidence]] {
        try job.validate()
        var events = Set<Evidence>()
        var total = 0
        for session in try sessions(job.fromMs, job.toMs, named: job.version == 2) {
            try Task.checkCancellation()
            let file = try open(session)
            defer { try? file.close() }
            let stamp = try FileStamp(file, session.url)
            guard try refresh(session, file: file, stamp: stamp, since: job.fromMs) else { continue }
            let cwd = project(session.cwd)
            let label = String(try CodexEvidence.redact(cwd.lastPathComponent).prefix(48))
            let project = CodexEvidence.hash(cwd.path)
            var primary = Set<Evidence>(), fallback = Set<Evidence>()
            var bytes = 0
            try db.run("SELECT at,pos,bytes,role,source FROM messages WHERE thread=? AND at>=? AND at<?",
                       [session.id, String(job.fromMs), String(job.toMs)]) { row in
                guard let at = Int64(row[0]), job.spans.contains(where: { at >= $0[0] && at < $0[1] }) else { return }
                guard let pos = UInt64(row[1]), let length = Int(row[2]), length > 0, length <= 67108864
                    else { throw EvidenceError.invalid }
                try file.seek(toOffset: pos)
                guard let data = try file.read(upToCount: length), data.count == length,
                      case let .message(stamp, type, role, message) = self.reader.parse(data),
                      stamp == at, role == row[3], type == row[4] else { throw EvidenceError.invalid }
                guard message.utf8.count < 128000 else { throw EvidenceError.oversized }
                let text = try CodexEvidence.redact(message)
                guard !text.isEmpty else { return }
                guard text.utf8.count < 30000 else { throw EvidenceError.oversized }
                let event = Evidence(at: at, thread: session.id, project: project, label: label, role: role, text: text, threadTitle: role == "user" ? session.title : nil)
                if type == "event_msg" { primary.insert(event) } else { fallback.insert(event) }
                bytes += text.utf8.count
                guard bytes <= 2_000_000, primary.count + fallback.count <= 8000 else { throw EvidenceError.oversized }
            }
            let after = try FileStamp(file, session.url)
            guard stamp == after || (stamp.key == after.key && after.size > stamp.size) else { throw EvidenceError.invalid }
            let selected = primary.contains(where: { $0.role == "user" }) ? primary : fallback
            for e in selected where events.insert(e).inserted { total += e.text.utf8.count }
            guard total <= 1_000_000, events.count <= 4000 else { throw EvidenceError.oversized }
        }
        return try CodexEvidence.batches(events, version: job.version)
    }
}
