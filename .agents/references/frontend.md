# Frontend

React 19, TypeScript, Vite and zustand. The code is in `frontend/src` and imports itself through the `@/` alias.

```
main.tsx, start.tsx   styles, mock transport, React root
App.tsx               boot stages and everything that runs while connected
platform/             bridge to Go, its types, phone and window helpers
platform/mock/        offline transport and fixtures
stores/               state from Discord and its reducers
stores/actions/       requests that change something
discord/              Discord's types and rules without state
router/               routes, tabs, links, panes of a phone
screens/              app shell, login, release warning
views/                features, one folder each
components/common/    shared controls
markdown/             parser, renderer, emoji, highlighting
i18n/                 messages and formatting
icons/, styles/       icons and tokens of Discord's client
extensions/           host of extension frontends
utils/                CDN addresses, dates, names, permissions, IDs
```

## Bridge

Call Go through `AppService`, `DiscordService`, `ExtensionService` and `NativeEvents` in `platform/native.ts`. Don't use `Call` and `Events` of `@wailsio/runtime` anywhere else, because mock mode replaces this transport. `Browser`, `Clipboard` and `Window` are fine.

Media from Discord goes through `proxied(url)`. The helpers in `utils/cdn.ts` already do that. Use `originalURL` for a link that leaves the app.

## Boot

`App.tsx` renders the stage that Go reports: `update-gate`, `login`, `connecting` or `connected`. After the gateway is ready it loads `AppService.snapshot()`, a document in the shape of Discord's READY. `createSnapshotStream` queues the dispatches that arrive in the meantime and applies the newer ones. Then `connect()` starts the extensions, the router, the notifications and the links, and returns a function that stops them.

Switching accounts reloads the page. Logging out does not, so module state that belongs to an account must reset on `LOGOUT`. Stores from `defineStore` and memos from `createMemo` do that themselves.

## Stores

Most stores come from `defineStore` and hold Maps with a version counter `v`.

- Reducers change the Maps in place, replace each changed entity with a new object and call `touch(store)`. A selector that returns an entity then renders again only when that entity changed.
- Register a reducer with `on(type, fn)`. Reducers run in the order in which `stores/index.ts` imports the stores, so a store comes after those it reads.
- `emit(type, data)` runs the reducers in one batch. Use it for local events too. `onDispatch` listeners run after the stores applied a gateway event.
- Never return a new array or object from a selector. Derive it with `createMemo` and the versions of all stores it reads.
- Most data has a getter for event handlers (`getUser`) and a hook for components (`useUser`).
- Large integers can arrive as strings. Read them with `num()`.
- A channel keeps about 200 messages. `useHistoryWindow` drops those far from the viewport, so a message that was loaded before can be missing later.

`isUnavailable`, permissions and mutes have many exceptions. Use `can`, `canInChannel`, `getChannelUnreadState` and `resolvedMessageNotifications` instead of reading the raw fields. Threads and muted channels count unread messages differently, for example.

## Actions

`api(method, path, body, query)` in `stores/actions/messages.ts` sends a request through Go and throws `DiscordAPIError` for a status of 400 or more, and with status 0 for a network failure.

- Keep the routes, the query order and the key order of the body as they are. They match Discord's client.
- A request belongs to the session that started it. After an `await`, check that the account is still the same before you change a store.
- An optimistic change needs a way back. `applyOwnPollVotes` returns a function that reverts it. The gateway repeats the change, and it must not count twice.
- Messages use their nonce to match the sent message with its gateway event. A retry keeps the nonce.
- `updateUserSettings` takes a patch of the settings. Go adds the unchanged fields of the section.
- `editUserSettings` does the same outside the settings window. Inside it, the patch goes into a draft that `setting()` already returns, and the bar at the bottom saves the whole draft in one request. Use it for every control that a settings page shows.
- `subscribeToGuild` and `subscribeChannel` ask the gateway for typing events and member list ranges. Without them those events don't arrive.

## Router

The routes are the ones of Discord's client. `parseRoute` turns a path into a `Route`, and `navigate`, `channelPath` and `navigateToGuild` create one. Each change selects the server and channel and reports the path to Go, which uses it as the `Referer`. Settings open over the current page.

Below 768 px the `<html>` element has the class `phone`, and `router/panes.ts` decides which pane is in front. A view with a side panel registers it with `useSideOpener`, so swipes and the Back button work.

## Text

`i18n/messages` contains Discord's messages with their hashed keys. `t(key, values)` returns a string and `tx(key, values)` returns React nodes. Tags in a message call the function of the same name in `values`. `S` in `i18n/strings.ts` gives names to keys that shared code uses.

The other languages contain only the keys that the source uses, and a missing one falls back to English. Write text that Discord doesn't have in plain English. Add `useLocale()` to the dependencies of memoized text.

## Markdown

`parseMessage` and the reduced parsers such as `parseTopic` and `parseBio` return nodes, and `<Markdown>` renders them. The rules and their order match Discord's client, so test a change with `src/markdown`. Mentions take their names from the stores when they render.

## Styles and icons

`tokens.css`, `text.css`, `fonts.css` and most files in `icons/` are generated. Don't edit them by hand. Use the tokens instead of fixed colors, because every theme and custom colors replace them. `darker` and `midnight` also have the class `theme-dark`.

`<SvgMasks />` is mounted once in `start.tsx`. Avatars and status dots refer to its masks.

## Extensions

`extensions/registry.ts` loads the frontend of each running extension as a JavaScript module and keeps what it adds to the app. The import map in `index.html` gives `react`, `react/jsx-runtime`, `@wailscord/api` and `@wailscord/api/icons` to the extensions, so they share the app's React. The modules behind it are in `extensions/shared`, and `vite.config.ts` builds them with stable names.

The public types are in `frontend/extension-api`. When you change the API, change both. `node extension-api/generate.mjs` updates the icon list. See the [documentation](https://wailscord.github.io/app/).

## Tests

`npm test` runs vitest in Node, without a DOM. `npm test -- src/stores` runs one folder. `npm run typecheck` checks the types.

## Mock mode

Run `WAILS_VITE_PORT=9300 npx vite --bypass-lock` in `frontend/` and open `http://127.0.0.1:9300/?mock`. The page then uses fixtures and never connects to Discord. Changes last until you reload. Other query parameters choose a state, for example `&stage=login` or `&appRelease=direct`. `platform/mock` reads them, and `mockQueryKeys` in `router/index.ts` lists them, so add a new one there.

To try real extensions in it, set `WAILSCORD_EXTENSIONS` to a folder of built extensions, for example `../wailscord-extensions/extensions`, and add `&extensions=<ids>` or `&extensions=all`. Their frontends run as in the app, but not their backends. `callTool(extension, name, args, targets)` in the console calls a frontend tool.

The fixtures are in `platform/mock/fixtures`. Add users in `users.ts`, servers with their channels and roles in `guilds.ts`, and messages with `Writer` from `kit.ts`. Keep the messages of a channel in order, oldest first. The clock of the fixtures rounds to the current hour. `state.ts` derives the state of the channels, and `snapshot.ts` creates the READY document.
