import { describe, expect, it } from "vitest";
import { searchChannels } from "./widgetChannelSearch";

describe("friends popout channel search", () => {
  it("returns each room once for comma-separated matches and ranks exact aliases first", () => {
    const fields = [["Staging", "rainmaker"], ["General", "Rain"], ["Chat", "Snow"], ["News"]];
    const result = searchChannels(" , rain, Snow, RAIN ,", fields, "literal");
    expect(result.slice(0, 2).sort()).toEqual([1, 2]);
    expect(result.slice(2)).toEqual([0]);
  });

  it("treats a partially typed pattern as a literal without dropping the other alternatives", () => {
    const fields = [["[music]"], ["Voice"], ["invoice"], ["video"]];
    const result = searchChannels("[music, ^voice$", fields, "regex");
    expect(result.sort()).toEqual([0, 1]);
  });

  it("matches ordered subsequences only in Voice and does not interpret punctuation there as a wildcard", () => {
    const fields = [["Game night"], ["Gone"], ["Meeting", "Forgotten"], ["News"]];
    expect(searchChannels("gmnt", fields, "voice")).toEqual([0]);
    expect(searchChannels("gmnt", fields, "literal")).toEqual([]);
    expect(searchChannels("g.*ne", fields, "voice")).toEqual([]);
  });
});
