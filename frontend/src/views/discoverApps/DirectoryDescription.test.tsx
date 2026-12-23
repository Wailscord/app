import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { DirectoryApplication } from "@/discord/appDirectory";
import { DirectoryDescription } from "./DirectoryDescription";

vi.mock("@/platform/native", () => ({ proxied: (url: string) => `/dmedia/${url.slice(8)}` }));
const settings = vi.hoisted(() => ({ hidden: false }));
vi.mock("@/views/settings/streamerMode", async (load) => ({
  ...await load<typeof import("@/views/settings/streamerMode")>(), useStreamerMode: () => settings.hidden,
}));

type Entry = NonNullable<DirectoryApplication["directory_entry"]>;
const render = (detailed_description: string, extra?: Entry) =>
  renderToStaticMarkup(<DirectoryDescription entry={{ detailed_description, ...extra }} />);

test("profiles demote headings, keep document blocks and leave message syntax literal", () => {
  const html = render([
    "# Heading", "## Details", "### Level three", "###### Level six", "**Bold** __underlined__ ~~old~~",
    "- One\n- Two", "> Quote", "| Column |\n| --- |\n| Cell |", "---", "```\n<unsafe>\n```",
    "<@1234> <#345> <t:1234> ||literal|| :wave: $x$",
  ].join("\n\n"));
  expect(html).toContain("<h2>Heading</h2><h3>Details</h3><h4>Level three</h4><h4>Level six</h4>");
  expect(html).toContain("<p><strong>Bold</strong> <u>underlined</u> <s>old</s></p>");
  expect(html).toContain("<ul><li>One</li><li>Two</li></ul><blockquote><p>Quote</p></blockquote>");
  expect(html).toContain("<td>Cell</td>");
  expect(html).toContain("<hr/><pre><code>&lt;unsafe&gt;");
  expect(html).toContain("&lt;@1234&gt; &lt;#345&gt; &lt;t:1234&gt; ||literal|| :wave: $x$");
  expect(html).not.toMatch(/<math|mention|spoilerContent/);
  expect(render("", { short_description: "**Plain** discord.gg/short" })).toContain(">**Plain** discord.gg/short</div>");
});

test("only genuine bare invites and explicit web links become reviewable destinations", () => {
  const html = render([
    "Join discord.gg/Test-1, or discord.gg/Event?event=12345.",
    "https://example.org/news [guide](https://example.org/start)",
    "notdiscord.gg/Test user@discord.gg/Test discord.gg.example.org/Test discord.gg/Test/path discord.gg/Event?event=no",
    "`discord.gg/Code` [discord.gg/Fake](https://example.org/masked)",
    "[go](https://a@example.org/) [bad](javascript:alert%281%29) <script>bad()</script>",
  ].join("\n\n"));
  expect(html.match(/data-content-link=/g)).toHaveLength(4);
  expect(html).toMatch(/href="https:\/\/discord.gg\/Test-1"[^>]*>discord.gg\/Test-1<\/a>,/);
  expect(html).toContain('href="https://discord.gg/Event?event=12345"');
  expect(html).toContain('href="https://example.org/news"');
  expect(html).toContain('href="https://example.org/start"');
  expect(html).toContain('<code class="inline">discord.gg/Code</code>');
  expect(html).not.toMatch(/<script|href="[^"]*(?:Fake|masked|javascript:|@|event=no)/);
});

test("only Discord media and exact image carousel proxies may load without a click", () => {
  const html = render([
    '![cover](https://cdn.discordapp.com/app-assets/1/icon.png "Art")',
    "![mapped](https://gallery.example/image.png)",
    "![unmapped](https://gallery.example/image.png?track=1)",
    "![pixel](https://cdn.discordapp.com.evil.example/a)",
    "![video](https://gallery.example/video) ![wrong](https://gallery.example/wrong)",
    "![bad](data:image/png;base64,QQ==) <img src=bogus> [![nested](https://cdn.discordapp.com/icon)](https://docs.example/)",
  ].join("\n\n"), { carousel_items: [
    { type: 1, url: "https://gallery.example/image.png", proxy_url: "https://images-ext-1.discordapp.net/external/approved" },
    { type: 2, url: "https://gallery.example/video", proxy_url: "https://media.discordapp.net/video" },
    { type: 1, url: "https://gallery.example/wrong", proxy_url: "https://tracker.example/pixel" },
  ] });
  expect(html.match(/<img /g)).toHaveLength(2);
  expect(html).toContain('src="/dmedia/cdn.discordapp.com/app-assets/1/icon.png" alt="cover" title="Art"');
  expect(html).toContain('src="/dmedia/images-ext-1.discordapp.net/external/approved"');
  expect(html).toContain('href="https://gallery.example/image.png?track=1"');
  expect(html).toContain('href="https://cdn.discordapp.com.evil.example/a"');
  expect(html).not.toMatch(/<link|tracker\.example|src="(?:data:|http)|href="data:/);
});

test("streamer mode removes invite targets, titles and inline codes in both descriptions", () => {
  settings.hidden = true;
  try {
    const html = render('discord.gg/Secret `discord.gg/Secret` [chat](https://discord.com/invite/Secret) [docs](https://example.org "discord.gg/Secret")');
    expect(html).not.toMatch(/Secret|href=/);
    expect(render("", { short_description: "Join discord.gg/Secret" })).not.toContain("Secret");
  } finally {
    settings.hidden = false;
  }
});
