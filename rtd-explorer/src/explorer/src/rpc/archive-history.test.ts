// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { GrpcTypes } from "rtd-typescript/grpc";
import { ExplorerRpcClient, mapGrpcTransactionFilter, mapTransactionFilter } from "./ExplorerRpcClient";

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

const rawTransaction = (system = false): GrpcTypes.ExecutedTransaction => GrpcTypes.ExecutedTransaction.create({
  digest: "11111111111111111111111111111111",
  checkpoint: 4n,
  timestamp: { seconds: 1_700_000_000n, nanos: 0 },
  transaction: {
    sender: `0x${"1".repeat(64)}`,
    kind: system
      ? { kind: GrpcTypes.TransactionKind_Kind.GENESIS }
      : { kind: GrpcTypes.TransactionKind_Kind.PROGRAMMABLE_TRANSACTION, data: { oneofKind: "programmableTransaction", programmableTransaction: { inputs: [], commands: [] } } },
    gasPayment: { objects: [], owner: `0x${"1".repeat(64)}`, price: 1n, budget: 1n },
    expiration: { kind: GrpcTypes.TransactionExpiration_TransactionExpirationKind.NONE },
  },
  effects: { status: { success: true }, gasUsed: { computationCost: 1n, storageCost: 1n, storageRebate: 0n, nonRefundableStorageFee: 0n }, changedObjects: [] },
  events: { events: [] },
  balanceChanges: [],
});

async function* frames(values: any[]) {
	for (const value of values) yield value;
}

describe("archive LedgerService history", () => {
	it("gets transactions from the archive and falls back to fullnode only on NotFound", async () => {
		const client = makeClient();
		const archive = vi.spyOn(client.archiveGrpc.ledgerService, "getTransaction").mockResolvedValue({
			response: { transaction: rawTransaction() },
		} as any);
		const failed = rawTransaction();
		failed.effects!.status = {
			success: false,
			error: { description: "failed", command: 0n, kind: 0, errorDetails: { oneofKind: undefined } },
		};
		const fullnode = vi.spyOn(client.grpc.ledgerService, "getTransaction").mockResolvedValue({
			response: { transaction: failed },
		} as any);
		expect((await client.getTransactionBlock({ digest: "digest" })).error).toBeNull();
		expect(fullnode).not.toHaveBeenCalled();
		archive.mockRejectedValueOnce(Object.assign(new Error("not found"), { code: 5 }));
		expect((await client.getTransactionBlock({ digest: "digest" })).error).toBe("failed");
		expect(fullnode).toHaveBeenCalledOnce();
	});

	it("lists descending transactions with before and preserves opaque watermarks", async () => {
		const client = makeClient();
		vi.spyOn(client.archiveGrpc.ledgerService, "getServiceInfo").mockResolvedValue({
			response: { chainId: "chain-1", checkpointHeight: 100n, lowestAvailableCheckpoint: 0n },
		} as never);
		const cursor = new Uint8Array([7]);
		const list = vi.spyOn(client.archiveGrpc.ledgerService, "listTransactions").mockReturnValue({
			responses: frames([{ transaction: rawTransaction(), watermark: { cursor }, end: { reason: GrpcTypes.QueryEndReason.ITEM_LIMIT } }]),
		} as any);
		const page = await client.queryTransactionBlocks({ cursor: btoa("before"), order: "descending", limit: 1, filter: { ToAddress: "0x2" } });
		const request = list.mock.calls[0][0] as any;
		expect(request.options).toMatchObject({ before: new TextEncoder().encode("before"), ordering: GrpcTypes.Ordering.DESCENDING, limit: 2 });
		expect(request.filter.terms[0].literals[0]).toEqual({
			negated: false,
			predicate: { oneofKind: "affectedAddress", affectedAddress: { address: "0x2" } },
		});
		expect(page.nextCursor).toBe(btoa(String.fromCharCode(...cursor)));
		expect(page.data[0].error).toBeNull();
	});

	it("maps genesis system rows without asking the Core parser for transaction data", async () => {
		const client = makeClient();
		vi.spyOn(client.archiveGrpc.ledgerService, "getServiceInfo").mockResolvedValue({
			response: { chainId: "chain-1", checkpointHeight: 100n, lowestAvailableCheckpoint: 0n },
		} as never);
		vi.spyOn(client.archiveGrpc.ledgerService, "listTransactions").mockReturnValue({
			responses: frames([{ transaction: rawTransaction(true), watermark: { cursor: new Uint8Array([1]) }, end: { reason: GrpcTypes.QueryEndReason.LEDGER_TIP } }]),
		} as any);
		const page = await client.queryTransactionBlocks({ order: "descending", limit: 5 });
		expect(page.data).toHaveLength(1);
		expect(page.data[0].digest).toBe("11111111111111111111111111111111");
		expect(page.data[0].transaction).toMatchObject({ data: { transaction: { kind: "Genesis" } } });
	});

	it("keeps consensus system transaction details and object changes without Core transaction parsing", async () => {
		const client = makeClient();
		const raw = rawTransaction(true);
		raw.transaction!.kind = {
			kind: GrpcTypes.TransactionKind_Kind.CONSENSUS_COMMIT_PROLOGUE_V4,
			data: {
				oneofKind: "consensusCommitPrologue",
				consensusCommitPrologue: {
					epoch: 2n,
					round: 87729n,
					commitTimestamp: { seconds: 1_795_518_073n, nanos: 872_000_000 },
					consensusCommitDigest: "consensus-digest",
					consensusDeterminedVersionAssignments: { version: 2, canceledTransactions: [] },
					additionalStateDigest: "state-digest",
				},
			},
		};
		raw.effects!.epoch = 2n;
		raw.effects!.changedObjects = [{
			objectId: "0x6",
			inputState: GrpcTypes.ChangedObject_InputObjectState.EXISTS,
			inputVersion: 1n,
			inputDigest: "old",
			inputOwner: { kind: GrpcTypes.Owner_OwnerKind.SHARED, version: 1n },
			outputState: GrpcTypes.ChangedObject_OutputObjectState.OBJECT_WRITE,
			outputVersion: 2n,
			outputDigest: "new",
			outputOwner: { kind: GrpcTypes.Owner_OwnerKind.SHARED, version: 1n },
			idOperation: GrpcTypes.ChangedObject_IdOperation.NONE,
			objectType: "0x2::clock::Clock",
		}];
		vi.spyOn(client.archiveGrpc.ledgerService, "getTransaction").mockResolvedValue({
			response: { transaction: raw },
		} as any);
		const result = await client.getTransactionBlock({ digest: raw.digest! });
		expect(result.error).toBeNull();
		expect(result.transaction.data.transaction).toMatchObject({
			kind: "ConsensusCommitPrologue",
			payload: {
				epoch: "2",
				round: "87729",
				commitTimestamp: "1795518073872",
				consensusCommitDigest: "consensus-digest",
				additionalStateDigest: "state-digest",
			},
		});
		expect(result.transaction.data.sender).toBeUndefined();
		expect(result.transaction.data.gasData).toEqual({ budget: "", owner: "", payment: [], price: "" });
		expect(result.effects.status).toMatchObject({ success: true, status: "success" });
		expect(result.objectChanges).toMatchObject([{
			type: "mutated",
			objectId: "0x6",
			objectType: "0x2::clock::Clock",
			owner: { Shared: { initial_shared_version: "1" } },
		}]);
	});

	it("lists events through GraphQL with sender and descending cursor", async () => {
		const client = makeClient();
		const query = vi.spyOn(client as any, "query").mockResolvedValue({
			events: {
				pageInfo: { hasPreviousPage: true, startCursor: "next" },
				nodes: [{
					transaction: { digest: "d" },
					sequenceNumber: 3,
					timestamp: "2026-11-24T00:00:00.000Z",
					transactionModule: { package: { address: "0x2" }, name: "m" },
					sender: { address: "0x1" },
					contents: { type: { repr: "0x2::m::E" }, bcs: "", json: { value: 1 } },
				}],
			},
		} as any);
		const page = await client.queryEvents({ query: { Sender: "0x1" }, order: "descending", cursor: "before" });
		expect(query).toHaveBeenCalledWith(expect.stringContaining("events(last: $last"), expect.objectContaining({
			last: 50,
			before: "before",
			filter: { sender: "0x1" },
		}), undefined);
		expect(page.data[0]).toMatchObject({ id: "d:3", transactionDigest: "d", sender: "0x1", parsedJson: { value: 1 } });
		expect(page.nextCursor).toBe("next");
	});

	it("maps validator event types without invoking MVR resolution", async () => {
		const client = makeClient();
		const query = vi.spyOn(client as any, "query").mockResolvedValue({
			events: { pageInfo: { hasPreviousPage: false, startCursor: null }, nodes: [] },
		} as any);
		await client.queryEvents({
			query: { MoveEventType: "0x3::validator_set::ValidatorEpochInfoEventV2" },
			limit: 5,
			order: "descending",
		});
		expect(query).toHaveBeenCalledWith(expect.stringContaining("events(last: $last"), expect.objectContaining({
			last: 5,
			filter: { type: "0x3::validator_set::ValidatorEpochInfoEventV2" },
		}), undefined);
	});

	it("paginates checkpoints by watermark, lookahead and explicit numeric range", async () => {
		const client = makeClient();
		const cursors = [new Uint8Array([1]), new Uint8Array([2]), new Uint8Array([3])];
		const list = vi.spyOn(client.archiveGrpc.ledgerService, "listCheckpoints").mockReturnValue({
			responses: frames([
				{ checkpoint: { sequenceNumber: 8n, digest: "d8", summary: {} }, watermark: { cursor: cursors[0], checkpoint: 8n } },
				{ checkpoint: { sequenceNumber: 7n, digest: "d7", summary: {} }, watermark: { cursor: cursors[1], checkpoint: 7n } },
				{ checkpoint: { sequenceNumber: 6n, digest: "d6", summary: {} }, watermark: { cursor: cursors[2], checkpoint: 6n }, end: { reason: 1 } },
			]),
		} as any);
		const page = await client.getCheckpoints({ limit: 2, descendingOrder: true, startCheckpoint: "6", endCheckpoint: "9" });
		expect(list).toHaveBeenCalledWith(expect.objectContaining({ startCheckpoint: 6n, endCheckpoint: 9n, options: expect.objectContaining({ ordering: 1, limit: 3 }) }), expect.anything());
		expect(page.data.map((item: any) => item.sequenceNumber)).toEqual(["8", "7"]);
		expect(page.nextCursor).toBe("Ag==");
		expect(page.coverageCheckpoint).toBe("6");
		expect(page.hasNextPage).toBe(true);
	});

	it("rejects arithmetic on an opaque checkpoint cursor", async () => {
		const client = makeClient();
		await expect(client.getCheckpoints({ cursor: "12" })).rejects.toThrow(/opaque/);
	});
});

describe("filter mapping", () => {
	it("maps ToAddress to affectedAddress and transaction kinds to GraphQL enum values", () => {
		expect(mapTransactionFilter({ ToAddress: "0x2", TransactionKind: "programmable" })).toEqual({ affectedAddress: "0x2", kind: "PROGRAMMABLE_TX" });
		expect(mapGrpcTransactionFilter({ FromAddress: "0x1" })).toEqual({ sender: "0x1" });
	});

	it("treats legacy TimeRange values as checkpoint bounds, not milliseconds", () => {
		expect(mapTransactionFilter({ TimeRange: { startTime: 10, endTime: 20 } })).toEqual({ afterCheckpoint: 10, beforeCheckpoint: 20 });
	});
});
