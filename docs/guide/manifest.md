# Manifest

Every extension has a `manifest.json` at its root.

```json
{
  "$schema": "https://wailscord.github.io/app/manifest.schema.json",
  "api": 1,
  "id": "translator",
  "name": "Translator",
  "version": "1.2.0",
  "description": "Translates messages.",
  "author": "Your name",
  "permissions": ["network"],
  "settings": [
    {
      "key": "language",
      "label": "Language",
      "type": "select",
      "default": "en",
      "options": [
        { "value": "en", "label": "English" },
        { "value": "de", "label": "German" }
      ]
    }
  ],
  "frontend": "dist/index.js",
  "styles": ["dist/index.css"],
  "backend": { "wasm": "backend.wasm" }
}
```

`$schema` lets most editors complete the fields and mark mistakes.

| Field | Meaning |
|---|---|
| `api` | The version of the extension API, which is `1`. |
| `id` | Lowercase words and digits, joined by `.`, `-` or `_`. |
| `name` | What people see. |
| `version` | A [semantic version](https://semver.org). The release action replaces it with your tag, unless the repository has [several extensions](/guide/publishing#several-extensions-in-one-repository). |
| `description`, `author` | Shown in the catalog and on the extension's card. |
| `platforms` | Any of `macos`, `windows`, `linux` and `android`. Leave it out if the extension runs everywhere. |
| `permissions` | What the extension may do. See [below](#permissions). |
| `settings` | Options on the extension's card. See [below](#settings). |
| `frontend` | The path of a JavaScript module. |
| `styles` | The paths of CSS files that apply while the extension runs. |
| `backend` | `{ "wasm": "backend.wasm" }` or `{ "native": "translator" }`. |
| `requires`, `provides` | See [Working with other extensions](/guide/dependencies). |
| `tools` | See [Tools for AI agents](/guide/tools). |

## Choosing a backend

|  | WebAssembly | Native |
|---|---|---|
| Runs on | Every system | Every desktop system |
| Builds per release | 1 | 1 per system and processor |
| Files | Only its own data folder | Everything the user can access |
| Network | Through `Host.Fetch` | Direct, and it can listen on ports |

Choose WebAssembly unless you need to run other programs or a local server. With a native backend, you have to list the `platforms` it supports, and Android can't be one of them. Write the path without `.exe`, because Wailscord adds it on Windows.

## Permissions

People see these before they install an extension, and again when an update asks for more.

| Permission | Allows |
|---|---|
| `discord.read` | GET requests to Discord, and reading loaded data in the backend |
| `discord.write` | Other requests, uploads and changes to user settings |
| `discord.gateway` | Sending gateway commands |
| `events` | Receiving gateway events in the backend |
| `services` | Using services of other extensions |
| `tools` | Listing and calling the tools of other extensions |
| `extensions` | Listing other extensions, turning them on or off and changing their settings |
| `storage` | Keeping values after a restart |
| `network` | Requests to other websites |

Permissions only limit what Wailscord does for an extension. The frontend runs in the client's window and a native backend runs with the user's rights, so neither is sandboxed. Only a WebAssembly backend runs in a sandbox.

## Settings

| Type | Control | Value |
|---|---|---|
| `bool` | Switch | `true` or `false` |
| `string` | Text field | Text |
| `number` | Number field | A number |
| `select` | Dropdown with `options` | The `value` of an option |
| `secret` | Password field | Text that only the backend can read |

Every setting needs a `key`, a `label` and a `type`, while `description` and `default` are optional. If you add `"requires": "other-extension"`, the setting shows only while that extension runs.

Read settings with `ctx.settings.get()` in the frontend and `h.Setting("key")` in the backend. If these controls aren't enough, add your own page with `ctx.ui.addSettingsSection`.
