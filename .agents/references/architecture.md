# Architecture

Wailscord is a Discord client for macOS, Windows, Linux and Android. A Go process talks to Discord the way its Electron desktop client does, and on Android the way its Android app does. A React frontend runs in the system's web view. Wails v3 connects them.

The emulated release is pinned in `internal/discord/identity` (`identity.Pinned`). Changing a version there changes what the app claims to be, so check the new release for changed behavior first.

## Layout

```
main.go, window.go            start of the app and its window
internal/app                  Wails services, frontend events, everything that belongs to the desktop
internal/session              login, accounts and one running Discord session
internal/bus                  publish and subscribe inside the process
internal/discord/identity     pinned release, host detection, super properties
internal/discord/httpx        HTTP and WebSocket transport, cookies, rate limits, media proxy
internal/discord/rest         typed REST endpoints and a generic request
internal/discord/retry        reconnect and request delays
internal/discord/etf          Erlang term format and its conversion to JSON
internal/discord/gateway      gateway connection
internal/discord/state        cache of dispatches and REST results, permissions, snapshot
internal/discord/voice        voice, video and streams
internal/extension            runs installed extensions
internal/catalog              finds extensions on GitHub and downloads them
internal/updates              compares Discord's desktop releases with the pinned one
internal/apprelease           finds a newer release of Wailscord and the file for this system
internal/storage              data folder, JSON files, secrets
internal/games                detects running games
internal/spotify              shows what the user listens to
internal/clips                recordings of calls
internal/desktopidle          input inactivity, screen lock and sleep
internal/streamtools          counts running streaming apps
internal/androidhost          Go side of the Android activity
internal/paymentsdk           documents that host the payment providers
internal/paymentprivacy       blocks trackers in those documents
internal/xdg                  finds the app of a link scheme on Linux
internal/version              version of the app, set by release builds
sdk/                          separate Go module for extensions
frontend/                     React app, see frontend.md
build/                        build tasks and packaging of each system
docs/                         documentation site
```

`sdk/` is the public module `github.com/Wailscord/app/sdk`. The app uses it through a `replace` in `go.mod`. It also contains the types that both sides share: `sdk/snowflake`, `sdk/discord` (models) and `sdk/settingsproto` (user settings). It can't import the app, and a change to an exported name affects published extensions. Run its tests with `go test ./...` in `sdk/`.

## Contracts

### IDs and JSON

- Every ID in Go is a `snowflake.ID`. It is a string in JSON.
- The gateway uses ETF and converts each payload to JSON, so nothing above `gateway` sees ETF. Integers of 2^32 and above become strings, as in Discord's client. Decode such fields with `discord.FlexInt`.
- `state` keeps the original JSON of each entity and merges partial updates into it. It keeps unknown fields too.

### HTTP

All traffic to Discord goes through `httpx`, including media and update checks. It reproduces the TLS and HTTP/2 behavior, the headers and their order. Never create an `http.Client` for a Discord host.

On Android, `mobile.go` replaces the browser transport. It sends everything through OkHttp in `Network.java`, with the headers of Discord's Android app. Go keeps the cookies, and OkHttp adds its own headers.

Request bodies follow the key order of the official client, so use a struct instead of a map.

The frontend loads Discord media from `/dmedia/<host>/<path>`, which `httpx` serves with a cache on disk.

### Bus

| Topic | Payload |
|---|---|
| `discord.dispatch.<EVENT>` | `gateway.Dispatch`, published after `state` applied it |
| `discord.connection` | `session.ConnectionEvent` |
| `discord.credential_changed` | none |
| `discord.delegation_changed` | none |
| `discord.request` | `rest.Trace` |
| `desktop.idle` | idle status of the session |
| `app.update` | `updates.Status` |

Handlers run on the publisher's goroutine and must not block.

### Frontend bridge

`internal/app` binds 3 services. `AppService` covers the app and the login, `DiscordService` the Discord API and the gateway, and `ExtensionService` the extensions. `frontend/src/platform/native.ts` calls their methods by name, and `platform/types.ts` declares the types by hand. When you change a method, change both files and the mock transport in `platform/mock`. The frontend doesn't use the bindings that `wails3` generates.

The event names are constants in `internal/app` and handlers in `NativeEvents` of `native.ts`. These have rules:

- `discord:dispatch` contains `{t, s, d}`. The snapshot and the events can arrive in any order, so the frontend compares `s` with the snapshot's `gateway_seq`. Events with sequence 0 are local.
- `discord:connection` with `logged-out` clears the account. The page reloads when `switching` is true.
- `app:idle` and `app:stream-tools` contain a `revision`. Ignore one that is older than the value you have.
- `app:navigate`, `app:desktop-link` and `app:launch-link` have no target. The page asks for it with a `Take` method, which returns it once. This also works when a click started the app.
- `ext:event` contains `{ext, event, payload}`.

Embedded pages must never reach Go. `runtime_boundary.go` refuses runtime calls that don't come from the app's own document. Keep it before the Wails handlers in the middleware.

### Start and login

`AppService` reports a boot stage: `update-gate`, `login`, `connecting` or `connected`. The saved login isn't used until the first release check passes or the user accepts the warning. The user can also ignore a release. `updates.Status.Changes` then lists what differs, `ignored-update.json` keeps the list, and the warning stays away until something else changes. A newer release of Wailscord comes with `BootInfo.release` and doesn't hold the login back. A login that finishes after a logout or a switch must not take effect, so check the login generation after each wait.

### Extensions

`internal/extension` loads each folder in `extensions` of the data folder and reads its `manifest.json`. A backend is a WebAssembly module, which wazero runs, or a native program. Both speak JSON-RPC over standard input and output (`sdk/jsonrpc`). `/extensions/<id>/<revision>/` serves the frontend files, only while the extension runs. The app has no built-in extensions.

The API has its own [documentation](https://wailscord.github.io/app/).

`internal/catalog/featured.go` lists the repositories that come first in Browse. `internal/catalog/flagged.json` lists extensions that are malicious or potentially malicious. The app contains a copy and downloads the current file from the default branch together with the catalog, so a pushed entry reaches people without a release. Don't move the file, because released versions know its address. An entry without `id` covers every extension of the repository, and people see the `reason` in the warning:

```json
[{ "repo": "owner/name", "id": "clock", "level": "malicious", "reason": "It sends your login to another website." }]
```

### Preferences

`internal/app/preferences.go` keeps Wailscord's own switches. A switch that belongs to the system is applied before the file is saved, so a refused one stays off. The system owns `openAtLogin`, so the app reads it from there.

## Systems

Files with the suffix `_darwin`, `_windows`, `_linux` or `_android` contain the code of one system. Android also matches the `linux` build tag, so Linux desktop files need `linux && !android`.

### macOS

Closing the window hides the app. The menu bar item exists only during a call.

### Windows

- The page runs at `http://wails.localhost`, which embedded pages can reach. That is why runtime calls need the `x-wails-client-id` header, which another origin can't send.
- WebView2 has no content rules, so the tracker rules for payment frames don't apply there.
- The frontend draws the window buttons.

### Linux

- The build uses the `purego` tag, GTK 4 and WebKitGTK 6.0. It needs no C compiler and works on every host: `wails3 task linux:build ARCH=amd64`.
- `build/linux/appimage/Dockerfile` is the container that assembles the AppImage, because it bundles WebKitGTK and GStreamer.
- Tokens go to the Secret Service. Without one they go to an encrypted `secrets.json`, whose key lies in the same folder. Programs of the same user can decrypt it.
- An AppImage has to start through its own file (`APPIMAGE`), not through the path of the running program.
- Without a visible tray, closing the window quits the app.

### Android

- `build/android` replaces the activity of Wails. `WailscordHost.java` and `internal/androidhost` talk to each other over the bridge.
- Only the page at `https://wails.localhost` gets the message port to Go. Go answers all its requests in `exchange.go`, because Wails drops status codes and headers.
- `Guest.java` shows Activities and videos in a second web view with its own storage profile. `Requests.java` applies the content rules, except to WebSockets.
- The host outlives the activity. Android can recreate the activity at any time, and the page and the call continue.
- `host_android.go` serves the page only after Wails has started. Wails drops messages from the page that arrive earlier, and without its first message the page never gets an event.
- Nothing keeps the process alive in the background. `Push.java` receives Discord's push notifications from Firebase and shows them without Go or the page, so everything it needs is in the preferences of `PushStore.java`. The frontend writes the notification settings there and Go the accounts.
- Android builds need `FIREBASE_API_KEY`, the Firebase API key of Discord's Android app. It stays out of the repository: locally it is in `.envrc`, on GitHub it is a secret.
- `internal/app/push.go` registers the push token when a session is ready, when the token changes and when an account is removed. With several accounts it uses Discord's device sync.
- While the app is in the foreground, the page shows the notifications and `Push.java` ignores messages and calls. In the background it is the other way round.
- `NotificationActions.java` starts only the Go side for a reply, Mark as Read or a declined call. These requests need the login but no gateway connection, and Android stops the receiver after 10 seconds.
- `Device.java` reports the network and `MainActivity.java` whether the app is in the foreground. `Session.SetAppActive` then marks the session as idle and AFK, because Discord sends no pushes for an active session.
