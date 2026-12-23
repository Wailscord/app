import type { MarkdownNode } from "@/markdown";

export function restrictRequestMarkup(nodes: MarkdownNode[]): MarkdownNode[] {
  for (const [index, node] of nodes.entries()) {
    if (node.type === "link") nodes[index] = { type: "inlineCode", content: node.target };
    else if (node.type === "customEmoji") nodes[index] = { type: "text", content: `:${node.name.replace(/^:+|:+$/g, "")}:` };
    else if (node.type === "list") node.items.forEach(restrictRequestMarkup);
    else if ("content" in node && Array.isArray(node.content)) restrictRequestMarkup(node.content);
  }
  return nodes;
}
