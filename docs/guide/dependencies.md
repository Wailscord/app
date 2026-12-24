# Working with other extensions

## Dependencies

List the extensions you need in `requires`:

```json
"requires": [
  { "id": "debug", "version": "^1.0.0" },
  { "id": "translator", "optional": true }
]
```

`version` takes ranges like the ones in npm: `^1.2.0`, `~1.2`, `>=1.0.0 <2.0.0`, `1.x` or `1.x || 2.x`. Leave it out to accept any version.

Wailscord starts required extensions first. If one is missing, it offers to install it from the catalog. When a required extension stops, yours stops too and starts again with it. An optional one never blocks your extension.

## Services of backends

A backend can offer functions to other extensions as a service. Name the service in the manifest and register it:

```json
"provides": ["translator.translate"]
```

```go
h.Provide("translator.translate", sdk.ServiceFunc(func(ctx context.Context, method string, args json.RawMessage) (any, error) {
	return translate(ctx, args)
}))
```

Another extension calls it with the permission `services`:

```go
var text string
err := h.CallService(ctx, "translator.translate", "run", request, &text)
```

If the dependency is optional, use `h.WatchService`, which tells you right away and after every change whether the service is available.

## Services of frontends

Frontends share JavaScript objects with each other, separately from the services of backends:

```ts
ctx.services.provide("translator.ui", { open });

ctx.services.watch<TranslatorUi>("translator.ui", (ui) => {
  // undefined while the other extension is off
});
```
