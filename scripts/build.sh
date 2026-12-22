#!/bin/sh
# Builds dist/*.ipk. Needs Docker, Node and curl.
set -eu
cd "$(dirname "$0")/.."
. scripts/versions.sh

fetch() { # url, file, sha256
  [ -f "$2" ] || curl -fL --retry 3 -o "$2" "$1"
  echo "$3  $2" | shasum -a 256 -c - >/dev/null || { rm -f "$2"; echo "Wrong checksum: $1" >&2; exit 1; }
}

mkdir -p build/ffmpeg dist
fetch "https://github.com/AlexxIT/go2rtc/releases/download/v$GO2RTC_VERSION/go2rtc_linux_arm64" \
  build/go2rtc "$GO2RTC_SHA256"
fetch "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" \
  "build/ffmpeg-$FFMPEG_VERSION.tar.xz" "$FFMPEG_SHA256"

cp "build/ffmpeg-$FFMPEG_VERSION.tar.xz" build/ffmpeg/ffmpeg.tar.xz
cp scripts/ffmpeg.Dockerfile build/ffmpeg/Dockerfile
docker build --platform linux/arm64 -q -o build/ffmpeg/out build/ffmpeg

rm -rf build/app
cp -R app build/app
mkdir build/app/bin
cp build/go2rtc build/ffmpeg/out/ffmpeg build/app/bin/
cp LICENSE build/app/licenses/perimeter.txt
tar -xJOf "build/ffmpeg-$FFMPEG_VERSION.tar.xz" "ffmpeg-$FFMPEG_VERSION/COPYING.LGPLv2.1" > build/app/licenses/ffmpeg.txt
chmod 755 build/app/bin/*
find build/app -name .DS_Store -delete

npx -y -p node@20 -p "@webos-tools/cli@$WEBOS_CLI_VERSION" ares-package --no-minify build/app -o dist

# The LGPL asks for the exact ffmpeg source next to each release.
cp "build/ffmpeg-$FFMPEG_VERSION.tar.xz" dist/
cp scripts/ffmpeg.Dockerfile dist/ffmpeg-build.Dockerfile
ls -l dist
