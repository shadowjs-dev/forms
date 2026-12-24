import { describe, expect, it } from "vitest";
import { FormPathError, MAX_FILL, setIn } from "../src/path";
import { formDataToValues } from "../src/server";

/** Every array slot of a value, counted without recursion. */
function slotsOf(root: unknown): number {
  let slots = 0;
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value !== "object" || value === null) continue;
    if (Array.isArray(value)) slots += value.length;
    for (const item of Object.values(value)) stack.push(item);
  }
  return slots;
}

describe("[FRM-AUD-01] what a form post can make the server allocate is bounded", () => {
  it("one name with many indexes is skipped and writes nothing", () => {
    const skipped: unknown[] = [];
    const values = formDataToValues(
      [
        [`a${".1000".repeat(60)}`, "x"],
        ["b", "kept"],
      ],
      { onSkip: (_name, reason) => skipped.push(reason) },
    );
    expect(values).toEqual({ b: "kept" });
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toBeInstanceOf(FormPathError);
  });

  it("many names with one far index each share a total", () => {
    let skipped = 0;
    const entries = Array.from({ length: 200 }, (_, i): [string, string] => [`f${i}.1000`, "x"]);
    const values = formDataToValues(entries, {
      onSkip: () => {
        skipped += 1;
      },
    });
    expect(slotsOf(values)).toBeLessThanOrEqual(10_000 + 200);
    expect(skipped).toBe(190);
  });

  it("a name of more than 64 steps is skipped, one of 64 is read", () => {
    const skipped: string[] = [];
    const name = (steps: number): string => Array.from({ length: steps }, () => "a").join(".");
    const values = formDataToValues(
      [
        [name(65), "deep"],
        [name(64), "read"],
      ],
      { onSkip: (skippedName) => skipped.push(skippedName) },
    );
    expect(skipped).toEqual([name(65)]);
    expect(JSON.stringify(values)).toContain('"read"');
  });

  it("a long list posted in order, or once from its end, is read whole", () => {
    const rows = Array.from({ length: 5_000 }, (_, i): [string, string] => [`rows.${i}.n`, `${i}`]);
    const values = formDataToValues<{ rows: { n: string }[] }>(rows);
    expect(values.rows).toHaveLength(5_000);
    expect(values.rows[4_999]).toEqual({ n: "4999" });
    expect(slotsOf(formDataToValues([[`rows.${MAX_FILL}`, "last"]]))).toBe(MAX_FILL + 1);
  });

  it("[FRM-AUD-02] setIn in the application's own code keeps its limit per list", () => {
    const data: Record<string, unknown> = {};
    setIn(data, ["a", 600, 600], 1);
    expect(slotsOf(data)).toBe(1_202);
    expect(() => setIn(data, ["b", MAX_FILL + 1], 1)).toThrow(FormPathError);
  });
});
