import AppKit

struct FocusMenuDisplay: Equatable {
    enum Badge: Hashable {
        case running, paused, offline

        func makeImage() -> NSImage {
            let (fill, ink) = colors
            let hasBorder = self == .paused
            let size = NSSize(width: 14, height: 14)
            let image = NSImage(size: size, flipped: true) { bounds in
                let tile = NSBezierPath(roundedRect: bounds, xRadius: 3, yRadius: 3)
                fill.setFill()
                tile.fill()

                if hasBorder {
                    // Keep the white tile visible on light menu bars.
                    let border = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.25, dy: 0.25),
                                              xRadius: 2.75, yRadius: 2.75)
                    border.lineWidth = 0.5
                    NSColor(srgbRed: 0.82, green: 0.84, blue: 0.88, alpha: 1).setStroke()
                    border.stroke()
                }

                let tomato = NSBezierPath(ovalIn: NSRect(x: 3, y: 4.8, width: 8, height: 7.3))
                tomato.move(to: NSPoint(x: 7, y: 4.8))
                tomato.curve(to: NSPoint(x: 4.35, y: 2.1),
                             controlPoint1: NSPoint(x: 5.48, y: 4.8),
                             controlPoint2: NSPoint(x: 4.35, y: 3.55))
                tomato.curve(to: NSPoint(x: 7, y: 4.8),
                             controlPoint1: NSPoint(x: 5.91, y: 2.1),
                             controlPoint2: NSPoint(x: 7, y: 3.22))
                tomato.curve(to: NSPoint(x: 9.65, y: 2.1),
                             controlPoint1: NSPoint(x: 7, y: 3.22),
                             controlPoint2: NSPoint(x: 8.09, y: 2.1))
                tomato.curve(to: NSPoint(x: 7, y: 4.8),
                             controlPoint1: NSPoint(x: 9.65, y: 3.55),
                             controlPoint2: NSPoint(x: 8.52, y: 4.8))
                tomato.move(to: NSPoint(x: 7, y: 6.65))
                tomato.line(to: NSPoint(x: 7, y: 8.45))
                tomato.line(to: NSPoint(x: 8.6, y: 8.45))
                tomato.lineWidth = 1.05
                tomato.lineCapStyle = .round
                tomato.lineJoinStyle = .round
                ink.setStroke()
                tomato.stroke()
                return true
            }
            image.isTemplate = false
            return image
        }

        private var colors: (NSColor, NSColor) {
            switch self {
            case .running: (NSColor(srgbRed: 0.94, green: 0.25, blue: 0.23, alpha: 1), .white)
            case .paused: (.white, NSColor(srgbRed: 0.25, green: 0.28, blue: 0.36, alpha: 1))
            case .offline: (NSColor(srgbRed: 0.40, green: 0.42, blue: 0.47, alpha: 1), .white)
            }
        }
    }

    let time: String?
    let badge: Badge?
    let accessibilityLabel: String

    init(snapshot: FocusSnapshot?, secondsSinceSync: TimeInterval, offline: Bool) {
        let time = snapshot?.menuTime(after: secondsSinceSync)
        self.time = time
        guard let time else {
            badge = nil
            accessibilityLabel = offline ? "账号计时离线" : "面经台快捷入口"
            return
        }

        if offline {
            badge = .offline
            accessibilityLabel = "账号计时离线 \(time)"
        } else if snapshot?.phase == .paused {
            badge = .paused
            accessibilityLabel = "专注已暂停 \(time)"
        } else {
            badge = .running
            accessibilityLabel = "专注计时中 \(time)"
        }
    }
}
