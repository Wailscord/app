# Frontend

The default export of your module is a function that Wailscord calls with a context, `ctx`, once the backend is ready.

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

Wailscord removes everything you added through `ctx` when the extension stops, so you only have to clean up what you started yourself, such as a timer. Return a function that does it.

Wailscord provides `react`, `react/jsx-runtime`, `@wailscord/api` and `@wailscord/api/icons` at run time. Mark them as external in your bundler, as the template does, because a second copy of React would break hooks.

The package `@wailscord/api` contains only types. The template already depends on it, and you can get it from the [SDK's releases](https://github.com/Wailscord/app/releases) for any other project.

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
| `attachment.text` | Below the preview of a text file |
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
| `accounts.actions` | In the account switcher, beside the button that adds an account |
| `guild.header.menu` | At the end of a server's menu |
| `testMode.actions` | In the notice of Application Test Mode |
| `app.overlays` | Above everything, for floating panels |

```tsx
ctx.ui.addSlot("message.decorations", ({ message }) => <Text variant="body-xs/normal">{message.content.length}</Text>);
```

[SlotProps](/reference/frontend#slotprops) lists the props of each slot.

`ctx.ui.addContextMenuItem` adds an entry to the menu of a `message`, `attachment`, `user`, `channel`, `guild`, `role`, `emoji`, `sticker`, `sound`, `event`, `stage`, a game in the `library` or the button of a `greeting`. The callback receives what was clicked. For a message, check `source`, because one from a search can be in a channel the user never opened.

`ctx.ui.openModal` opens a dialog, and `ctx.ui.openMedia` opens pictures and videos in the client's viewer. Use `ctx.ui.toast` for a short notice in the window and `ctx.ui.notify` for a system notification. You can also add a page to the settings with `ctx.ui.addSettingsSection`, a tab to the friends page with `ctx.ui.addFriendsTab` and a tab to the emoji picker with `ctx.ui.addPickerTab`.

## Changing the client

A slot adds something, while a hook changes what is already there. The client asks each hook for a value and uses your answer:

```ts
ctx.hooks.add("link.confirm", (ask, { url }) => ask && !url.startsWith("https://example.com/"));
```

The first argument is the current value, which is the answer of the previous extension if several use the same hook. If your function throws, the client goes on with the value it had. The list of all [hooks](/reference/hooks#hooks) says what each value means.

The client asks again when your settings change. If your answer depends on something else, call `ctx.hooks.refresh()` when that changes. Some hooks run each time the client renders, so keep them fast and return the same object if nothing changes.

To hide optional parts of the client, such as the gift button or the shop tab, use the hook `ui.visible`. Don't do it with CSS, because class names can change with any release.

`ctx.composer` reads and writes the text and files in the message box.

## Look

Use the [components](/reference/components) from `@wailscord/api`, which already follow the user's theme. In your own CSS, use Discord's variables, for example `var(--text-default)` or `var(--background-surface-high)`. Styles apply to the whole window, so start your class names with something unique. When the window is narrow, as on a phone, the page has the class `phone` at its root.

## Discord data

`ctx.data` reads what the client has already loaded, so it never sends a request. In a component, read it with `useData` so that the component renders again when the data changes:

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

A request needs `discord.read` or `discord.write` in the manifest. It goes through the client's own connection and waits for rate limits. If Discord refuses it, the promise rejects with a [DiscordError](/reference/frontend#discorderror).

By default, `ctx.discord.on` calls you after the client has applied an event. Pass `{ early: true }` to be called before that, for example to read a message that is about to be deleted. `ctx.discord.onRequest` tells you what the client itself is about to change, so you can tell the user's own actions from those of others.

Before you write a request yourself, check whether `ctx` has a method for it. `ctx.discord.sendMessage` and `ctx.discord.upload` send files the way the client does, and `ctx.guilds` changes the notification and privacy settings of a server. Links to files on Discord expire after a day, but you can renew them with `ctx.files.refreshUrls`.

`ctx.files.save` asks the user where to save a file you made. `ctx.fetch` gets data from other websites and needs the permission `network`.

Don't keep account data in variables outside the activate function, because the user can switch accounts. When that happens, `ctx.data.getLogin()` returns a new object.

## Talking to the backend

```ts
const words = await ctx.backend.call<number>("count", { text });
ctx.backend.on("progress", (percent) => console.log(percent));
```

`call` runs a method that the backend registered with `Host.Handle`, and `on` receives what the backend sends with `Host.Emit`.
