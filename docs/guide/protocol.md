# Backends in other languages

You can write a backend in any language. It has to be a native program or a WebAssembly module for WASI preview 1 that speaks [JSON-RPC 2.0](https://www.jsonrpc.org/specification) over standard input and output, with one message per line.

You still need Go to package a WebAssembly module. Build the module, then run `go run github.com/Wailscord/app/sdk/cmd/wailscord-ext@latest pack -version v1.0.0`. A native program needs a file per system and processor, which the tool can only build from Go, so you have to write those ZIP files and `extension.json` yourself in the format of [Release](/reference/go#release).

## Start and stop

Wailscord first sends the request `initialize` with the manifest, the settings, the platform and the data folder ([InitializeParams](/reference/go#initializeparams)). Register everything you need, then answer with `{}`.

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"api":1,"platform":"linux","manifest":{},"settings":{},"dataDir":"/data"}}
{"jsonrpc":"2.0","id":1,"result":{}}
```

When the extension stops, Wailscord sends `shutdown` and closes standard input after your answer.

## What Wailscord sends

| Method | Kind | Parameters |
|---|---|---|
| `call` | Request | [MethodParams](/reference/go#methodparams), a call from the frontend |
| `serviceCall` | Request | [ServiceParams](/reference/go#serviceparams) |
| `tool` | Request | [ToolCall](/reference/go#toolcall) |
| `guard` | Request | [GuardParams](/reference/go#guardparams) |
| `event` | Notification | [EventParams](/reference/go#eventparams) |
| `settingChanged` | Notification | [SettingChange](/reference/go#settingchange) |
| `serviceChanged` | Notification | [ServiceChange](/reference/go#servicechange) |
| `toolsChanged` | Notification | None |

## What a backend can send

| Method | Permission | Parameters |
|---|---|---|
| `log`, `emit`, `unsubscribe` (notifications) | None | [LogParams](/reference/go#logparams), [EmitParams](/reference/go#emitparams), [SubscribeParams](/reference/go#subscribeparams) |
| `provide` | None | [ServiceParams](/reference/go#serviceparams) |
| `subscribe` | `events` | [SubscribeParams](/reference/go#subscribeparams) |
| `service.call`, `service.watch` | `services` | [ServiceParams](/reference/go#serviceparams) |
| `tools.list`, `tools.watch` | `tools` | None |
| `tools.call` | `tools` | [ToolCallParams](/reference/go#toolcallparams) |
| `extensions.list` | `extensions` | None |
| `extensions.enable` | `extensions` | [EnableParams](/reference/go#enableparams) |
| `extensions.change` | `extensions` | [ChangeParams](/reference/go#changeparams) |
| `storage.get`, `storage.set`, `storage.delete` | `storage` | [StorageParams](/reference/go#storageparams) |
| `fetch` | `network` | [FetchRequest](/reference/go#fetchrequest) |
| `discord.connected` | None | None |
| `discord.login`, `discord.sessionId` | `discord.read` | None |
| `discord.request` | `discord.read` for GET, otherwise `discord.write` | [RequestParams](/reference/go#requestparams) |
| `discord.updateUserSettings` | `discord.write` | [SettingsParams](/reference/go#settingsparams) |
| `discord.upload` | `discord.write` | [UploadParams](/reference/go#uploadparams) |
| `discord.createSticker` | `discord.write` | [StickerParams](/reference/go#stickerparams) |
| `discord.gatewaySend` | `discord.gateway` | [GatewayParams](/reference/go#gatewayparams) |
| `presence.setActivity` | `discord.gateway` | [ActivityParams](/reference/go#activityparams) |
| `state.*` | `discord.read` | [StateParams](/reference/go#stateparams) |

Each method of [State](/reference/go#state) has a request with the same name, for example `state.channelInfo` or `state.guilds`.

To cancel a request, send the notification `cancel` with its `id`. Wailscord cancels its own requests the same way.

## Errors

| Code | Meaning |
|---|---|
| `-32601` | Unknown method |
| `-32603` | Any other error |
| `-32001` | The manifest lacks the permission |
| `-32002` | Nobody is signed in |
| `-32003` | The other extension is off |
| `-32004` | Cancelled |
| `-32010` | Discord refused. `data` is an [APIError](/reference/go#apierror). |
| `-32011` | The network failed |
