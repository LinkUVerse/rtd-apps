import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { zh } from "./messages";

const moduleFunction = readFileSync(
  path.resolve(process.cwd(), "src/components/module/module-functions-interaction/ModuleFunction.tsx"),
  "utf8",
);

describe("Explorer Chinese coverage", () => {
  it("translates contract execution controls and statuses", () => {
    for (const key of [
      "Move function ABI is incomplete; execution is disabled.",
      "type arguments:", "arguments:", "returns:", "Type {index}", "Arg {index}",
      "none", "nothing", "Execute", "Connect Wallet", "Transaction failed", "Error",
    ]) {
      expect(zh[key], key).toBeTruthy();
    }
    for (const raw of [">Execute<", ">Connect Wallet<", ">type arguments:<", ">arguments:<", ">returns:<"]) {
      expect(moduleFunction).not.toContain(raw);
    }
  });

  it("describes the actual FullNode, Ledger and GraphQL data sources", () => {
    for (const key of ["Historical Ledger", "GraphQL snapshots", "Composite reads"]) {
      expect(zh[key], key).toBeTruthy();
    }
  });
});
