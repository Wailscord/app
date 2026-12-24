# Wailscord extensions

[Wailscord](https://github.com/Wailscord/app) is an unofficial Discord client for macOS, Windows, Linux and Android. With an extension, you can change how it looks and add features to it.

An extension has a frontend, a backend, or both:

- The frontend is a JavaScript module that runs inside the client's window. It adds things to the interface, such as buttons and settings pages, and can read everything the client has loaded.
- The backend is a Go program that runs beside the window, for work that needs files or has to go on while the window is closed. Compiled to WebAssembly, one build works on every system. If you need more than its sandbox allows, you can ship a native program for desktop systems.

People install extensions in Settings > Extensions > Browse, which gets its list from GitHub. To publish yours, add a topic to your repository and push a tag.

[Build your first extension](/guide/start)

## Credits

Wailscord exists because of [Discord Userdoccers](https://discord.food), whose contributors document the parts of Discord's API that Discord itself doesn't. Most of the client was built from their pages, and you'll find the endpoints and gateway events for your extension there too.

Wailscord isn't affiliated with Discord, whose terms don't allow unofficial clients. Accounts have been banned for automated actions, so keep that in mind when your extension sends requests for its users.

## For AI agents

This documentation is also available as plain text. [llms.txt](https://wailscord.github.io/app/llms.txt) lists the pages, and [llms-full.txt](https://wailscord.github.io/app/llms-full.txt) has all of them in one file.
