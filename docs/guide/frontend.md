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
| `message.above` | Between the name and the content of a message |
| `message.accessories` | Below the content of a message |
| `message.decorations` | After the time of a message |
| `message.toolbar` | In the toolbar over a message |
| `message.editor` | Below the text field while the user edits a message |
| `message.reaction` | Inside a reaction, after its count |
| `message.embed` | In the box of an embed |
| `attachment.file` | Below the card of a file without a preview |
| `attachment.text` | Under the preview of a text file |
| `attachment.audio` | Below the controls of an audio player |
| `channel.header.toolbar` | Above the chat, before the search field |
| `composer.buttons` | In the message box, before the buttons for GIFs and emoji |
| `upload.actions` | On a file that waits in the message box |
| `attachment.actions` | On a file in a message |
| `gif.picker.header` | Beside the search field of the GIF picker |
| `user.profile.sections` | At the end of a profile |
| `user.badges` | After the badges in a profile |
| `member.decorations` | After a name in the member list |
| `dm.decorations` | At the end of a conversation in the DM list |
| `channel.decorations` | After the name of a channel or category |
| `guilds.top` | Below the home button in the list of servers |
| `friends.add` | Below the form that adds a friend |
| `voice.stream` | On the stream the user shares in a call |
| `account.panel.buttons` | Beside the microphone button |
| `guild.header.menu` | At the end of a server's menu |
| `testMode.actions` | In the notice of Application Test Mode |
| `app.overlays` | Above everything, for floating panels |

```tsx
ctx.ui.addSlot("message.decorations", ({ message }) => <Text variant="body-xs/normal">{message.content.length}</Text>);
```

[SlotProps](/reference/frontend#slotprops) lists the props of each slot.

`ctx.ui.addContextMenuItem` adds to the menus of a `message`, `attachment`, `user`, `channel`, `guild`, `role`, `emoji`, `sticker`, `sound`, `event`, `stage`, a game in the `library` or the button of a `greeting`. The callback receives what was clicked. A message can come from a search, in a channel the user never opened. `source` tells you.

`ctx.ui.openModal` opens a dialog, `ctx.ui.toast` shows a short notice, and `ctx.ui.notify` sends a notification of the system. `ctx.ui.openMedia` opens pictures and videos in the client's viewer. `ctx.ui.addSettingsSection` adds a page to the settings, `ctx.ui.addFriendsTab` a tab to the friends page, and `ctx.ui.addPickerTab` a tab to the picker for emoji.

## Changing the client

A slot adds something. A hook changes what is already there. The client asks each hook for a value and uses your answer:

```ts
ctx.hooks.add("link.confirm", (ask, { url }) => ask && !url.startsWith("https://example.com/"));
```

The first argument is the current value. If several extensions use the same hook, each one gets the answer of the one before. If your function throws, the client goes on with the value it had. The list of all [hooks](/reference/hooks#hooks) says what each value means.

The client asks again after a change of your settings. If your answer depends on something else, call `ctx.hooks.refresh()` when that changes. Some hooks run each time the client renders, so keep them fast and return the same object if nothing changes.

`ui.visible` hides optional parts of the client, such as the gift button or the tab for the shop. Use it instead of CSS, because class names can change with any release.

`ctx.composer` reads and writes the text and files in the message box.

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

By default, `ctx.discord.on` calls you after the client applied an event. With `{ early: true }` it calls you before, for example to read a message that is about to be deleted. `ctx.discord.onRequest` tells you what the client itself is about to change, so you can tell the user's own actions from those of others.

Use the ready methods where there is one. `ctx.discord.sendMessage` and `ctx.discord.upload` send files the way the client does, and `ctx.guilds` changes notification and privacy settings of a server. Links to files on Discord expire after a day. `ctx.files.refreshUrls` renews them.

`ctx.files.save` saves something you made, and the user picks the place. `ctx.fetch` gets data from other websites. It needs the permission `network`.

Don't keep account data in variables outside the activate function. The user can switch accounts, and `ctx.data.getLogin()` returns a new object when that happens.

## Talking to the backend

```ts
const words = await ctx.backend.call<number>("count", { text });
ctx.backend.on("progress", (percent) => console.log(percent));
```

`call` runs a method that the backend registered with `Host.Handle`. `on` receives what it sends with `Host.Emit`.
