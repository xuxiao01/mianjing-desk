import Foundation

enum LauncherAction: String, CaseIterable {
    case timerControl
    case approveTimer
    case disconnectTimer
    case timeRecords
    case questions
    case notebooks
    case quit

    static let baseURL = URL(string: "https://xuxiaoapi.online/mianjing/")!

    var title: String {
        switch self {
        case .timerControl: "开始专注"
        case .approveTimer: "允许连接"
        case .disconnectTimer: "断开连接"
        case .timeRecords: "打开时间记录"
        case .questions: "打开面经台"
        case .notebooks: "打开做题本"
        case .quit: "退出"
        }
    }

    var systemImage: String? {
        switch self {
        case .timerControl: "play.fill"
        case .approveTimer: "link"
        case .disconnectTimer: "xmark.circle"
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
        case .timerControl, .approveTimer, .disconnectTimer, .quit: nil
        }
    }
}
