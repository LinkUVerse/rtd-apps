// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { ExplorerRpcClient } from "./ExplorerRpcClient";
import { mapGrpcEpoch } from "./grpc-epoch";
import { mapGrpcObject } from "./grpc-object";

const makeClient = () => {
	const client = new ExplorerRpcClient({
		network: "localnet",
		grpcUrl: "http://fullnode",
		archiveGrpcUrl: "http://archive",
		graphqlUrl: "http://graphql",
	});
	vi.spyOn(client as any, "assertChainIdentity").mockResolvedValue("chain-1");
	return client;
};

describe("FullNode current state", () => {
	it("reads a current object from FullNode and labels its source", async () => {
		const client = makeClient();
		const getObject = vi.spyOn(client.grpc.ledgerService, "getObject").mockResolvedValue({
			response: { object: { objectId: "0x1", version: 7n, objectType: "0x2::coin::Coin<0x2::rtd::RTD>", balance: 12n } },
		} as any);
		const graphql = vi.spyOn(client.graphql, "query");
		const result = await client.getObject({ id: "0x1" });
		expect(getObject).toHaveBeenCalledOnce();
		expect(graphql).not.toHaveBeenCalled();
		expect(result.data).toMatchObject({ objectId: "0x1", version: "7", dataSource: "fullnode", snapshotCheckpoint: null });
	});

	it("keeps GraphQL object reads explicitly tied to a checkpoint snapshot", async () => {
		const client = makeClient();
		const query = vi.spyOn(client.graphql, "query").mockResolvedValue({
			data: { object: { address: "0x1", version: "3", digest: "d", objectBcs: "AQI=", asMoveObject: { contents: { type: { repr: "0x2::m::S" }, json: { fields: { value: "9" } } } } } },
		} as any);
		const fullnode = vi.spyOn(client.grpc.ledgerService, "getObject");
		const result = await client.getObject({ id: "0x1", options: { checkpoint: "42" } });
		expect(query).toHaveBeenCalledWith(expect.objectContaining({ variables: { address: "0x1", version: null, checkpoint: 42 } }));
		expect(fullnode).not.toHaveBeenCalled();
		expect(result.data).toMatchObject({ dataSource: "graphql-snapshot", snapshotCheckpoint: "42", bcs: "AQI=" });
	});

	it("rejects snapshot numbers that GraphQL UInt53 cannot represent", async () => {
		const client = makeClient();
		await expect(client.getObject({ id: "0x1", options: { checkpoint: "9007199254740992" } })).rejects.toThrow(/UInt53/);
	});

	it("maps real epoch checkpoint boundaries instead of zero placeholders", () => {
		const epoch = mapGrpcEpoch({
			epoch: 4n,
			firstCheckpoint: 10n,
			lastCheckpoint: 18n,
			start: { seconds: 100n, nanos: 0 },
			end: { seconds: 200n, nanos: 0 },
			referenceGasPrice: 9n,
			systemState: { validators: { activeValidators: [], totalStake: 50n } },
		});
		expect(epoch).toMatchObject({ epoch: "4", firstCheckpointId: "10", epochStartTimestamp: "100000" });
		expect(epoch.endOfEpochInfo).toMatchObject({ lastCheckpointId: "18", epochEndTimestamp: "200000" });
	});

	it("preserves missing balances as null rather than inventing zero", async () => {
		const client = makeClient();
		vi.spyOn(client.grpc.stateService, "listBalances").mockResolvedValue({
			response: { balances: [{ coinType: "0x2::unknown::C" }, { coinType: "0x2::rtd::RTD", balance: 0n }] },
		} as any);
		const balances = await client.getAllBalances({ owner: "0x1" });
		expect(balances[0].totalBalance).toBeNull();
		expect(balances[1].totalBalance).toBe("0");
	});

	it("applies MatchNone filters while filling an owned-object page", async () => {
		const client = makeClient();
		const listOwnedObjects = vi.spyOn(client.grpc.stateService, "listOwnedObjects")
			.mockResolvedValueOnce({
				response: {
					objects: [{ objectId: "coin", objectType: `0x2::coin::Coin<0x2::rtd::RTD>` }],
					nextPageToken: new Uint8Array([2]),
				},
			} as any)
			.mockResolvedValueOnce({
				response: {
					objects: [{ objectId: "cap", objectType: "0x2::package::UpgradeCap" }],
				},
			} as any);
		const result = await client.getOwnedObjects({
			owner: "0x1",
			limit: 1,
			filter: { MatchNone: [{ StructType: "0x2::coin::Coin" }] },
		});
		expect(listOwnedObjects).toHaveBeenCalledTimes(2);
		expect(listOwnedObjects.mock.calls[1][0]).toMatchObject({ pageSize: 1, pageToken: new Uint8Array([2]) });
		expect(result.data.map((object: any) => object.data.objectId)).toEqual(["cap"]);
		expect(result.hasNextPage).toBe(false);
	});

	it("does not fabricate package disassembly or BCS from JSON", () => {
		const object = mapGrpcObject({ objectId: "0x1", objectType: "package", json: { kind: { oneofKind: "structValue", structValue: { fields: { fake: { kind: { oneofKind: "stringValue", stringValue: "data" } } } } } } });
		expect(object.data.content).toBeNull();
		expect(object.data.bcs).toBeNull();
	});
});

describe("chain identity", () => {
	it("rejects mixed-chain endpoints before reading data", async () => {
		const client = new ExplorerRpcClient({ network: "custom", grpcUrl: "http://a", archiveGrpcUrl: "http://b", graphqlUrl: "http://c" });
		vi.spyOn(client.grpc.ledgerService, "getServiceInfo").mockResolvedValue({ response: { chainId: "a" } } as any);
		vi.spyOn(client.archiveGrpc.ledgerService, "getServiceInfo").mockResolvedValue({ response: { chainId: "b" } } as any);
		vi.spyOn(client.graphql, "query").mockResolvedValue({ data: { chainIdentifier: "a" } } as any);
		const read = vi.spyOn(client.grpc.ledgerService, "getObject");
		await expect(client.getObject({ id: "0x1" })).rejects.toThrow(/mismatch/);
		expect(read).not.toHaveBeenCalled();
	});
});
