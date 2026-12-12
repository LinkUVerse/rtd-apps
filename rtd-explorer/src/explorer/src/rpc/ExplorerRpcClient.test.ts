// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { ExplorerRpcClient } from "./ExplorerRpcClient";
import { normalizeTransactionResult } from "./transaction-result";

const makeClient = () => new ExplorerRpcClient({
	network: "localnet",
	grpcUrl: "http://127.0.0.1:43350",
	archiveGrpcUrl: "http://127.0.0.1:43404",
	graphqlUrl: "http://127.0.0.1:43412/graphql",
});

describe("validator APY DTO", () => {
	it("returns an apys array that consumers can reduce", async () => {
		const client = makeClient();
		vi.spyOn(client, "getLatestRtdSystemState").mockResolvedValue({
			epoch: "12",
			totalStake: "1000",
			epochDurationMs: "86400000",
			activeValidators: [{ rtdAddress: "0x1" }, { rtdAddress: "0x2" }],
		});
		vi.spyOn(client, "getCurrentEpoch").mockResolvedValue({
			endOfEpochInfo: { totalStakeRewardsDistributed: "10" },
		} as any);

		const response = await client.getValidatorsApy();
		expect(response.epoch).toBe("12");
		expect(response.apys).toHaveLength(2);
		expect(response.apys[0]).toEqual({ address: "0x1", apy: 3.65, epoch: "12" });
		const byValidator = response.apys.reduce<Record<string, number>>((acc, item) => {
			acc[item.address] = item.apy;
			return acc;
		}, {});
		expect(byValidator).toEqual({ "0x1": 3.65, "0x2": 3.65 });
	});

	it("returns an empty list instead of inventing APY when inputs are unavailable", async () => {
		const client = makeClient();
		vi.spyOn(client, "getLatestRtdSystemState").mockResolvedValue({ epoch: "0" } as any);
		vi.spyOn(client, "getCurrentEpoch").mockResolvedValue({} as any);
		await expect(client.getValidatorsApy()).resolves.toEqual({ epoch: "0", apys: [] });
	});
});

describe("transaction execution result", () => {
	const base = {
		digest: "digest-1",
		signatures: ["signature"],
		transaction: { sender: "0x1", commands: [] },
		checkpoint: "9",
		timestampMs: 1234,
		events: [{ packageId: "0x2", module: "event", sender: "0x1", eventType: "0x2::event::E", bcs: new Uint8Array([1]), json: { value: 2 } }],
		balanceChanges: [{ address: "0x1", coinType: "0x2::rtd::RTD", amount: "5" }],
	};

	it("normalizes the Transaction union branch and retains payloads", () => {
		const result = normalizeTransactionResult({
			$kind: "Transaction",
			Transaction: {
				...base,
				status: { success: true, error: null },
				effects: { changedObjects: [{ objectId: "0x3", idOperation: "Created", outputState: "ObjectWrite", outputVersion: "2", outputDigest: "d", outputOwner: { $kind: "AddressOwner", AddressOwner: "0x1" } }] },
			},
		});
		expect(result.digest).toBe("digest-1");
		expect(result.transaction).toEqual({ data: base.transaction, txSignatures: ["signature"] });
		expect(result.effects?.status).toMatchObject({ success: true, status: "success", error: null });
		expect(result.effects?.created).toHaveLength(1);
		expect(result.events[0]).toMatchObject({ packageId: "0x2", transactionModule: "event", parsedJson: { value: 2 } });
		expect(result.balanceChanges[0].amount).toBe("5");
		expect(result.error).toBeNull();
	});

	it("normalizes FailedTransaction and keeps its effects, events and error", () => {
		const result = normalizeTransactionResult({
			$kind: "FailedTransaction",
			FailedTransaction: {
				...base,
				status: { success: false, error: { $kind: "MoveAbort", MoveAbort: { abortCode: "7" } } },
				effects: { changedObjects: [] },
			},
		});
		expect(result.digest).toBe("digest-1");
		expect(result.effects?.status).toMatchObject({ success: false, status: "failure" });
		expect(result.error).toBe("Move abort: 7");
		expect(result.events).toHaveLength(1);
		expect(result.balanceChanges).toHaveLength(1);
	});

	it("rejects an unwrapped or unknown result", () => {
		expect(() => normalizeTransactionResult(base)).toThrow(/expected Transaction/);
	});
});
