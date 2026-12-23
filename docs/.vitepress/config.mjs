import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig } from "vitepress";
import { groups, site } from "./pages.mjs";

const file = (link) => `${link === "/" ? "/index" : link}.md`.slice(1);

async function writeTextVersions({ srcDir, outDir }) {
  const index = ["# Wailscord extensions", "", "> How to build extensions for Wailscord, an unofficial Discord client.", ""];
  const full = [];
  for (const { text, items } of groups) {
    index.push(`## ${text}`, "");
    for (const page of items) {
      const content = await readFile(path.join(srcDir, file(page.link)), "utf8");
      await mkdir(path.dirname(path.join(outDir, file(page.link))), { recursive: true });
      await writeFile(path.join(outDir, file(page.link)), content);
      index.push(`- [${page.text}](${site}${file(page.link)}): ${page.about}`);
      full.push(content.trim());
    }
    index.push("");
  }
  index.push("## Optional", "", `- [Everything in one file](${site}llms-full.txt)`, "- [Discord Userdoccers](https://docs.discord.food/llms.txt): Discord's API for user accounts", "");
  await writeFile(path.join(outDir, "llms.txt"), index.join("\n"));
  await writeFile(path.join(outDir, "llms-full.txt"), `${full.join("\n\n")}\n`);
}

export default defineConfig({
  title: "Wailscord",
  description: "Build extensions for Wailscord, an unofficial Discord client",
  base: "/app/",
  cleanUrls: true,
  lastUpdated: false,
  srcExclude: ["node_modules/**"],
  head: [["link", { rel: "icon", type: "image/svg+xml", href: "/app/logo.svg" }]],
  buildEnd: writeTextVersions,
  themeConfig: {
    logo: "/logo.svg",
    outline: "deep",
    search: { provider: "local" },
    sidebar: groups.map(({ text, items }) => ({ text, items: items.map(({ text: name, link }) => ({ text: name, link })) })),
    socialLinks: [{ icon: "github", link: "https://github.com/Wailscord/app" }],
    footer: { message: `<a href="/app/llms.txt">llms.txt</a>` },
  },
});
