# Small static ffmpeg for aarch64. LGPL 2.1 or later: no --enable-gpl, no --enable-nonfree.
# It only does what go2rtc needs to turn a camera stream into MJPEG.
FROM alpine:3.22 AS build
RUN apk add --no-cache build-base linux-headers
COPY ffmpeg.tar.xz /tmp/
RUN mkdir /src && tar -xJf /tmp/ffmpeg.tar.xz -C /src --strip-components=1
WORKDIR /src
RUN ./configure \
      --disable-everything --disable-autodetect --disable-doc --disable-debug \
      --disable-ffplay --disable-ffprobe --disable-network \
      --enable-static --disable-shared --extra-ldflags=-static \
      --enable-decoder=h264,hevc --enable-parser=h264,hevc,mjpeg \
      --enable-encoder=mjpeg --enable-demuxer=nut --enable-muxer=nut \
      --enable-bsf=extract_extradata --enable-protocol=pipe \
      --enable-filter=scale,format,null,fps \
 && make -j"$(nproc)" ffmpeg && strip ffmpeg && ./ffmpeg -L | head -5

FROM scratch
COPY --from=build /src/ffmpeg /ffmpeg
