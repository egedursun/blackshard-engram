#!/usr/bin/env bash
set -euo pipefail

FFMPEG_VERSION="9.1"
FFMPEG_SHA256="1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$ROOT/.build/ffmpeg"
TRIPLE="${FFMPEG_TARGET:-$(rustc -vV | sed -n 's/^host: //p')}"
OUT="$ROOT/src-tauri/binaries"
EXT=""
case "$TRIPLE" in
  *windows*) EXT=".exe" ;;
esac

if [ -f "$WORK/$TRIPLE/ffmpeg$EXT" ] && [ -f "$WORK/$TRIPLE/ffprobe$EXT" ] && [ "$(cat "$WORK/$TRIPLE/version" 2>/dev/null)" = "$FFMPEG_VERSION" ]; then
  mkdir -p "$OUT"
  cp "$WORK/$TRIPLE/ffmpeg$EXT" "$OUT/ffmpeg-$TRIPLE$EXT"
  cp "$WORK/$TRIPLE/ffprobe$EXT" "$OUT/ffprobe-$TRIPLE$EXT"
  exit 0
fi

PYTHON=""
for candidate in python3 python py; do
  if command -v "$candidate" >/dev/null 2>&1; then
    PYTHON="$(command -v "$candidate")"
    break
  fi
done
if [ -z "$PYTHON" ]; then
  echo "Python is required to verify the FFmpeg source." >&2
  exit 1
fi

ARCHIVE="ffmpeg-$FFMPEG_VERSION.tar.xz"
mkdir -p "$WORK/src"
if [ ! -f "$WORK/src/$ARCHIVE" ]; then
  curl -sSfL "https://ffmpeg.org/releases/$ARCHIVE" -o "$WORK/src/$ARCHIVE.part"
  mv "$WORK/src/$ARCHIVE.part" "$WORK/src/$ARCHIVE"
fi
ACTUAL="$("$PYTHON" -c "import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest())" "$WORK/src/$ARCHIVE")"
if [ "$ACTUAL" != "$FFMPEG_SHA256" ]; then
  rm -f "$WORK/src/$ARCHIVE"
  echo "FFmpeg source checksum mismatch" >&2
  exit 1
fi

BUILD="$WORK/build-$TRIPLE"
rm -rf "$BUILD" && mkdir -p "$BUILD"
tar -xJf "$WORK/src/$ARCHIVE" -C "$BUILD" --strip-components=1

DEMUXERS="mov,matroska,avi,asf,flv,mpegts,mpegps,m4v,h264,hevc,mp3,aac,wav,ogg,flac,w64,aiff,amr,ac3,eac3,image2,gif,webp_pipe,png_pipe,jpeg_pipe,srt,ass,webvtt"
DECODERS="h264,hevc,vp8,vp9,mpeg4,mpeg2video,mpeg1video,h263,msmpeg4v2,msmpeg4v3,wmv1,wmv2,wmv3,vc1,mjpeg,prores,theora,flv,gif,png,webp,aac,aac_latm,mp3,mp3float,mp2,opus,vorbis,flac,alac,ac3,eac3,wmav1,wmav2,amrnb,amrwb,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s32le,pcm_f32le,pcm_u8,pcm_mulaw,pcm_alaw,adpcm_ima_wav,srt,subrip,ass,ssa,webvtt,mov_text"
ENCODERS="mjpeg,png,pcm_s16le,flac,srt,subrip,webvtt"
MUXERS="image2,image2pipe,mjpeg,wav,flac,null,srt,webvtt,segment"
PARSERS="h264,hevc,vp8,vp9,mpeg4video,mpegvideo,h263,vc1,mjpeg,png,webp,gif,aac,aac_latm,mpegaudio,opus,vorbis,flac,ac3"
BSFS="h264_mp4toannexb,hevc_mp4toannexb,aac_adtstoasc,vp9_superframe_split,extract_extradata"
FILTERS="scale,fps,select,thumbnail,tile,format,crop,pad,transpose,hflip,vflip,rotate,setpts,trim,showinfo,scdet,null,aresample,aformat,anull,atrim,asetpts,volume,silencedetect,ebur128,volumedetect,showwavespic,amix,concat,split,asplit"

ARGS=(
  --prefix="$BUILD/install"
  --disable-everything --disable-autodetect --disable-doc --disable-debug --disable-network
  --disable-shared --enable-static --disable-ffplay --enable-ffmpeg --enable-ffprobe
  --enable-swscale --enable-swresample --enable-zlib
  --enable-protocol=file,pipe
  --enable-demuxer="$DEMUXERS" --enable-decoder="$DECODERS" --enable-encoder="$ENCODERS"
  --enable-muxer="$MUXERS" --enable-parser="$PARSERS" --enable-bsf="$BSFS" --enable-filter="$FILTERS"
)
JOBS="$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)"
case "$TRIPLE" in
  *apple-darwin)
    ARCH="${TRIPLE%%-*}"
    [ "$ARCH" = "aarch64" ] && ARCH="arm64"
    MIN="${MACOSX_DEPLOYMENT_TARGET:-11.0}"
    ARGS+=(--arch="$ARCH" --cc="clang -arch $ARCH" --extra-cflags="-mmacosx-version-min=$MIN" --extra-ldflags="-mmacosx-version-min=$MIN")
    ;;
  *linux*)
    ARGS+=(--extra-ldflags="-static-libgcc")
    ;;
  *windows*)
    ARGS+=(--pkg-config-flags=--static --extra-ldflags="-static")
    ;;
esac
if ! command -v nasm >/dev/null 2>&1; then
  case "$TRIPLE" in
    x86_64*) echo "nasm is required to build FFmpeg for $TRIPLE" >&2; exit 1 ;;
  esac
fi

(cd "$BUILD" && ./configure "${ARGS[@]}" > "$WORK/configure-$TRIPLE.log" 2>&1) || { tail -40 "$WORK/configure-$TRIPLE.log" >&2; exit 1; }
make -C "$BUILD" -j"$JOBS" "ffmpeg$EXT" "ffprobe$EXT" > "$WORK/make-$TRIPLE.log" 2>&1 || { tail -40 "$WORK/make-$TRIPLE.log" >&2; exit 1; }

mkdir -p "$WORK/$TRIPLE" "$OUT"
cp "$BUILD/ffmpeg$EXT" "$WORK/$TRIPLE/ffmpeg$EXT"
cp "$BUILD/ffprobe$EXT" "$WORK/$TRIPLE/ffprobe$EXT"
strip "$WORK/$TRIPLE/ffmpeg$EXT" "$WORK/$TRIPLE/ffprobe$EXT" 2>/dev/null || true
echo "$FFMPEG_VERSION" > "$WORK/$TRIPLE/version"
cp "$WORK/$TRIPLE/ffmpeg$EXT" "$OUT/ffmpeg-$TRIPLE$EXT"
cp "$WORK/$TRIPLE/ffprobe$EXT" "$OUT/ffprobe-$TRIPLE$EXT"
rm -rf "$BUILD"
