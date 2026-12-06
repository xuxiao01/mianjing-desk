import Foundation

enum LauncherAction: String, CaseIterable {
    case questions
    case notebooks
    case quit

    static let baseURL = URL(string: "https://xuxiaoapi.online/mianjing/")!

    var title: String {
        switch self {
        case .questions: "打开面经台"
        case .notebooks: "打开做题本"
        case .quit: "退出"
        }
    }

    var systemImage: String? {
        switch self {
        case .questions: "book"
        case .notebooks: "note.text"
        case .quit: nil
        }
    }

    func destination(from baseURL: URL) -> URL? {
        switch self {
        case .questions, .notebooks: baseURL.appendingPathComponent(rawValue)
        case .quit: nil
        }
    }
}
