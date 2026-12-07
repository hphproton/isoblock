import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/run";
import { runChecks } from "../../src/core/checks";
import { runChecksInState } from "../../src/core/checks/inState";
import type { CheckResult, Scene } from "../../src/core/types";
import { parseScene } from "../../src/core/validate";
import { memoryIo } from "../helpers/cli";
import { expectSameJson } from "../helpers/exportCases";
import { expectMatchesExpected, repoRoot, type ExpectedFile } from "../helpers/fixtures";

const root = join(repoRoot, "tests/fixtures/static");
const file = JSON.parse(readFileSync(join(root, "cases.json"), "utf8")) as {
  tolerance: ExpectedFile["tolerance"] & { readonly runtime: number };
  checks: readonly { scene: string; state: string | null; checks: readonly Record<string, unknown>[] }[];
  runtime: readonly { name: string; scene: string; runtime: string }[];
};

function sceneOf(path: string): Scene {
  return parseScene(readFileSync(join(repoRoot, path), "utf8"));
}

/** `pairs` and `allowed` are present only when the expected result has them (SPEC 9.11, 17). */
function expectListed(results: readonly CheckResult[], expected: ExpectedFile): void {
  expected.results.forEach((exp, index) => {
    const act = results[index] as unknown as Record<string, unknown>;
    for (const key of ["pairs", "allowed"] as const) {
      if (key in exp) expect(act[key], `${exp.id as string} ${key}`).toEqual(exp[key]);
      else expect(act, `${exp.id as string} has no ${key}`).not.toHaveProperty(key);
    }
  });
}

describe("static fixtures (SPEC 9.11, 13.4, 17)", () => {
  for (const c of file.checks) {
    const label = `${c.scene} state ${c.state ?? "default"}`;

    it(`${label}: check --json matches the expected results`, () => {
      const args = ["check", "--json", join(repoRoot, c.scene)];
      if (c.state !== null) args.push("--state", c.state);
      const cap = memoryIo();
      const code = run(args, cap.io);
      const report = JSON.parse(cap.out()) as { scene: string; results: CheckResult[] };
      const expected: ExpectedFile = { scene: sceneOf(c.scene).id, tolerance: file.tolerance, results: c.checks };
      expect(code, cap.err()).toBe(c.checks.some((row) => row.status === "fail" || row.status === "skip") ? 1 : 0);
      expect(report.scene).toBe(expected.scene);
      expectMatchesExpected(report.results, expected);
      expectListed(report.results, expected);
    });

    it(`${label}: the core matches the expected results`, () => {
      const scene = sceneOf(c.scene);
      const results = c.state === null ? runChecks(scene) : runChecksInState(scene, c.state);
      const expected: ExpectedFile = { scene: scene.id, tolerance: file.tolerance, results: c.checks };
      expectMatchesExpected(results, expected);
      expectListed(results, expected);
    });
  }

  for (const c of file.runtime) {
    it(`${c.name}: export --target runtime equals ${c.runtime} and is the same twice`, () => {
      const scene = join(repoRoot, c.scene);
      const first = memoryIo();
      expect(run(["export", scene, "--target", "runtime"], first.io), first.err()).toBe(0);
      const second = memoryIo();
      expect(run(["export", scene, "--target", "runtime"], second.io)).toBe(0);
      expect(second.out()).toBe(first.out());
      const expected = JSON.parse(readFileSync(join(root, c.runtime), "utf8")) as unknown;
      expectSameJson(JSON.parse(first.out()), expected, file.tolerance.runtime, c.name);
    });
  }
});
