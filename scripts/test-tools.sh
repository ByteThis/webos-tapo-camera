#!/bin/sh
# Downloads go2rtc for this computer. The tests use it as the helper's go2rtc
# and as a fake camera. ffmpeg and Chrome must be installed already.
set -eu
cd "$(dirname "$0")/.."
. scripts/versions.sh
mkdir -p build/test
base="https://github.com/AlexxIT/go2rtc/releases/download/v$GO2RTC_VERSION"
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) curl -fL "$base/go2rtc_darwin_arm64.tar.gz" | tar -xzOf - go2rtc_darwin_arm64 > build/test/go2rtc ;;
  Linux-x86_64) curl -fL "$base/go2rtc_linux_amd64" -o build/test/go2rtc ;;
  Linux-aarch64) curl -fL "$base/go2rtc_linux_arm64" -o build/test/go2rtc ;;
  *) echo "No go2rtc test download for this computer" >&2; exit 1 ;;
esac
chmod 755 build/test/go2rtc
