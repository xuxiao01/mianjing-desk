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

struct SelectiveUploadTests {
    @Test func limitsRetryToTheRequestedTurn() throws {
        let a = Evidence(at: 100, thread: String(repeating:"a",count:64), project: String(repeating:"b",count:64), label:"x",role:"user",text:"练习")
        let b = Evidence(at: 100, thread: "other", project: "x", label:"x",role:"user",text:"练习")
        var request = AnalysisRequest(id:UUID().uuidString,ticket:"t",revision:0,roundId:"r",
            fromMs:1,toMs:200,spans:[[1,200]],version:2,selective:true)
        let key = CodexEvidence.turnKey([a])
        let initial = try CodexEvidence.select([[a],[b]],for:request)
        #expect(initial.manifest == [key,CodexEvidence.turnKey([b])])
        request.retryKeys = [key]
        var renamed = a
        renamed.threadTitle = "renamed"
        let retry = try CodexEvidence.select([[renamed],[b]],for:request)
        #expect(retry.manifest == nil)
        #expect(retry.batches == [[renamed]])
        #expect(try CodexEvidence.select([[b]],for:request).batches == [[]])
        #expect(throws: EvidenceError.self) { try CodexEvidence.select([[a,a]],for:request) }
        request.selective = nil
        #expect(throws: EvidenceError.self) { try CodexEvidence.select([[a]],for:request) }
    }
}

struct CompactEvidenceTests {
    private var job: AnalysisRequest {
        AnalysisRequest(id: UUID().uuidString, ticket: "t", revision: 1, roundId: "r",
                        fromMs: 1, toMs: 9999, spans: [[1,9999]], version: 2, selective: true, compact: true)
    }

    private func event(_ at: Int64, _ role: String, _ message: String, phase: String? = nil) throws -> Evidence? {
        try CodexEvidence.evidence(job, at: at, thread: "a", project: "b", label: "x",
                                   role: role, message: message, title: "简历", phase: phase)
    }

    @Test func compactAfterRedaction() throws {
        let user = try #require(try event(10,"user","解释部署方案，准备面试"))
        let text = "secret: private\n" + String(repeating:"答", count:12000) + "不会上传"
        let reply = try #require(try event(15,"assistant",text,phase:"final_answer"))
        #expect(reply.text == String(repeating:"答",count:100))
        #expect(reply.replyChars == 12004)
        #expect(reply.threadTitle == nil)
        #expect(try event(11,"assistant","随便一条进度",phase:"commentary") == nil)
        #expect(try event(11,"assistant","我先看一下。") == nil)
        #expect(try event(11,"assistant","我先看一下。真正结论")?.text == "真正结论")
        let earlier = try #require(try event(12,"assistant","早期结果"))
        let next = try #require(try event(20,"user","继续"))
        let chunks = try CodexEvidence.batches([next,user,earlier,reply],version:2,compact:true)
        #expect(chunks == [[user,reply,next]])
        let start = try CodexEvidence.select(chunks,for:job)
        var retry = job
        retry.retryKeys = [try #require(start.manifest?.first)]
        #expect(try CodexEvidence.select(chunks,for:retry).batches == [[user,reply]])
        var changed = reply
        changed.replyChars = 12100
        #expect(try CodexEvidence.select([[user,changed]],for:retry).batches == [[]])
    }

    @Test func preserveQuestionAndBoundLongPaste() throws {
        let message = "开头" + String(repeating:"文",count:11000) + "最后的具体要求"
        let question = try #require(try event(11,"user",message))
        #expect(question.text.hasPrefix("开头"))
        #expect(question.text.hasSuffix("最后的具体要求"))
        #expect(question.text.count <= 4010)
        #expect(question.replyChars == nil)
        let short = try #require(try event(12,"user","这个项目如何写进简历？"))
        #expect(short.text == "这个项目如何写进简历？")
    }
}
