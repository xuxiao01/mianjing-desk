import Foundation

enum MenuBarVisibility {
    case show
    case hide

    init?(url: URL) {
        switch url.absoluteString {
        case "mianjing-launcher://show", "mianjing-launcher://show/":
            self = .show
        case "mianjing-launcher://hide", "mianjing-launcher://hide/":
            self = .hide
        default:
            return nil
        }
    }
}
