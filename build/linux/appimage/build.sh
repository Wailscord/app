#!/bin/sh
set -eu

root=$(CDPATH="" cd -- "$(dirname -- "$0")/../../.." && pwd)
arch=$(uname -m)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/out"

cp "$root/bin/wailscord.appimage" "$work/wailscord"
cp "$root/build/linux/icon.png" "$work/io.github.wailscord.png"
wails3 generate appimage -binary "$work/wailscord" -icon "$work/io.github.wailscord.png" \
  -desktopfile "$root/build/linux/io.github.wailscord.desktop" -outputdir "$work/out" -builddir "$work/build"

bundle="$work/build/wailscord-$arch.AppDir"
plugins=$(pkg-config --variable=pluginsdir gstreamer-1.0)
scanner=$(pkg-config --variable=pluginscannerdir gstreamer-1.0)/gst-plugin-scanner
mkdir -p "$bundle/usr/lib/gstreamer-1.0"
cp "$plugins"/*.so "$bundle/usr/lib/gstreamer-1.0/"
cp "$scanner" "$bundle/usr/bin/"
for command in xdg-open xdg-mime; do
  install -m 755 "$root/build/linux/appimage/open-outside" "$bundle/usr/bin/$command"
done

awk '/^exec / {
  print "export GST_PLUGIN_SYSTEM_PATH_1_0=\"$usr/lib/gstreamer-1.0\""
  print "export GST_PLUGIN_SCANNER_1_0=\"$usr/bin/gst-plugin-scanner\""
  print "export GST_REGISTRY_1_0=\"${XDG_CACHE_HOME:-$HOME/.cache}/wailscord/gstreamer-registry.bin\""
} { print }' "$bundle/AppRun" >"$work/AppRun"
grep -q GST_PLUGIN_SCANNER_1_0 "$work/AppRun"
install -m 755 "$work/AppRun" "$bundle/AppRun"

cd "$work/build"
export NO_STRIP=1 OUTPUT="$work/wailscord.AppImage"
"./linuxdeploy-$arch.AppImage" --appimage-extract-and-run --appdir "$bundle" \
  --deploy-deps-only "$bundle/usr/lib/gstreamer-1.0" --output appimage
mv "$OUTPUT" "$root/bin/wailscord-linux-$1.AppImage"
