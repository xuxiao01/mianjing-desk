#!/bin/bash
set -euo pipefail

package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
app_name="面经台快捷入口.app"
executable_name="MianjingLauncher"
build_dir="$package_dir/.build"

xcrun swift build --package-path "$package_dir" --jobs 1 "$@"
bin_dir="$(xcrun swift build --package-path "$package_dir" --show-bin-path "$@")"

staging_dir="$(mktemp -d "$build_dir/app.XXXXXXXX")"
trap 'rm -rf "$staging_dir"' EXIT

staged_app="$staging_dir/$app_name"
mkdir -p "$staged_app/Contents/MacOS"
cp "$package_dir/Info.plist" "$staged_app/Contents/Info.plist"
install -m 755 "$bin_dir/$executable_name" "$staged_app/Contents/MacOS/$executable_name"
plutil -lint "$staged_app/Contents/Info.plist"
codesign --sign - --force "$staged_app"
codesign --verify --strict "$staged_app"

output_app="$build_dir/$app_name"
if [[ -d "$output_app" ]]; then
    mv "$output_app" "$staging_dir/previous.app"
fi
if ! mv "$staged_app" "$output_app"; then
    if [[ -d "$staging_dir/previous.app" ]]; then
        mv "$staging_dir/previous.app" "$output_app"
    fi
    exit 1
fi
printf 'App: %s\n' "$output_app"
