import { describe, expect, it } from "vitest";
import { matchProfit } from "@/lib/profit-match";

const entries = [{ code: "142206", name: "Абсент Вінсент" }, { code: "000721", name: "Вершки 20%" }, { code: "000733", name: "Вершки 33%" }];

describe("Profit catalogue matching", () => {
  it("suggests a unique normalized name automatically", () => {
    expect(matchProfit("АБСЕНТ Вінсент, (лтр)", entries).auto?.code).toBe("142206");
  });
  it("does not guess between identical names under different codes", () => {
    const result = matchProfit("Абсент Вінсент", [...entries, { code: "2", name: "Абсент Вінсент" }]);
    expect(result.auto).toBeNull();
    expect(result.choices).toHaveLength(2);
  });
  it("offers near matches for review but keeps numerical variants separate", () => {
    expect(matchProfit("Абсент Вінснт", entries)).toMatchObject({ auto: null, choices: [entries[0]] });
    expect(matchProfit("Вершки 25%", entries).choices).toEqual([]);
    expect(matchProfit("Вершки 20 %", entries).auto?.code).toBe("000721");
  });
});
