# Backend

A backend is a Go program whose `main` calls `sdk.Run` with a function that sets the extension up.

```go
package main

import (
	"context"
	"encoding/json"

	"github.com/Wailscord/app/sdk"
)

func main() { sdk.Run(start) }

func start(ctx context.Context, h *sdk.Host) error {
	h.Handle("greet", func(ctx context.Context, args json.RawMessage) (any, error) {
		return "Hello", nil
	})
	return nil
}
```

Register everything before `start` returns, because the frontend starts right after it. If `start` returns an error, the extension shows as failed with that text.

The context ends when the extension stops. If you have work to finish before the backend exits, do it in `h.OnStop`, which has 3 seconds.

The same code compiles to WebAssembly and to a native program, and `go tool wailscord-ext build` picks the one your manifest names.

## Discord

```go
raw, err := h.Discord().Request(ctx, "GET", "/users/@me", nil, nil)
```

Requests go through the client's connection and wait for rate limits. If Discord answers with an error, you get an `*sdk.APIError` with the status and Discord's code:

```go
if e, ok := errors.AsType[*sdk.APIError](err); ok && e.Status == 403 {
	// The user may not do this.
}
```

`h.Discord().State()` reads what the client has already loaded, so it never sends a request. Objects are Discord's JSON with later updates merged in. DMs and members refer to users only by ID, so look the users up separately. [Lookup](/reference/go#state) finds an object by its IDs, and `ChannelInfo` says what the account may do in a channel.

To put a reason into the server's audit log, send the request with `sdk.WithReason(ctx, "Spam")`.

`h.SetActivity(ctx, activity)` shows an activity in the user's status, and `nil` removes it. It needs the permission `discord.gateway`.

If your extension asks the user something before it acts, read `login := h.Discord().CurrentLogin()` before you ask and send the request with `sdk.WithLogin(ctx, login)`. The request then fails if the user signed out or switched accounts in the meantime.

## Events

```go
h.Subscribe(sdk.TopicDispatch+"MESSAGE_CREATE", func(e sdk.Event) {
	if d, ok := e.Dispatch(); ok {
		h.Logger().Info("message", "data", string(d.Data))
	}
})
```

Subscribing needs the permission `events`. `discord.dispatch.*` matches every gateway event, and the constants that start with `Topic` in the [reference](/reference/go) are the other topics.

Events arrive in order and the next one waits for your function, so start a goroutine for slow work. On Android, no events arrive while the app is in the background.

## Storage and files

`h.Store(ctx, key, value)` keeps any value that can be written as JSON, and `h.Load` reads it. The frontend sees the same values through `ctx.storage`. Both need the permission `storage`.

`h.DataDir()` is a folder for your files, which stays when the extension is updated and is deleted when the user removes it.

## Network

A WebAssembly backend can't open connections itself, so use `h.Fetch` for requests to other sites. It needs the permission `network`:

```go
res, err := h.Fetch(ctx, sdk.FetchRequest{URL: "https://example.com/data.json"})
```

An answer can have up to 32 MB. For a large file, set `File` to a name so that Wailscord stores the answer in `h.DataDir()`, which is faster and allows up to 256 MB. If a file with that name exists, it is replaced only when the request succeeds with a 2xx status.

A native backend can use `net/http` directly.

## Settings

`h.Setting("key")` returns the current value or its default, with numbers as `float64`. `h.OnSettingChange` tells you when the user changes a setting.

## Logs

`h.Logger()` writes to Wailscord's log, where anything you print to standard error ends up too. Don't print to standard output, because the protocol uses it.
