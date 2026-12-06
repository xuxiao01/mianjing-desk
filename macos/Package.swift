// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "MianjingLauncher",
    platforms: [.macOS(.v13)],
    targets: [
        .executableTarget(name: "MianjingLauncher"),
        .testTarget(name: "MianjingLauncherTests", dependencies: ["MianjingLauncher"]),
    ],
    swiftLanguageModes: [.v5]
)
