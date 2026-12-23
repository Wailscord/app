# Wailscord extensions

[Wailscord](https://github.com/Wailscord/app) is an unofficial Discord client for macOS, Windows, Linux and Android. Extensions can change how it looks and add features to it.

An extension has a frontend, a backend, or both:

- The frontend is a JavaScript module that runs inside the client's window. It adds things to the interface, such as buttons and settings pages, and it can read everything the client has loaded.
- The backend is a Go program that runs beside the window. It does the work that needs files or runs while the window is closed. Compiled to WebAssembly, one build works on every system. An extension that needs more than the sandbox allows can ship a native program for desktop systems.

People install extensions in Settings > Extensions > Browse. The list comes from GitHub. To publish an extension, add a topic to your repository and push a tag.

[Build your first extension](/guide/start)

## Credits

Wailscord exists because of [Discord Userdoccers](https://discord.food). Its contributors document the parts of Discord's API that Discord itself doesn't, and most of the client was built from their pages. When an extension talks to Discord, look there for endpoints and gateway events.

Wailscord isn't affiliated with Discord. Discord's terms don't allow unofficial clients, and accounts have been banned for automated actions. Keep that in mind when your extension sends requests for its users.

## For AI agents

This documentation also comes as plain text: [llms.txt](https://wailscord.github.io/app/llms.txt) lists the pages, and [llms-full.txt](https://wailscord.github.io/app/llms-full.txt) has all of them in one file.
