// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { normalizeTransactionResult } from "./transaction-result";

const address = "0xc535a846ad8aecf2c353c12b557612f0f1ae3bb09ba7cd2c6c8fa6fa56bf0df9";
const recipient = "0xfbc95a1fbdd68117b26163e4068da6befc2fde9b02cb570b2351237bec447ba3";
const coinType = "0x0000000000000000000000000000000000000000000000000000000000000002::rtd::RTD";

function makeResult() {
	return {
		$kind: "Transaction",
		Transaction: {
			digest: "digest",
			epoch: "1",
			timestampMs: 100,
			checkpoint: "2",
			status: { success: true, error: null },
			signatures: ["signature"],
			transaction: {
				version: 2,
				sender: address,
				gasData: {
					budget: "1000",
					owner: address,
					price: "2",
					payment: [{ objectId: "gas", version: "1", digest: "gas-digest" }],
				},
				inputs: [{ $kind: "Pure", Pure: { bytes: "AQI=" } }],
				commands: [
					{
						$kind: "SplitCoins",
						SplitCoins: {
							coin: { $kind: "GasCoin", GasCoin: true },
							amounts: [{ $kind: "Input", Input: 0 }],
						},
					},
					{
						$kind: "TransferObjects",
						TransferObjects: {
							objects: [{ $kind: "Result", Result: 0 }],
							address: { $kind: "Input", Input: 0 },
						},
					},
				],
			},
			objectTypes: { gas: `0x2::coin::Coin<${coinType}>`, created: `0x2::coin::Coin<${coinType}>` },
			balanceChanges: [{ address, coinType, amount: "-5" }],
			events: [],
			effects: {
				status: { success: true, error: null },
				gasUsed: { computationCost: "1", storageCost: "2", storageRebate: "0", nonRefundableStorageFee: "0" },
				gasObject: {
					objectId: "gas",
					inputState: "Exists",
					inputVersion: "1",
					inputDigest: "old",
					inputOwner: { $kind: "AddressOwner", AddressOwner: address },
					outputState: "ObjectWrite",
					outputVersion: "2",
					outputDigest: "new",
					outputOwner: { $kind: "AddressOwner", AddressOwner: address },
					idOperation: "None",
				},
				changedObjects: [
					{
						objectId: "gas",
						inputState: "Exists",
						inputVersion: "1",
						inputDigest: "old",
						inputOwner: { $kind: "AddressOwner", AddressOwner: address },
						outputState: "ObjectWrite",
						outputVersion: "2",
						outputDigest: "new",
						outputOwner: { $kind: "AddressOwner", AddressOwner: address },
						idOperation: "None",
					},
					{
						objectId: "created",
						inputState: "DoesNotExist",
						inputVersion: null,
						inputDigest: null,
						inputOwner: null,
						outputState: "ObjectWrite",
						outputVersion: "2",
						outputDigest: "created-digest",
						outputOwner: { $kind: "AddressOwner", AddressOwner: recipient },
						idOperation: "Created",
					},
				],
			},
		},
	};
}

describe("normalizeTransactionResult", () => {
	it("maps SDK v2 commands, inputs, gas data and object changes to the Explorer contract", () => {
		const result = normalizeTransactionResult(makeResult());
		expect(result.transaction?.data).toMatchObject({
			messageVersion: "v1",
			sender: address,
			gasData: { budget: "1000", owner: address, price: "2" },
			transaction: {
				kind: "ProgrammableTransaction",
				inputs: [{ type: "pure", value: "AQI=", valueType: "bcs" }],
				transactions: [
					{ SplitCoins: ["GasCoin", [{ Input: 0 }]] },
					{ TransferObjects: [[{ Result: 0 }], { Input: 0 }] },
				],
			},
		});
		expect(result.objectChanges).toMatchObject([
			{ type: "mutated", objectId: "gas", objectType: `0x2::coin::Coin<${coinType}>`, owner: { AddressOwner: address } },
			{ type: "created", objectId: "created", owner: { AddressOwner: recipient } },
		]);
		expect(result.effects?.gasObject.owner).toEqual({ AddressOwner: address });
		expect(result.balanceChanges).toEqual([{ owner: { AddressOwner: address }, coinType, amount: "-5" }]);
	});

	it("keeps system transactions nullable while preserving effects and balance changes", () => {
		const raw = makeResult();
		raw.Transaction.transaction = undefined as any;
		const result = normalizeTransactionResult(raw);
		expect(result.transaction).toBeNull();
		expect(result.effects?.status.status).toBe("success");
		expect(result.balanceChanges).toHaveLength(1);
		expect(result.objectChanges).toHaveLength(2);
	});
});
