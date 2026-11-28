#!/usr/bin/env bash
# Installs the toolchain the Tauri 2 Android build needs: the Android command-line tools, the SDK
# platform, build-tools and NDK, and the Rust Android targets. Safe to run again: whatever is already
# there is kept. Holds no secrets. Prints the export lines for the shell that builds.
#
#   bash scripts/android-setup.sh            # installs into $ANDROID_HOME, or /opt/android-sdk
#
# Versions follow @tauri-apps/cli 2.12.2: its Android template compiles against API 37 (published
# as the package platforms;android-37.0) with the Android Gradle plugin 9.3.1, whose default
# build-tools are 36.0.0; the Android library inside the tauri crate (2.12) compiles against API 36.
# The CLI's own installer pins NDK 29.0.13846066, a release candidate of NDK 29; this script takes
# the stable release of the same line. Change them together with the CLI and the tauri crate.
set -euo pipefail

SDK_DIR="${ANDROID_HOME:-/opt/android-sdk}"
CMDLINE_TOOLS_ZIP="commandlinetools-linux-15859902_latest.zip"
CMDLINE_TOOLS_SHA256="4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583"
PLATFORMS=("platforms;android-37.0" "platforms;android-36")
BUILD_TOOLS="build-tools;36.0.0"
NDK_VERSION="29.0.14206865"
RUST_TARGETS=(aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android)

log() { printf '[android-setup] %s\n' "$*" >&2; }

# A JDK 17 or newer (the Android Gradle plugin 9.3 needs 17).
if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/javac" ]]; then
  JDK_DIR="$JAVA_HOME"
elif command -v javac >/dev/null 2>&1; then
  JDK_DIR="$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")"
else
  log "no JDK found: install a JDK 17 or newer and set JAVA_HOME"
  exit 1
fi
JDK_MAJOR="$(sed -n 's/^JAVA_VERSION="\([0-9]*\).*/\1/p' "$JDK_DIR/release")"
if [[ -z "$JDK_MAJOR" || "$JDK_MAJOR" -lt 17 ]]; then
  log "JDK at $JDK_DIR is ${JDK_MAJOR:-of unknown version}; 17 or newer is needed"
  exit 1
fi

SDKMANAGER="$SDK_DIR/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "$SDKMANAGER" ]]; then
  log "installing the Android command-line tools into $SDK_DIR"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 3 -o "$tmp/$CMDLINE_TOOLS_ZIP" \
    "https://dl.google.com/android/repository/$CMDLINE_TOOLS_ZIP"
  echo "$CMDLINE_TOOLS_SHA256  $tmp/$CMDLINE_TOOLS_ZIP" | sha256sum -c --quiet -
  unzip -q "$tmp/$CMDLINE_TOOLS_ZIP" -d "$tmp/unpacked"
  mkdir -p "$SDK_DIR/cmdline-tools"
  rm -rf "$SDK_DIR/cmdline-tools/latest"
  mv "$tmp/unpacked/cmdline-tools" "$SDK_DIR/cmdline-tools/latest"
else
  log "command-line tools already in $SDK_DIR"
fi

export JAVA_HOME="$JDK_DIR"
log "accepting the SDK licences"
{ yes || :; } | "$SDKMANAGER" --sdk_root="$SDK_DIR" --licenses >/dev/null
log "installing platform-tools, ${PLATFORMS[*]}, $BUILD_TOOLS, ndk;$NDK_VERSION"
"$SDKMANAGER" --sdk_root="$SDK_DIR" --install \
  "platform-tools" "${PLATFORMS[@]}" "$BUILD_TOOLS" "ndk;$NDK_VERSION" >/dev/null

if command -v rustup >/dev/null 2>&1; then
  log "adding the Rust Android targets"
  rustup target add "${RUST_TARGETS[@]}" >&2
else
  log "rustup not found: install Rust with rustup, then run this script again"
  exit 1
fi

NDK_DIR="$SDK_DIR/ndk/$NDK_VERSION"
for path in "$SDK_DIR/platforms/android-37.0" "$SDK_DIR/platforms/android-36" \
  "$SDK_DIR/build-tools/36.0.0/apksigner" "$NDK_DIR/source.properties"; do
  [[ -e "$path" ]] || { log "missing after install: $path"; exit 1; }
done

# In GitHub Actions the variables also go to the following steps.
if [[ -n "${GITHUB_ENV:-}" ]]; then
  {
    echo "ANDROID_HOME=$SDK_DIR"
    echo "NDK_HOME=$NDK_DIR"
    echo "JAVA_HOME=$JDK_DIR"
  } >>"$GITHUB_ENV"
fi

log "done; set these in the shell that builds:"
echo "export ANDROID_HOME=$SDK_DIR"
echo "export NDK_HOME=$NDK_DIR"
echo "export JAVA_HOME=$JDK_DIR"
