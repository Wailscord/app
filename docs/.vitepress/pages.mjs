export const site = "https://wailscord.github.io/app/";

export const groups = [
  {
    text: "Guide",
    items: [
      { text: "Introduction", link: "/", about: "What an extension can do and how it is built" },
      { text: "Your first extension", link: "/guide/start", about: "From the template to a running extension" },
      { text: "Manifest", link: "/guide/manifest", about: "Every field of manifest.json, settings and permissions" },
      { text: "Frontend", link: "/guide/frontend", about: "Menus, buttons, dialogs, settings pages and Discord data" },
      { text: "Backend", link: "/guide/backend", about: "The Go side: requests, events, storage and errors" },
      { text: "Working with other extensions", link: "/guide/dependencies", about: "Dependencies and services" },
      { text: "Tools for AI agents", link: "/guide/tools", about: "Let agents use an extension through MCP" },
      { text: "Publishing", link: "/guide/publishing", about: "Releases, the catalog and updates" },
      { text: "Backends in other languages", link: "/guide/protocol", about: "The JSON-RPC protocol between Wailscord and a backend" },
    ],
  },
  {
    text: "Reference",
    items: [
      { text: "Frontend API", link: "/reference/frontend", about: "Every export of @wailscord/api" },
      { text: "Hooks", link: "/reference/hooks", about: "Every value of the client an extension can change" },
      { text: "Components", link: "/reference/components", about: "React components with Discord's look" },
      { text: "Discord types", link: "/reference/discord", about: "Objects from Discord's API in TypeScript" },
      { text: "Go SDK", link: "/reference/go", about: "Every export of the Go package sdk" },
      { text: "Go packages", link: "/reference/packages", about: "The test client and the Discord types for Go" },
    ],
  },
];
