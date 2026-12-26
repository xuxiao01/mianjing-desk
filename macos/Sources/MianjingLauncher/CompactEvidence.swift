import Foundation

extension CodexEvidence {
    // Both the indexed reader and the direct reader pass through here, before
    // any upload sizing or turn identifiers are computed. Redact before clipping.
    static func evidence(_ job: AnalysisRequest, at: Int64, thread: String, project: String,
                         label: String, role: String, message: String, title: String?,
                         phase: String?) throws -> Evidence? {
        let compact = job.compact == true && job.version == 2
        if compact, role == "assistant", let phase, phase != "final_answer" { return nil }
        guard message.utf8.count < 128000 else { throw EvidenceError.oversized }
        var text = try redact(message)
        guard !text.isEmpty else { return nil }
        var count: Int?
        if compact && role == "assistant" {
            let clean = text.replacingOccurrences(of: "[已过滤]", with: " ")
            let words = clean.split(whereSeparator: { $0.isWhitespace })
            count = words.reduce(0) { $0 + $1.utf16.count }
            var answer = words.joined(separator: " ")
            // Older logs may not label commentary. Skip a short progress preamble
            // without discarding the substantive sentence immediately after it.
            if phase == nil, answer.hasPrefix("我先") || answer.hasPrefix("我会先") {
                if let end = answer.prefix(70).firstIndex(where: { "。！!".contains($0) }) {
                    answer = String(answer[answer.index(after: end)...]).trimmingCharacters(in: .whitespaces)
                } else if answer.count <= 70 {
                    return nil
                }
            }
            guard !answer.isEmpty else { return nil }
            text = String(answer.unicodeScalars.prefix(100))
        } else if compact && text.unicodeScalars.count > 4000 {
            let scalars = text.unicodeScalars
            text = String(scalars.prefix(3000)) + "\n[…已省略…]\n" + String(scalars.suffix(1000))
        }
        guard text.utf8.count < 30000 else { throw EvidenceError.oversized }
        return Evidence(at: at, thread: thread, project: project, label: label, role: role,
                        text: text, threadTitle: role == "user" ? title : nil, replyChars: count)
    }
}
