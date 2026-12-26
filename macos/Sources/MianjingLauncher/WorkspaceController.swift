import AppKit
import Foundation

struct WorkspaceCommand: Decodable, Equatable {
    enum Action: String, Decodable { case initialize, add, pause, resume, rebuild, clear }
    let id: String
    let action: Action
}

struct WorkspaceReport: Encodable {
    let grant: String
    let ack: String?
    let state: String
    let roots: Int
    let since: Int64
    let threads: Int
    let messages: Int
    let projects: Int
    let bytes: Int64
    let updated: Int64
}

struct WorkspaceSettings: Codable {
    var since: Int64
    var roots: [URL]
    var paused = false
}

// Serialize removal, background refresh and foreground lookups. Foreground reads
// cancel maintenance before entering this actor, even during a large initial scan.
private actor WorkspaceWorker {
    let directory: URL
    let home: URL
    init(_ directory: URL, home: URL) {
        self.directory = directory
        self.home = home
    }

    func update(_ settings: WorkspaceSettings, now: Int64, projects: Bool) throws -> WorkspaceCounts {
        try Task.checkCancellation()
        let index = try WorkspaceIndex(home: home, directory: directory)
        if projects { try index.indexProjects(settings.roots) }
        return try index.update(since: settings.since, now: now)
    }

    func read(_ job: AnalysisRequest) throws -> [[Evidence]] {
        try Task.checkCancellation()
        return try WorkspaceIndex(home: home, directory: directory).read(job)
    }

    func remove() throws {
        if FileManager.default.fileExists(atPath: directory.path) {
            try FileManager.default.removeItem(at: directory)
        }
    }
}

@MainActor
final class WorkspaceController {
    private let defaults: UserDefaults
    private let home: URL
    private let base: URL

    init(defaults: UserDefaults = .standard,
         home: URL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".codex"),
         base: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]) {
        self.defaults = defaults
        self.home = home
        self.base = base
    }

    private var settings: WorkspaceSettings?
    private var worker: WorkspaceWorker?
    private var scope = ""
    private var counts = WorkspaceCounts()
    private var maintenance: Task<Void, Never>?
    private var refreshingProjects = true
    private var observer: WorkspaceObserver?
    private var dirty = false
    private var nextRefresh: Int64 = 0
    private var nextProjects: Int64 = 0
    private var nextReport: Int64 = 0
    private var acknowledgement: String?
    private var generation = 0
    private var failed = false
    private var preparing = false
    private var changing = false
    private var now: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
    var enabled: Bool { settings?.paused == false }
    var paused: Bool { settings?.paused == true }

    private func interrupt() {
        generation += 1
        maintenance?.cancel()
        maintenance = nil
        nextRefresh = 0
        nextReport = 0
    }

    func disconnect(erase: Bool) {
        interrupt()
        if erase && !scope.isEmpty {
            defaults.removeObject(forKey: scope)
            if let worker { Task { try? await worker.remove() } }
        }
        observer = nil
        worker = nil
        scope = ""
        settings = nil
        acknowledgement = nil
        counts = WorkspaceCounts()
        refreshingProjects = true
        failed = false
    }

    func connect(site: FocusSite, grant: String) {
        let key = "x2.workspace." + site.keychainAccount + "." + CodexEvidence.hash(grant)
        guard scope != key else { return }
        disconnect(erase: false)
        scope = key
        worker = WorkspaceWorker(base.appendingPathComponent("X2").appendingPathComponent(key), home: home)
        if let data = defaults.data(forKey: scope) {
            settings = try? JSONDecoder().decode(WorkspaceSettings.self, from: data)
        }
    }

    private func confirm(_ title: String, _ detail: String, _ action: String) -> Bool {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.addButton(withTitle: action)
        alert.addButton(withTitle: "取消")
        NSApp.activate(ignoringOtherApps: true)
        return alert.runModal() == .alertFirstButtonReturn
    }

    func handle(_ command: WorkspaceCommand) async {
        guard acknowledgement != command.id, let worker, !changing else { return }
        changing = true
        acknowledgement = command.id
        nextReport = 0
        let originalScope = scope
        defer { changing = false }
        var updated = settings
        switch command.action {
        case .initialize, .add:
            let initial = settings == nil
            guard initial == (command.action == .initialize) else { return }
            if initial && !confirm("允许 X² 在这台 Mac 上持续建立索引？",
                "首次读取最近 7 天的 Codex 会话，以后在客户端运行时持续读取新增记录，包括未计时时段。历史按需补建。仅在本机保存消息时间、角色、位置及所选文件夹的项目结构，不保存聊天正文。只有主动发起归因时才向已授权模型发送过滤后的本轮对话和会话名称。可随时暂停或清除。",
                "选择项目文件夹") { return }
            let picker = NSOpenPanel()
            picker.canChooseDirectories = true
            picker.canChooseFiles = false
            picker.allowsMultipleSelection = true
            picker.message = "选择项目目录。仅索引文件夹及 Git 仓库关系，跳过源代码正文。"
            NSApp.activate(ignoringOtherApps: true)
            guard picker.runModal() == .OK, originalScope == scope else { return }
            var roots = settings?.roots ?? []
            for url in picker.urls {
                let path = url.standardizedFileURL.resolvingSymlinksInPath()
                guard path.path != "/", path != FileManager.default.homeDirectoryForCurrentUser,
                      !roots.contains(path) else { continue }
                roots.append(path)
            }
            guard !roots.isEmpty else {
                let alert = NSAlert()
                alert.messageText = "请选择具体的项目文件夹"
                alert.informativeText = "为避免索引整个用户目录，请选择 Projects 等具体文件夹。"
                alert.runModal()
                return
            }
            updated = WorkspaceSettings(since: settings?.since ?? now - 604800000,
                                        roots: roots, paused: paused)
        case .pause: updated?.paused = true
        case .resume: updated?.paused = false
        case .clear, .rebuild:
            guard settings != nil else { return }
            if command.action == .clear {
                guard confirm("清除本机索引并停止更新？", "原始 Codex 会话、项目文件和线上记录均会保留。", "清除索引")
                    else { return }
                updated = nil
            }
            interrupt()
            do { try await worker.remove() }
            catch { failed = true; return }
            guard originalScope == scope else { return }
            counts = WorkspaceCounts()
            updated?.since = now - 604800000
        }
        guard originalScope == scope else { return }
        interrupt()
        observer = nil
        settings = updated
        failed = false
        refreshingProjects = true
        defaults.set(updated.flatMap { try? JSONEncoder().encode($0) }, forKey: scope)
    }

    func woke() {
        dirty = true
        refreshingProjects = true
    }

    func refresh() {
        let start = now
        guard let settings, let worker, enabled, !preparing, !changing else { return }
        if observer == nil {
            let paths = ["sessions", "archived_sessions"].map { home.appendingPathComponent($0).path }
            observer = WorkspaceObserver(paths: paths) { [weak self] in
                Task { @MainActor in self?.dirty = true }
            }
        }
        guard maintenance == nil, start >= nextRefresh || dirty else { return }
        dirty = false
        let version = generation
        let projects = refreshingProjects || start >= nextProjects
        maintenance = Task(priority: .utility) {
            do {
                let result = try await worker.update(settings, now: start, projects: projects)
                guard generation == version else { return }
                counts = result
                failed = false
                if projects { refreshingProjects = false; nextProjects = now + 300000 }
            } catch {
                guard generation == version else { return }
                failed = true
            }
            maintenance = nil
            nextRefresh = now + (failed ? 30000 : 90000)
            nextReport = 0
        }
    }

    func read(_ job: AnalysisRequest) async throws -> [[Evidence]] {
        if settings == nil { return try await CodexEvidence.read(job, home: home) }
        guard enabled, let worker, !changing else { throw EvidenceError.invalid }
        interrupt()
        preparing = true
        defer { preparing = false }
        let version = generation
        let events = try await worker.read(job)
        guard generation == version else { throw CancellationError() }
        return events
    }

    func report(grant: String) -> WorkspaceReport? {
        guard now >= nextReport else { return nil }
        nextReport = now + 9000
        let state = settings == nil ? "off" : paused ? "paused" : failed ? "error"
            : counts.updated == 0 ? "building" : "ready"
        return WorkspaceReport(grant: grant, ack: acknowledgement, state: state,
            roots: settings?.roots.count ?? 0, since: settings?.since ?? 0,
            threads: counts.threads, messages: counts.messages, projects: counts.projects,
            bytes: counts.bytes, updated: counts.updated)
    }
}
