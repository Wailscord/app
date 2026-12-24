# Publishing

Wailscord finds extensions on GitHub, so there is no store to register with.

1. Make your repository public and add the topic `wailscord-extension` to it.
2. Commit and push your changes, then push a tag such as `v1.0.0`. The template's action builds the extension and creates a release with the same name.

About 10 minutes after the release, the extension shows up in Settings > Extensions > Browse, or right away if you choose Refresh there. Browse shows the repository's description and stars and the manifest of the latest release.

## What a release contains

`wailscord-ext pack` writes these files into `release`:

- `extension.json` has the manifest and lists the packages with their size and SHA-256 hash. The [reference](/reference/go#releasefile) describes the format.
- The packages are ZIP files. An extension with a native backend has one per system and processor, and every other extension has a single one.

Wailscord reads `extension.json` from your latest release and downloads the package for the user's system. It refuses a file whose hash doesn't match.

You can also build and upload the files yourself:

```sh
npm run build
go tool wailscord-ext pack -version v1.0.0
gh release create v1.0.0 release/*
```

## Updates

To publish an update, push a new tag. Wailscord compares its version with the installed one and shows an Update button. If the new version asks for more permissions, people see that before they update. Pre-releases don't reach users, because GitHub never counts them as the latest release.

## Several extensions in one repository

One repository can offer many extensions, which people see, install, update and remove separately. Put every extension into its own folder, without a `manifest.json` at the root:

```
go.mod
package.json
LICENSE
extensions/
  clock/
    manifest.json
    main.go
    frontend/index.tsx
  notes/
    manifest.json
    frontend/index.tsx
```

- `go.mod`, `package.json` and the build tools stay at the root. The Go backend of `clock` is the package `./extensions/clock`.
- Paths in a manifest start at the extension's folder. Build the frontend of `clock` into `extensions/clock/dist`.
- An extension without its own `LICENSE` gets the one from the root in its package.

Run `wailscord-ext` at the root, where it handles every extension or only the ones you name:

```sh
go tool wailscord-ext build
go tool wailscord-ext build clock
```

To try one, link its folder into the extensions folder:

```sh
ln -s "$PWD/extensions/clock" "<extensions folder>/clock"
```

### Versions

Each extension keeps the `version` of its own manifest and the Git tag only names the release, so `-version` doesn't work here. Raise the version of every extension you changed, because Wailscord offers an update only for a higher version.

To catch one you forgot, let `pack` compare with the previous release. Use these steps in the release workflow instead of `pack -version`:

```yaml
- run: gh release download --pattern extension.json --output previous.json || true
  env:
    GH_TOKEN: ${{ github.token }}
- run: go tool wailscord-ext pack -previous previous.json
```

`pack` fails and names each extension whose package changed while its version stayed the same. It accepts a missing previous file, so this works for the first release too. The same source gives the same package, but another version of Go or of your build tools can change it, so pin them in `go.mod` and `package-lock.json`.

Always pack all extensions for a release, because Browse shows only what the latest release contains.

## Limits

GitHub allows 10 searches per minute for each IP address. If Browse shows an error after several refreshes, wait a minute.

## Featured extensions

Browse shows a few extensions first, with a star. The list of them is part of [Wailscord's source](https://github.com/Wailscord/app/blob/main/internal/catalog/featured.go).

## Flagged extensions

Browse shows extensions that are or may be harmful last and marks them as Malicious or Potentially malicious. Wailscord also warns people before they install, update or turn on one of them. The [list](https://github.com/Wailscord/app/blob/main/internal/catalog/flagged.json) says why each one is on it.

To report an extension, open an [issue](https://github.com/Wailscord/app/issues) and say what it does and where you see that in its code.
