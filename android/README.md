# TV2026 — Android

Native Android client (Kotlin + Jetpack Compose) of TV2026. It talks to the
Xtream Codes provider directly; no PC is needed. Porting plan: see the phases below.

## Status

| Phase | Content | State |
|---|---|---|
| 0 | Gradle project, Compose, Room, CI | ✅ |
| 1 | Keystore credentials, Xtream client, catalog refresh into Room, tolerant search | ✅ |
| 2 | Browsing: movies / series grids, categories, sort, search, details, live channels + now/next | ✅ first cut (favorites, "continue watching", TMDB: todo) |
| 3 | Playback with **libVLC** behind a `PlayerEngine` interface: ConnectionLock, resume points, auto-reconnect, audio/subtitle tracks, picture-in-picture, media keys | ✅ first cut (lock-screen controls / MediaSession, background audio: todo) |
| 4 | Downloads (foreground service, Range resume, queue) + library | todo |
| 5 | Full EPG, guide search, reminders (exact alarms), recording | todo |
| 6 | Android TV (Compose for TV, D-pad) | todo |
| 7 | Signed release, GitHub Releases APK, update check | todo |

## Layout

```
app/src/main/java/io/tv2026/android/
├── core/model        domain types (port of src/shared/types)
├── core/net          XtreamClient (port of src/main/xtream/XtreamClient.ts)
├── core/connection   ConnectionLock — 1 provider connection, playback > download
├── core/security     Keystore credential store, log scrubber
├── core/player       PlayerEngine (libVLC impl), PlaybackController (lock, resume, reconnect)
├── core/db           Room entities, DAO, query builder
├── core/data         CatalogRepository, SearchText
└── ui/               Compose screens (settings, catalog, details, live)
```

Hard rules carried over from the desktop app (see `../ARCHITECTURE.md`):
one provider connection at a time; credentials never in Room or logs; never
cache the redirected signed media URL; downloads must be resumable.

## Build

Requires JDK 17 and the Android SDK (platform 36 — libVLC 3.7 needs compileSdk 36).

```bash
export JAVA_HOME=/path/to/jdk17 ANDROID_HOME=$HOME/Android/Sdk
./gradlew testDebugUnitTest      # unit tests
./gradlew assembleDebug          # → app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-universal-debug.apk
```

The build produces one APK per CPU type plus `app-universal-debug.apk`.
When unsure (and for TV boxes, which often run 32-bit Android), install the
universal one; `app-arm64-v8a-debug.apk` is the smaller choice for recent phones.

## Player

libVLC (3.7.x) is the default engine: hardware decoding when the device
supports the codec, software otherwise, so MPEG-2, VC-1, Xvid, DTS, TrueHD,
ASS subtitles, teletext… all play. `PlayerEngine` keeps the door open for an
ExoPlayer engine on Android TV boxes (Dolby Vision) if ever needed.

Create `local.properties` with `sdk.dir=/path/to/Android/Sdk` if `ANDROID_HOME` is not set.
