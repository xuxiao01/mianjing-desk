import Foundation
import SQLite3
import Testing
@testable import MianjingLauncher

struct WorkspaceIndexTests {
    private let start: Int64 = 1_800_000_000_000
    private func line(_ seconds: Int, _ message: String) throws -> Data {
        let stamp = ISO8601DateFormatter().string(from: Date(timeIntervalSince1970: Double(start/1000) + Double(seconds)))
        let row: [String:Any] = ["type":"event_msg", "timestamp":stamp,
                                 "payload":["type":"user_message","message":message]]
        return try JSONSerialization.data(withJSONObject: row) + Data([10])
    }

    @Test func incrementalAndHistoricalLookup() async throws {
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: root) }
        let directory = root.appendingPathComponent("index")
        let sessions = root.appendingPathComponent("sessions")
        try fm.createDirectory(at: sessions, withIntermediateDirectories: true)
        let file = sessions.appendingPathComponent("rollout-study.jsonl")
        let repo = root.appendingPathComponent("projects/study")
        try fm.createDirectory(at: repo.appendingPathComponent(".git"), withIntermediateDirectories: true)
        try fm.createDirectory(at: repo.appendingPathComponent("src"), withIntermediateDirectories: true)
        try fm.createDirectory(at: root.appendingPathComponent("projects/node_modules/fake/.git"), withIntermediateDirectories: true)
        var db: OpaquePointer?
        try #require(sqlite3_open(root.appendingPathComponent("state_5.sqlite").path, &db) == SQLITE_OK)
        defer { sqlite3_close(db) }
        let sql = """
        CREATE TABLE threads(id TEXT,cwd TEXT,rollout_path TEXT,created_at INT,updated_at INT);
        INSERT INTO threads VALUES ('t','\(repo.path)/src','\(file.path)',0,1900000000);
        """
        try #require(sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK)
        let index = try WorkspaceIndex(home: root, directory: directory)
        try index.indexProjects([repo.deletingLastPathComponent().resolvingSymlinksInPath()])
        func job(_ left: Int64) -> AnalysisRequest {
            AnalysisRequest(id: UUID().uuidString, ticket:"t", revision:1, roundId:"r",
                fromMs:left, toMs:left+60000, spans:[[left,left+20000],[left+30000,left+60000]])
        }
        let marker = "ONLY IN ORIGINAL LOG"
        let noise = Data(("{\"type\":\"tool\",\"output\":\"" + String(repeating: "a",count: 8192) + "\"}\n").utf8)
        var data = try line(-800000,"old")
        for _ in 0..<256 { data.append(noise) }
        data += try line(0,marker) + line(25,"pause") + line(30,"resume") + line(60,"excluded")
        try data.write(to: file)
        let begin = Date()
        let first = try index.update(since:start,now:start+70000)
        let built = Date()
        #expect(first.projects == 1)
        #expect(first.messages == 4)
        #expect(index.scannedBytes == data.count)
        let expected = try await CodexEvidence.read(job(start),home:root)
        let before = Date()
        let result = try index.read(job(start))
        print("Synthetic bytes \(data.count), build \(built.timeIntervalSince(begin)), legacy \(before.timeIntervalSince(built)), indexed \(Date().timeIntervalSince(before))")
        #expect(result == expected)
        try #require(sqlite3_exec(db, "ALTER TABLE threads ADD COLUMN name TEXT; UPDATE threads SET name='复习 private@example.com'", nil,nil,nil) == SQLITE_OK)
        var v2 = job(start)
        v2.version = 2
        let legacyV2 = try await CodexEvidence.read(v2, home:root)
        let indexedV2 = try index.read(v2)
        #expect(legacyV2 == indexedV2)
        #expect(indexedV2.first?.first?.threadTitle == "复习  [已过滤]")
        #expect(result[0].map(\.text) == [marker,"resume"])
        #expect(result[0].first?.label == "study")
        #expect(index.scannedBytes == data.count)
        let saved = try Data(contentsOf:directory.appendingPathComponent("workspace.sqlite"))
        #expect(saved.range(of:Data(marker.utf8)) == nil)
        #expect(saved.range(of:Data("private@example.com".utf8)) == nil)
        let handle = try FileHandle(forWritingTo:file)
        try handle.seekToEnd()
        let extra = try line(50,"追加行")
        try handle.write(contentsOf: extra.prefix(15))
        #expect(try index.read(job(start)) == expected)
        try handle.write(contentsOf: extra.dropFirst(15))
        try handle.close()
        #expect(try index.read(job(start))[0].last?.text == "追加行")
        #expect(index.scannedBytes == data.count + 15 + extra.count)
        #expect(try index.read(job(start - 800000000))[0].first?.text == "old")
        var compact = v2
        compact.compact = true
        let reply = String(repeating: "面试", count: 500)
        let answer = try line(2, reply)
        let json = String(decoding: answer, as: UTF8.self).replacingOccurrences(of: "user_message", with: "agent_message")
        try (line(0, "准备简历") + Data(json.utf8)).write(to:file, options:.atomic)
        let indexed = try index.read(compact)
        let direct = try await CodexEvidence.read(compact, home:root)
        #expect(indexed == direct)
        #expect(indexed.first?.last?.text.count == 100)
        #expect(indexed.first?.last?.replyChars == 1000)
        try line(0,"new").write(to:file,options:.atomic)
        #expect(try index.read(job(start))[0].map(\.text) == ["new"])
        let sub = Data("{\"type\":\"session_meta\",\"payload\":{\"source\":{\"subagent\":{}}}}\n".utf8)
        try (sub + line(1,"hidden")).write(to:file)
        #expect(try index.read(job(start)) == [[]])
        try fm.removeItem(at:file)
        #expect(try index.update(since:start,now:start+70000).messages == 0)
    }
}

extension WorkspaceIndexTests {
    @MainActor @Test func grantIsolationPauseAndRevocation() async throws {
        let suite = "x2.test." + UUID().uuidString
        let defaults = try #require(UserDefaults(suiteName: suite))
        let grant = UUID().uuidString
        let key = "x2.workspace.local." + CodexEvidence.hash(grant)
        let fm = FileManager.default
        let base = fm.temporaryDirectory.appendingPathComponent(suite)
        defer {
            defaults.removePersistentDomain(forName: suite)
            try? fm.removeItem(at: base)
        }
        try fm.createDirectory(at: base, withIntermediateDirectories: true)
        let workspace = WorkspaceController(defaults: defaults, home: base, base: base)
        workspace.connect(site: .local, grant: grant)
        workspace.refresh()
        #expect(workspace.report(grant: grant)?.state == "off")
        #expect(!fm.fileExists(atPath: base.appendingPathComponent("X2").path))
        defaults.set(try JSONEncoder().encode(WorkspaceSettings(since: start, roots: [])), forKey: key)
        workspace.connect(site: .production, grant: grant)
        #expect(!workspace.enabled)
        workspace.connect(site: .local, grant: grant)
        #expect(workspace.enabled)
        await workspace.handle(WorkspaceCommand(id: "1", action: .pause))
        workspace.refresh()
        #expect(workspace.report(grant: grant)?.state == "paused")
        #expect(!fm.fileExists(atPath: base.appendingPathComponent("X2").path))
        workspace.disconnect(erase: false)
        workspace.connect(site: .local, grant: grant)
        #expect(workspace.paused)
        await workspace.handle(WorkspaceCommand(id: "2", action: .resume))
        #expect(workspace.enabled)
        workspace.connect(site: .local, grant: UUID().uuidString)
        #expect(!workspace.enabled)
        workspace.connect(site: .local, grant: grant)
        workspace.disconnect(erase: true)
        #expect(defaults.data(forKey:key) == nil)
        #expect(!workspace.enabled)
    }
}
