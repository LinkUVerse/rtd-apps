// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { type ExplorerEndOfEpochInfo } from "~/rpc/epoch-schema";

export function getEpochStorageFundFlow(endOfEpochInfo: ExplorerEndOfEpochInfo | null) {
	const inflowValues = endOfEpochInfo
		? [endOfEpochInfo.storageFundReinvestment, endOfEpochInfo.storageCharge, endOfEpochInfo.leftoverStorageFundInflow]
		: null;
	const fundInflow = inflowValues?.every((value) => value !== null)
		? inflowValues.reduce<bigint>((total, value) => total + BigInt(value!), 0n)
		: null;

	const fundOutflow = endOfEpochInfo?.storageRebate ?? null;

	const netInflow = fundInflow !== null && fundOutflow !== null
		? fundInflow - BigInt(fundOutflow)
		: null;

	return { netInflow, fundInflow, fundOutflow };
}
