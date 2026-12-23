# Publishing

Wailscord finds extensions on GitHub. There is no store to register with.

1. Make your repository public and add the topic `wailscord-extension` to it.
2. Commit and push your changes, then push a tag such as `v1.0.0`. The template's action builds the extension and creates a release with the same name.

About 10 minutes after the release, the extension shows up in Settings > Extensions > Browse. Refresh there looks right away. The repository's description, stars and the manifest of the latest release appear there.

## What a release contains

`wailscord-ext pack` writes these files into `release`:

- `extension.json` has the manifest and lists the packages with their size and SHA-256 hash. The [reference](/reference/go#releasefile) describes the format.
- The packages are ZIP files. An extension with a native backend has one per system and processor. Every other extension has one.

Wailscord reads `extension.json` from your latest release and downloads the package for the user's system. It refuses a file whose hash doesn't match.

You can also build and upload the files yourself:

```sh
npm run build
go tool wailscord-ext pack -version v1.0.0
gh release create v1.0.0 release/*
```

## Updates

Push a new tag. Wailscord compares the version with the installed one and shows an Update button. If the new version asks for more permissions, it says so first. Pre-releases don't reach users, because GitHub never counts them as the latest release.

## Several extensions in one repository

One repository can offer many extensions. Each one shows up on its own in Browse, and people install, update and remove it on its own. Put every extension into its own folder, without a `manifest.json` at the root:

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

Run `wailscord-ext` at the root. It handles every extension, or only the ones you name:

```sh
go tool wailscord-ext build
go tool wailscord-ext build clock
```

To try one, link its folder into the extensions folder:

```sh
ln -s "$PWD/extensions/clock" "<extensions folder>/clock"
```

### Versions

Each extension keeps the `version` of its own manifest, so `-version` doesn't work here. The Git tag only names the release. Raise the version of every extension you changed, because Wailscord offers an update only for a higher version.

Compare with the previous release, so you don't forget one. Use these steps in the release workflow instead of `pack -version`:

```yaml
- run: gh release download --pattern extension.json --output previous.json || true
  env:
    GH_TOKEN: ${{ github.token }}
- run: go tool wailscord-ext pack -previous previous.json
```

`pack` fails and names each extension whose package changed while its version stayed the same. The first release has no previous file, and that is fine. The same source gives the same package, but another version of Go or of your build tools can change it. Pin them in `go.mod` and `package-lock.json`.

Always pack all extensions for a release. Browse shows only what the latest release contains.

## Limits

GitHub limits searches to 10 per minute for each IP address. If Browse shows an error after several refreshes, wait a minute.

## Featured extensions

A few extensions show first, with a star. That list is part of [Wailscord's source](https://github.com/Wailscord/app/blob/main/internal/catalog/featured.go).
