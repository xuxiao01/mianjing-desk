import Foundation
import SQLite3
import Testing
@testable import MianjingLauncher

struct CodexEvidenceTests {
    @Test func redactsSecretsAndSource() throws {
        let text = try CodexEvidence.redact("Read notes\npassword: secret123\nsk-sample\nfoo@example.org\n/Users/name/secret\n" + String(repeating:"\u{60}", count:3) + "code")
        #expect(text.contains("Read notes"))
        for secret in ["secret123", "sk-sample", "example.org", "/Users", "code"] {
            #expect(!text.contains(secret))
        }
    }

    @Test func filtersByMessageTimeAndOnlyUsesVisibleTurns() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let dir = root.appendingPathComponent("sessions")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let file = dir.appendingPathComponent("rollout-test.jsonl")
        var db: OpaquePointer?
        try #require(sqlite3_open(root.appendingPathComponent("state_5.sqlite").path, &db) == SQLITE_OK)
        defer { sqlite3_close(db) }
        let sql = """
        CREATE TABLE threads (id TEXT, cwd TEXT, rollout_path TEXT, created_at INT, updated_at INT);
        INSERT INTO threads VALUES ('x','\(dir.path)','\(file.path)',0,1900000000);
        """
        try #require(sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK)
        var lines: [String] = []
        let start: Int64 = 1800000000000
        for (minutes,kind,text) in [(-1,"user_message","outside"),(0,"user_message","study"),
            (1,"agent_message","answer"),(2,"exec_command_end","log"),(3,"user_message","pause"),
            (4,"user_message","resume"),(6,"user_message","end")] {
            let date = Date(timeIntervalSince1970: Double(start/1000) + Double(minutes*60))
            let json: [String:Any] = ["timestamp": ISO8601DateFormatter().string(from: date), "type":"event_msg",
                                       "payload":["type":kind,"message":text]]
            let data = try JSONSerialization.data(withJSONObject: json)
            lines.append(String(decoding:data,as:UTF8.self))
        }
        try lines.joined(separator:"\n").write(to:file,atomically:true,encoding:.utf8)
        let job = AnalysisRequest(id:UUID().uuidString,ticket:"t",revision:1,roundId:"r",
          fromMs:start,toMs:start+360000,spans:[[start,start+180000],[start+240000,start+360000]])
        let events = try await CodexEvidence.read(job,home:root).flatMap { $0 }
        #expect(events.map(\.text) == ["study","answer","resume"])
        #expect(events.first?.project.count == 64)

        try #require(sqlite3_exec(db, "ALTER TABLE threads ADD COLUMN name TEXT; UPDATE threads SET name='复习 study@example.com'", nil,nil,nil) == SQLITE_OK)
        var revised = job
        revised.version = 2
        let titled = try await CodexEvidence.read(revised, home:root).flatMap { $0 }
        #expect(titled.first?.threadTitle == "复习  [已过滤]")
        #expect(titled[1].threadTitle == nil)
        #expect(try await CodexEvidence.read(job,home:root).first?.first?.threadTitle == nil)
        var responses: [String] = []
        for (seconds,role,text) in [(0,"user","<environment_context>\nhidden"), (1,"user","question"),
              (2,"developer","internal"), (3,"assistant","answer"), (185,"user","paused")] {
            let date = Date(timeIntervalSince1970: Double(start/1000) + Double(seconds))
            let payload: [String:Any] = ["type":"message", "role":role,
                "content":[["type":role == "assistant" ? "output_text" : "input_text", "text":text],
                           ["type":"input_image","text":"attachment"]]]
            let row: [String:Any] = ["timestamp":ISO8601DateFormatter().string(from: date),
                                     "type":"response_item", "payload":payload]
            responses.append(String(decoding:try JSONSerialization.data(withJSONObject: row),as:UTF8.self))
        }
        try responses.joined(separator:"\n").write(to:file,atomically:true,encoding:.utf8)
        let fallback = try await CodexEvidence.read(job,home:root).flatMap { $0 }
        #expect(fallback.map(\.text) == ["question","answer"])
        try (lines + responses).joined(separator:"\n").write(to:file,atomically:true,encoding:.utf8)
        let mixed = try await CodexEvidence.read(job,home:root).flatMap { $0 }
        #expect(mixed == events)
    }
}
