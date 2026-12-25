import Foundation

enum LauncherAction: String, CaseIterable {
    case timerControl
    case loginTimer
    case attribution
    case logoutTimer
    case timeRecords
    case questions
    case notebooks
    case quit

    static let baseURL = URL(string: "https://xuxiaoapi.online/mianjing/")!

    var title: String {
        switch self {
        case .timerControl: "开始专注"
        case .loginTimer: "登录 X²"
        case .attribution: "授权 Codex 归因"
        case .logoutTimer: "退出账号"
        case .timeRecords: "打开时间记录"
        case .questions: "打开 X²"
        case .notebooks: "打开做题本"
        case .quit: "退出"
        }
    }

    var systemImage: String? {
        switch self {
        case .timerControl: "play.fill"
        case .loginTimer: "person.crop.circle"
        case .attribution: "sparkles"
        case .logoutTimer: "xmark.circle"
        case .timeRecords: "clock"
        case .questions: "book"
        case .notebooks: "note.text"
        case .quit: nil
        }
    }

    func destination(from baseURL: URL) -> URL? {
        switch self {
        case .questions, .notebooks: baseURL.appendingPathComponent(rawValue)
        case .timeRecords: baseURL.appendingPathComponent("time-records")
        case .timerControl, .loginTimer, .logoutTimer, .attribution, .quit: nil
        }
    }
}
