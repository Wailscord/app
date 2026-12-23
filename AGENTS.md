# Wailscord

An unofficial Discord client with an extension API. Go with [Wails v3](https://v3.wails.io) runs the session, and a React frontend runs in the system's web view. It behaves like Discord's desktop client towards Discord, and on Android like Discord's Android app.

## Commands

| Command | Purpose |
|---|---|
| `wails3 task dev` | run the app and reload on changes |
| `wails3 task build` | build the app |
| `wails3 task package` | build the files of a release |
| `wails3 task check` | build the frontend and run every check |
| `go test ./...` | test the app |
| `go test ./...` in `sdk/` | test the extension SDK |
| `npm test` in `frontend/` | test the frontend |
| `npm run typecheck` in `frontend/` | check the types |

Run the tests of the code you changed first.

## Rules

- Keep functions under 80 lines.
- Don't write code comments, except directives and the documentation of the public extension API (`sdk/` and `frontend/extension-api`).
- Write interface text in short, plain English.
- Don't use non-null assertions (`!`) in TypeScript.
- Send every request to Discord through `internal/discord/httpx`.
- Don't commit tokens or account data.

## References

- [Architecture](.agents/references/architecture.md): Go packages, contracts between Go and the frontend, differences between systems
- [Frontend](.agents/references/frontend.md): stores, actions, router, text, mock mode
- [Extension API](https://wailscord.github.io/app/)
