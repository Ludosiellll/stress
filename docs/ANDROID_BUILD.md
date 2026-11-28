# Android build

The phone app is the same code as the Windows app, built with Tauri 2 for Android. The result is one
universal APK for 64-bit and 32-bit ARM phones (`arm64-v8a`, `armeabi-v7a`), from Android 7.0
(API 24, the lowest Tauri supports) up, compiled for and targeting API 37. It asks for no permission
except `INTERNET`, which the Tauri template needs for the app's own web view and which Android grants
without asking.

## Toolchain

You need a JDK 17 or newer, Node.js with `npm ci` done, and Rust installed with `rustup`. Then:

```sh
bash scripts/android-setup.sh
```

The script installs into `$ANDROID_HOME` (default `/opt/android-sdk`) the Android command-line tools,
`platform-tools`, `platforms;android-37.0` (the app), `platforms;android-36` (the Android library inside
the `tauri` crate), `build-tools;36.0.0` and `ndk;29.0.14206865`, accepts the SDK licences and adds the
Rust Android targets. It is safe to run again. It prints three `export` lines (`ANDROID_HOME`,
`NDK_HOME`, `JAVA_HOME`); run them in the shell that builds. The versions follow `@tauri-apps/cli` (its
Android template and its Android Gradle plugin) and the `tauri` crate; change them together with them.

## Build

```sh
npx tauri android build --apk --target aarch64 --target armv7
```

The APK is `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`
(`app-universal-release-unsigned.apk` without a key). Do not use `--debug` or `--split-per-abi` for a
copy meant for a phone: it must be a release build and one file. Copy it out under a plain ASCII name
that says the version and the commit, and send it to a phone under that name:

```sh
APK=src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
cp "$APK" "StressTrainer-$(node -p "require('./package.json').version")-$(git rev-parse --short HEAD).apk"
```

The version name is `version` of `tauri.conf.json`. The version code is derived from it as
`major * 1000000 + minor * 1000 + patch` (0.4.0 gives 4000). Android installs an APK over the app only
if its version code is not lower, so every release raises the version; a rebuild of the same version
keeps the same code and installs over it. The Tauri CLI writes both values into
`app/tauri.properties` (git-ignored) on every build. Gradle run on its own, without that file (a fresh
checkout built with `./gradlew`), falls back to version code 1 and version name 1.0, and such an APK
does not install over a released one: always build through `npx tauri android build`.

## Signing

The release build is signed when a `keystore.properties` file exists; without one it stays unsigned.
Gradle reads the file from the path in `ANDROID_KEYSTORE_PROPERTIES`, or else from
`src-tauri/gen/android/keystore.properties` (git-ignored). A relative `ANDROID_KEYSTORE_PROPERTIES` is
resolved against `src-tauri/gen/android` (the Gradle project), not against the shell's working
directory, so give an absolute path. The file holds three lines:

```properties
storeFile=<keystore file, absolute or relative to this file>
keyAlias=<key alias>
password=<keystore and key password>
```

The project's signing key is kept outside this repository, in the owner's private notes, and must
never be committed. Every APK has to be signed with that same key: Android refuses to install an
update signed with another key, and removing the app first deletes its training history.

## Check

With `B=$ANDROID_HOME/build-tools/36.0.0` and `APK` the built file:

```sh
$B/apksigner verify --verbose --print-certs "$APK"   # signed, schemes v2 and v3, the project certificate
$B/aapt2 dump badging "$APK"                          # label, id, version, SDK levels, permissions, native code
$B/zipalign -c -v 4 "$APK"                            # aligned
unzip -tq "$APK" && sha256sum "$APK"                  # complete; the SHA-256 goes with the file
```

## The generated project

`src-tauri/gen/android` was made by `npx tauri android init` and is kept in the repository without
build outputs. After the init these files were changed by hand: the app label in
`res/values/strings.xml`; in `AndroidManifest.xml` portrait orientation, `allowBackup="false"` and
`dataExtractionRules` pointing at `res/xml/data_extraction_rules.xml` (no cloud backup and no
device-to-device copy of the app's data: the training history moves only through the app's own copy
file); the launcher icons (from `npx tauri icon src-tauri/icons/icon.png`, Android part only); the
signing block in `app/build.gradle.kts`; `distributionSha256Sum` in
`gradle/wrapper/gradle-wrapper.properties` (the official checksum of the Gradle distribution the
wrapper downloads). Running the init again overwrites them.

## CI

The `build-android` job builds the same APK unsigned on every push and keeps it as the artifact
`StressTrainer-android-unsigned`. An unsigned APK cannot be installed; the job only proves the build.
When an attempt fails on a download (Maven Central answers 429 to busy runners), the job tries again
after 60 s and then 180 s, three attempts in all; the Gradle cache is saved only after a successful
build.

## Not tested without a device

This container has no emulator. The build, the signature and the manifest are checked as above; the
first start on a phone is not: the web view drawing the interface, the database and its startup
backup in the app's private folder, the export file written to the app's own folder on the shared
storage (`Android/data/<id>/files/Download`), the portrait lock, the system Back button, installing
an update over an older APK of the same key (the history must stay), and how the package installers
of vendor systems such as HyperOS treat a file from outside a store.
