import { readFileSync } from "node:fs";
import path from "node:path";
import { buildSchema, parse, validate } from "graphql";
import { describe, expect, it } from "vitest";
import { EPOCH_FIELDS, OBJECT_FIELDS, TRANSACTION_FIELDS } from "./ExplorerRpcClient";

const schema = buildSchema(readFileSync(
  path.resolve(process.cwd(), "../../../../rtd-ts-sdk/packages/typescript/src/graphql/generated/schema.graphql"),
  "utf8",
));

describe("Explorer GraphQL schema contract", () => {
  it("validates the transaction, epoch and object selections used by the client", () => {
    const document = parse(`query ExplorerSchemaGuard {
      transactions(first: 1) { nodes { ${TRANSACTION_FIELDS} } }
      epochs(last: 1) { nodes { ${EPOCH_FIELDS} } }
      multiGetObjects(keys: []) { ${OBJECT_FIELDS} }
    }`);
    expect(validate(schema, document)).toEqual([]);
  });

  it("keeps Event on the RTD runtime contents contract", () => {
    const event = schema.getType("Event") as { getFields(): Record<string, unknown> };
    const fields = event.getFields();
    expect(fields.contents).toBeDefined();
    expect(fields.eventType).toBeUndefined();
  });

  it("requires real Move ABI field signatures", () => {
    const document = parse(`query ExplorerMoveAbiGuard($package: RtdAddress!, $module: String!) {
      object(address: $package) {
        asMovePackage {
          module(name: $module) {
            structs(first: 1) { nodes { fields { name type { signature } } } }
            functions(first: 1) { nodes { parameters { signature } return { signature } } }
          }
        }
      }
    }`);
    expect(validate(schema, document)).toEqual([]);
  });
});
