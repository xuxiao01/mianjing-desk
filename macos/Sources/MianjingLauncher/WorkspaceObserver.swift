import CoreServices
import Foundation

// Directory notifications only mark the index dirty. Never trust paths from the
// event stream for reads. Reconcile from the read-only Codex catalog instead.
final class WorkspaceObserver {
    private final class Callback {
        let notify: () -> Void
        init(_ notify: @escaping () -> Void) { self.notify = notify }
    }
    private var stream: FSEventStreamRef?

    init(paths: [String], notify: @escaping () -> Void) {
        let callback = Callback(notify)
        var context = FSEventStreamContext(
            version: 0, info: Unmanaged.passUnretained(callback).toOpaque(),
            retain: { pointer in
                guard let pointer else { return nil }
                return UnsafeRawPointer(Unmanaged<Callback>.fromOpaque(pointer).retain().toOpaque())
            },
            release: { pointer in
                if let pointer { Unmanaged<Callback>.fromOpaque(pointer).release() }
            }, copyDescription: nil)
        stream = withExtendedLifetime(callback) {
            FSEventStreamCreate(nil, { _, info, _, _, _, _ in
                if let info { Unmanaged<Callback>.fromOpaque(info).takeUnretainedValue().notify() }
            }, &context, paths as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow),
            2, FSEventStreamCreateFlags(kFSEventStreamCreateFlagIgnoreSelf))
        }
        if let stream {
            FSEventStreamSetDispatchQueue(stream, .main)
            if !FSEventStreamStart(stream) {
                FSEventStreamInvalidate(stream)
                FSEventStreamRelease(stream)
                self.stream = nil
            }
        }
    }

    deinit {
        if let stream {
            FSEventStreamStop(stream)
            FSEventStreamInvalidate(stream)
            FSEventStreamRelease(stream)
        }
    }
}
