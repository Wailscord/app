import { describe, expect, it } from "vitest";
import { embedFieldLayout } from "./embedFields";

const inline = (name: string) => ({ name, value: name, inline: true });

describe("embed field layout", () => {
  it("spans a full row for a standalone field", () => {
    expect(embedFieldLayout([{ name: "Title", value: "Value" }]).map((field) => field.gridColumn)).toEqual(["1 / 13"]);
  });

  it("splits inline fields into rows of three and stretches the remaining pair", () => {
    expect(embedFieldLayout([inline("A"), inline("B"), inline("C"), inline("D"), inline("E")]).map((field) => field.gridColumn)).toEqual(["1 / 5", "5 / 9", "9 / 13", "1 / 7", "7 / 13"]);
  });

  it("closes an incomplete inline row before a full-width field", () => {
    const fields = [inline("A"), inline("B"), { name: "Break", value: "Full width" }, inline("C")];
    const layout = embedFieldLayout(fields);
    expect(layout.map((field) => field.gridColumn)).toEqual(["1 / 7", "7 / 13", "1 / 13", "1 / 13"]);
    expect(layout.map((field) => field.field.name)).toEqual(["A", "B", "Break", "C"]);
  });
});
