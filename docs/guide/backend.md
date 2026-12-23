# Backend

A backend is a Go program whose `main` calls `sdk.Run`. The function you pass sets the extension up.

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

Register everything before `start` returns, because the frontend starts right after it. If `start` returns an error, the extension shows as failed with that text. The context ends when the extension stops. Use `h.OnStop` for work that has to finish first. It has 3 seconds.

The same code compiles to WebAssembly and to a native program. `go tool wailscord-ext build` picks what your manifest names.

## Discord

```go
raw, err := h.Discord().Request(ctx, "GET", "/users/@me", nil, nil)
```

Requests go through the client's connection and wait for rate limits. An error from Discord is an `*sdk.APIError` with the status and Discord's code:

```go
if e, ok := errors.AsType[*sdk.APIError](err); ok && e.Status == 403 {
	// The user may not do this.
}
```

`h.Discord().State()` reads what the client has loaded without a request. Objects are Discord's JSON with later updates merged in. DMs and members contain user IDs, so look the users up separately. [Lookup](/reference/go#state) finds one by its IDs, and `ChannelInfo` says what the account may do in a channel.

`sdk.WithReason(ctx, "Spam")` puts a reason into the server's audit log.

`h.SetActivity(ctx, activity)` shows an activity in the user's status, and `nil` removes it. It needs the permission `discord.gateway`.

If your extension asks the user something before it acts, read `login := h.Discord().CurrentLogin()` first and send the request with `sdk.WithLogin(ctx, login)`. It fails if the user signed out or switched accounts in the meantime.

## Events

```go
h.Subscribe(sdk.TopicDispatch+"MESSAGE_CREATE", func(e sdk.Event) {
	if d, ok := e.Dispatch(); ok {
		h.Logger().Info("message", "data", string(d.Data))
	}
})
```

`discord.dispatch.*` matches every gateway event. Other topics are the constants that start with `Topic` in the [reference](/reference/go). This needs the permission `events`. Events arrive in order, so start a goroutine for slow work. On Android, no events arrive while the app is in the background.

## Storage and files

`h.Store(ctx, key, value)` keeps any value that JSON can hold, and `h.Load` reads it. The frontend sees the same values through `ctx.storage`. Both need the permission `storage`.

`h.DataDir()` is a folder for files. An update keeps it, and removing the extension deletes it.

## Network

A WebAssembly backend can't open connections itself. Use `h.Fetch` for requests to other sites, with the permission `network`:

```go
res, err := h.Fetch(ctx, sdk.FetchRequest{URL: "https://example.com/data.json"})
```

An answer can have up to 32 MB. For a large file, set `File` to a name. Wailscord then stores the answer in `h.DataDir()`, which is faster and allows up to 256 MB. If the request fails or the status isn't 2xx, a file that was there before stays.

A native backend can use `net/http` directly.

## Settings

`h.Setting("key")` returns the current value or its default. Numbers are `float64`. `h.OnSettingChange` tells you when the user changes one.

## Logs

`h.Logger()` writes to Wailscord's log. Anything a backend prints to standard error ends up there too. Don't print to standard output, because the protocol uses it.
