import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const root = new URL("../../frontend/extension-api/", import.meta.url);
const out = new URL("../reference/", import.meta.url);

function parse(file) {
  const source = ts.createSourceFile(file, readFileSync(new URL(file, root), "utf8"), ts.ScriptTarget.Latest, true);
  return source.statements.filter((node) => ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isVariableStatement(node))
    .filter((node) => node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword))
    .map((node) => ({
      name: ts.isVariableStatement(node) ? node.declarationList.declarations[0].name.text : node.name.text,
      text: (ts.getJSDocCommentsAndTags(node).map((doc) => ts.getTextOfJSDocComment(doc.comment) ?? "").join("\n\n")).trim(),
      code: node.getText().replace(/^export (declare )?/, ""),
    }));
}

function render(entries) {
  return entries.map(({ name, text, code }) => `## ${name}\n\n${text ? `${text}\n\n` : ""}\`\`\`ts\n${code}\n\`\`\`\n`).join("\n");
}

mkdirSync(out, { recursive: true });
const write = (file, title, intro, entries) => writeFileSync(new URL(file, out), `# ${title}\n\n${intro}\n\n${render(entries)}`);

const context = parse("context.d.ts");
const first = ["ExtensionContext", "DiscordData", "SlotProps", "ContextMenuTargets", "ContextMenuItem"];
const rank = ({ name }) => (first.includes(name) ? first.indexOf(name) : first.length);
write("frontend.md", "Frontend API", 'Import these from `@wailscord/api`. The [guide](/guide/frontend) shows how to use them.',
  [...context.toSorted((a, b) => rank(a) - rank(b)), ...parse("helpers.d.ts")]);
write("hooks.md", "Hooks", "Names of the values that [ctx.hooks.add](/guide/frontend#changing-the-client) can change.", parse("hooks.d.ts"));
write("components.md", "Components", "Import these from `@wailscord/api`. They look and behave like the ones in Discord.\n\nDiscord's icons are in `@wailscord/api/icons`, for example `TrashIcon`. They take `size` and `color`.", parse("components.d.ts"));
write("discord.md", "Discord types", "These are the objects of Discord's API as extensions get them. Discord can add fields at any time, so most types allow unknown ones.\n\n[Discord Userdoccers](https://docs.discord.food) explains what each field means.", parse("discord.d.ts"));
