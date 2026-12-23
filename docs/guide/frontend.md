# Frontend

The default export of your module is a function. Wailscord calls it with a context, `ctx`, once the backend is ready.

```tsx
import { defineExtension } from "@wailscord/api";

export default defineExtension((ctx) => {
  ctx.ui.addContextMenuItem("message", {
    id: "copy-upper",
    label: "Copy in Capitals",
    onSelect: ({ message }) => {
      void navigator.clipboard.writeText(message.content.toUpperCase());
      ctx.ui.toast("Copied");
    },
  });
});
```

Everything you add through `ctx` goes away when the extension stops. If you start something yourself, such as a timer, return a function that ends it.

Wailscord provides `react`, `react/jsx-runtime`, `@wailscord/api` and `@wailscord/api/icons` at run time. Mark them as external in your bundler, as the template does. A second copy of React would break hooks.

The package `@wailscord/api` contains only types. It is attached to the [SDK's releases](https://github.com/Wailscord/app/releases) and the template already depends on it.

## Places in the UI

`ctx.ui.addSlot` renders a component in one of these places:

| Slot | Where |
|---|---|
| `message.accessories` | Below the content of a message |
| `message.decorations` | After the time of a message |
| `message.toolbar` | In the toolbar over a message |
| `channel.header.toolbar` | Above the chat, before the search field |
| `user.profile.sections` | At the end of a profile |
| `account.panel.buttons` | Beside the microphone button |
| `guild.header.menu` | At the end of a server's menu |
| `testMode.actions` | In the notice of Application Test Mode |
| `app.overlays` | Above everything, for floating panels |

```tsx
ctx.ui.addSlot("message.decorations", ({ message }) => <Text variant="body-xs/normal">{message.content.length}</Text>);
```

[SlotProps](/reference/frontend#slotprops) lists the props of each slot.

`ctx.ui.addContextMenuItem` adds to the menus of a `message`, `attachment`, `user`, `channel`, `guild`, `role`, `emoji`, `sticker`, `sound`, `event`, `stage` or a game in the `library`. The callback receives what was clicked. A message can come from a search, in a channel the user never opened. `source` tells you.

`ctx.ui.openModal` opens a dialog, `ctx.ui.toast` shows a short notice, and `ctx.ui.addSettingsSection` adds a page to the settings.

## Look

Use the [components](/reference/components) from `@wailscord/api`. They already follow the user's theme. For your own CSS, use Discord's variables, for example `var(--text-default)` or `var(--background-surface-high)`. Styles apply to the whole window, so start your class names with something unique. On a narrow window, such as a phone, the page has the class `phone` at its root.

## Discord data

`ctx.data` reads what the client has loaded. It never sends a request. In a component, use `useData` so that it renders again when the data changes:

```tsx
import { useData } from "@wailscord/api";

function ServerName({ id }: { id: string }) {
  const name = useData((data) => data.getGuild(id)?.name);
  return <>{name}</>;
}
```

`ctx.discord.on` receives gateway events, and `ctx.discord.request` sends requests:

```ts
ctx.discord.on("MESSAGE_CREATE", ({ d }) => console.log(d));

const pins = await ctx.discord.request("GET", `/channels/${id}/messages/pins`);
```

A request needs `discord.read` or `discord.write` in the manifest. It goes through the client's own connection and waits for rate limits. If Discord refuses, the promise rejects with a [DiscordError](/reference/frontend#discorderror).

Don't keep account data in variables outside the activate function. The user can switch accounts, and `ctx.data.getLogin()` returns a new object when that happens.

## Talking to the backend

```ts
const words = await ctx.backend.call<number>("count", { text });
ctx.backend.on("progress", (percent) => console.log(percent));
```

`call` runs a method that the backend registered with `Host.Handle`. `on` receives what it sends with `Host.Emit`.
