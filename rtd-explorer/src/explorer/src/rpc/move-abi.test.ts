// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { mapGraphqlMoveFunction, mapGraphqlMoveStruct, mapOpenMoveType } from "./move-abi";
import { ExplorerRpcClient } from "./ExplorerRpcClient";

const signature = (body: unknown, ref?: "&" | "&mut" | null) => ({ signature: { body, ref } });

describe("GraphQL Move ABI", () => {
	it("maps nested vectors, structs, generics, and references", () => {
		expect(mapOpenMoveType(signature({ vector: { datatype: {
			package: "0x2", module: "coin", type: "Coin", typeParameters: [{ typeParameter: 1 }],
		} } }, "&mut").signature, 2)).toEqual({
			MutableReference: { Vector: { Struct: {
				address: "0x2", module: "coin", name: "Coin", typeArguments: [{ TypeParameter: 1 }],
			} } },
		});
	});

	it("maps real function parameters and return types", () => {
		expect(mapGraphqlMoveFunction({
			name: "swap", isEntry: true, visibility: "PUBLIC", typeParameters: [{ constraints: ["COPY", "DROP"] }],
			parameters: [signature("u64"), signature({ typeParameter: 0 }, "&")],
			return: [signature("bool")],
		})).toEqual({
			abiComplete: true, isEntry: true, visibility: "Public",
			typeParameters: [{ abilities: ["Copy", "Drop"] }],
			parameters: ["U64", { Reference: { TypeParameter: 0 } }], return: ["Bool"],
		});
	});

	it("disables execution when parameters or return types are unavailable", () => {
		const incomplete = mapGraphqlMoveFunction({ name: "unknown", isEntry: true, visibility: "PUBLIC", typeParameters: [], parameters: null, return: null });
		expect(incomplete.abiComplete).toBe(false);
		expect(incomplete.parameters).toEqual([]);
		expect(incomplete.return).toEqual([]);
	});

	it("rejects malformed or out-of-range generic signatures", () => {
		expect(() => mapOpenMoveType(signature({ typeParameter: 2 }).signature, 1)).toThrow(/out of range/);
		expect(() => mapOpenMoveType(signature("not-a-move-type").signature)).toThrow(/Unsupported/);
	});

	it("maps struct fields instead of using a placeholder generic", () => {
		expect(mapGraphqlMoveStruct({
			name: "Pool", abilities: ["KEY", "STORE"], typeParameters: [{ constraints: ["COPY"], isPhantom: false }],
			fields: [
				{ name: "amount", type: signature("u128") },
				{ name: "items", type: signature({ typeParameter: 0 }) },
			],
		}).fields).toEqual([{ name: "amount", type: "U128" }, { name: "items", type: { TypeParameter: 0 } }]);
	});

	it("queries real ABI selections and follows independent opaque cursors", async () => {
		const client = new ExplorerRpcClient({ network: "localnet", grpcUrl: "http://a", archiveGrpcUrl: "http://b", graphqlUrl: "http://c" });
		vi.spyOn(client as unknown as { assertChainIdentity(): Promise<string> }, "assertChainIdentity").mockResolvedValue("chain");
		const query = vi.spyOn(client.graphql, "query");
		query.mockResolvedValueOnce({ data: { object: { asMovePackage: { modules: {
			pageInfo: { hasNextPage: true, endCursor: "module-cursor" }, nodes: [{ name: "m", fileFormatVersion: 7, friends: { nodes: [], pageInfo: { hasNextPage: false } } }],
		} } } } });
		query.mockResolvedValueOnce({ data: { object: { asMovePackage: { modules: {
			pageInfo: { hasNextPage: false, endCursor: null }, nodes: [],
		} } } } });
		query.mockResolvedValueOnce({ data: { object: { asMovePackage: { module: { structs: {
			pageInfo: { hasNextPage: true, endCursor: "struct-cursor" }, nodes: [],
		} } } } } });
		query.mockResolvedValueOnce({ data: { object: { asMovePackage: { module: { structs: {
			pageInfo: { hasNextPage: false, endCursor: null }, nodes: [],
		} } } } } });
		query.mockResolvedValueOnce({ data: { object: { asMovePackage: { module: { functions: {
			pageInfo: { hasNextPage: false, endCursor: null }, nodes: [],
		} } } } } });
		const modules = await client.getNormalizedMoveModulesByPackage({ package: "0x1" });
		expect(modules.m.exposedFunctions).toEqual({});
		const functionRequest = query.mock.calls.find(([request]) => String(request.query).includes("parameters { signature }"))?.[0];
		expect(functionRequest?.query).toContain("return { signature }");
		const structRequest = query.mock.calls.find(([request]) => String(request.query).includes("fields { name type { signature } }") && (request.variables as Record<string, unknown>).after === "struct-cursor")?.[0];
		expect(structRequest?.variables).toEqual({ package: "0x1", module: "m", after: "struct-cursor" });
	});
});
