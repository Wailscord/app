import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const folder = new URL("../src/icons/", import.meta.url);
const names = readdirSync(folder).filter((file) => /^[\w-]+\.tsx$/.test(file))
  .flatMap((file) => [...readFileSync(new URL(file, folder), "utf8").matchAll(/^export (?:function|const) ([A-Z]\w*Icon)\b/gm)].map(([, name]) => name));
const icons = [...new Set(names)].sort();

writeFileSync(new URL("icons.d.ts", import.meta.url), `import type { FC, SVGProps } from "react";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  /** Pixels or a name. Defaults to "md", which is 24 pixels. Set \`width\` and \`height\` with "custom". */
  size?: "xxs" | "xs" | "sm" | "refresh_sm" | "md" | "lg" | "custom" | number;
  /** A CSS color. Defaults to the color of the text around it. */
  color?: string;
  width?: number | string;
  height?: number | string;
}
/** An icon of Discord's client. */
export type Icon = FC<IconProps>;

${icons.map((name) => `export declare const ${name}: Icon;`).join("\n")}
`);
