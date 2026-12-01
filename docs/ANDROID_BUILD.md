# Android build

The phone app is the same code as the Windows app, built with Tauri 2 for Android. The result is one
universal APK for 64-bit and 32-bit ARM phones (`arm64-v8a`, `armeabi-v7a`), from Android 7.0
(API 24, the lowest Tauri supports) up, compiled for and targeting API 37. It asks for no permission
except `INTERNET`, which the Tauri template needs for the app's own web view and which Android grants
without asking. The copy of the data and the error report are saved through the system «Сохранить»
dialog and a copy is opened through the system file picker (the official `dialog` and `fs` plugins,
registered for Android only; the files are content URIs the system hands over, so no storage permission
is needed).

The two text-file permissions of the `fs` plugin (`fs:allow-read-text-file`, `fs:allow-write-text-file` in
`capabilities/mobile.json`) are not narrowed by a scope on Android: the plugin opens every URL path,
`content://` and `file://` alike, without looking at a scope. So the app's own page code can read and write
any file the app itself can open, its database included. This is accepted because the page is bundled with
the app and shows no remote content; the rule that follows from it: never load remote content into the
app's web view while these permissions stand.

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
`major * 1000000 + minor * 1000 + patch` (0.4.0 gives 4000, 0.5.0 gives 5000, 0.5.1 gives 5001). Android installs an
APK over the app only if its version code is not lower, so every release raises the version; a rebuild of the same version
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

What a release APK must show:

- `apksigner`: `Verified using v2 scheme … true` and `v3 scheme … true`, one signer, certificate SHA-256
  `6062dc2948873c2fc0ef8450d46b812afa3b2b37877cc0cb8b39f9674cb3b5dd` (the project certificate; it is
  public, every APK carries it). Any other certificate, the Android debug one included, means the APK
  will not install over the user's app.
- `aapt2 dump badging`: `package: name='com.ludosiellll.stresstrainer'`, `versionName` equal to the
  version, `versionCode` higher than the last release, label «Тренажёр отбора»,
  `native-code: 'arm64-v8a' 'armeabi-v7a'`, no `application-debuggable` and no `testOnly`.
- `aapt2 dump permissions`: `INTERNET` and the app's own `…DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`
  (signature-level, added by `androidx.core`), nothing else.
- `zipalign`: `Verification successful`; `unzip -tq`: `No errors detected`.

## Release

A release is the universal APK above, signed with the project key, under the name
`StressTrainer-<version>.apk` with its SHA-256 in `StressTrainer-<version>.apk.sha256`:

```sh
export ANDROID_KEYSTORE_PROPERTIES=/absolute/path/to/keystore.properties
nice -n 10 npx tauri android build --apk --target aarch64 --target armv7 --ci
V=$(node -p "require('./package.json').version")
cp "$APK" "StressTrainer-$V.apk" && sha256sum "StressTrainer-$V.apk" > "StressTrainer-$V.apk.sha256"
```

The file goes to the phone first as a chat attachment. For a download link that needs no sign-in,
`.github/workflows/release-android.yml` builds, signs, checks and attaches both files to a GitHub release.
It runs only for a tag `v*` or when started by hand from the Actions tab, never on an ordinary push, and
it has two jobs:

- `build` reads the repository only (`contents: read`, checkout without a kept token). It builds and
  signs the APK and checks it as above: v2 and v3 with the project certificate and no other signer,
  `versionName` equal to `version` of `package.json` and `versionCode` equal to
  `major * 1000000 + minor * 1000 + patch` of it, both ARM kinds, no debug or test-only build, aligned
  and complete. It keeps the APK and its `.sha256` as a workflow artifact.
- `publish` (`contents: write`) only downloads that artifact and creates the release `v<version>`. It
  never sees the key and runs no build code. It runs only when the run was started from the tag
  `v<version>` that matches `package.json`: a tag that does not match fails the run, and a run started
  by hand from a branch builds and checks but publishes nothing (its log says so).

The workflow stays dormant until the owner adds three repository secrets (Settings → Secrets and
variables → Actions): `ANDROID_KEYSTORE_BASE64` (the keystore file in base64, `base64 -w0 <keystore>`),
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Without them a run prints «Подпись не настроена:
выпуск не публикуется.» and ends green, having built and published nothing. The key itself stays outside
this repository: `build` writes it to the runner's temporary folder for the build only, with the alias
and the password escaped for the Java properties format that Gradle reads (any character survives), and
removes it afterwards; no step prints a secret. Third-party actions are pinned by commit, with their tag
in a comment.

## Before and after an update

An update installs over the app only if it is signed with the project key and its version code is not
lower; then the history stays. Check after building a new version:

- the version code grew (`aapt2 dump badging`);
- the certificate is the project's (`apksigner`, above);
- the database path: the app keeps `trainer.db` and `backups/` where `app_config_dir()` points, which on
  Android is the app's private data folder (`activity.dataDir`, tauri 2.12.3 `PathPlugin.kt`
  `getConfigDir`). After a change of the `tauri` crate, read `getConfigDir` again: if it ever points
  elsewhere, an update would open an empty database and the old history would look lost;
- on the phone, the first time a new APK is installed over the old one: «Результаты» still show the old
  sets.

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
backup in the app's private folder, the system «Сохранить» dialog and file picker for the copy of the
data and the error report, the portrait lock, the system Back button, installing
an update over an older APK of the same key (the history must stay), and how the package installers
of vendor systems such as HyperOS treat a file from outside a store.
