// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { Checkpoint } from "~/types/explorerViewModels";
import { toBase64 } from "./grpc-utils";

type Timestamp = { seconds?: bigint | number; nanos?: number };
type GasCostSummary = {
	computationCost?: bigint | number;
	storageCost?: bigint | number;
	storageRebate?: bigint | number;
	nonRefundableStorageFee?: bigint | number;
};
type GrpcCheckpoint = {
	sequenceNumber?: bigint;
	digest?: string;
	summary?: {
		epoch?: bigint;
		sequenceNumber?: bigint;
		digest?: string;
		totalNetworkTransactions?: bigint;
		previousDigest?: string;
		timestamp?: Timestamp;
		epochRollingGasCostSummary?: GasCostSummary;
		commitments?: { kind?: number; digest?: string }[];
	};
	signature?: { epoch?: bigint; signature?: Uint8Array; bitmap?: Uint8Array };
	transactions?: { digest?: string }[];
};

const timestampMs = (timestamp: Timestamp | undefined): string | null => {
	if (!timestamp || timestamp.seconds === undefined) return null;
	return (BigInt(timestamp.seconds) * 1000n + BigInt(Math.floor((timestamp.nanos ?? 0) / 1_000_000))).toString();
};

const nullableString = (value: bigint | number | string | undefined): string | null =>
	value === undefined ? null : String(value);

export function mapGrpcCheckpoint(checkpoint: GrpcCheckpoint): Checkpoint {
	const summary = checkpoint.summary;
	const gas = summary?.epochRollingGasCostSummary;
	const signature = checkpoint.signature;
	return {
		epoch: nullableString(summary?.epoch),
		sequenceNumber: nullableString(checkpoint.sequenceNumber ?? summary?.sequenceNumber),
		digest: checkpoint.digest ?? summary?.digest ?? null,
		networkTotalTransactions: nullableString(summary?.totalNetworkTransactions),
		previousDigest: summary?.previousDigest ?? null,
		epochRollingGasCostSummary: gas ? {
			computationCost: nullableString(gas.computationCost),
			storageCost: nullableString(gas.storageCost),
			storageRebate: nullableString(gas.storageRebate),
			nonRefundableStorageFee: nullableString(gas.nonRefundableStorageFee),
		} : null,
		timestampMs: timestampMs(summary?.timestamp),
		transactions: (checkpoint.transactions ?? []).flatMap((transaction) => transaction.digest ? [transaction.digest] : []),
		checkpointCommitments: (summary?.commitments ?? []).map((commitment) => ({ kind: commitment.kind ?? null, digest: commitment.digest ?? null })),
		validatorSignature: signature ? {
			epoch: nullableString(signature.epoch),
			signature: signature.signature instanceof Uint8Array ? toBase64(signature.signature) : null,
			signersMap: signature.bitmap instanceof Uint8Array ? toBase64(signature.bitmap) : null,
		} : null,
		availability: summary ? "available" : "unavailable",
	};
}
