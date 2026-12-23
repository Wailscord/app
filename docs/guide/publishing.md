# Publishing

Wailscord finds extensions on GitHub. There is no store to register with.

1. Make your repository public and add the topic `wailscord-extension` to it.
2. Commit and push your changes, then push a tag such as `v1.0.0`. The template's action builds the extension and creates a release with the same name.

About 10 minutes after the release, the extension shows up in Settings > Extensions > Browse. Refresh there looks right away. The repository's description, stars and the manifest of the latest release appear there.

## What a release contains

`wailscord-ext pack` writes these files into `release`:

- `extension.json` has the manifest and lists the packages with their size and SHA-256 hash.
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

## Limits

GitHub limits searches to 10 per minute for each IP address. If Browse shows an error after several refreshes, wait a minute.

## Featured extensions

A few extensions show first, with a star. That list is part of [Wailscord's source](https://github.com/Wailscord/app/blob/main/internal/catalog/featured.go).
