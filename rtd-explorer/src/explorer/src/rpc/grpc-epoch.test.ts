// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { mapGrpcSystemState } from "./grpc-epoch";

describe("mapGrpcSystemState", () => {
	it("maps the at-risk validator table to address/epoch tuples", () => {
		const state = mapGrpcSystemState({
			systemState: {
				epoch: 2n,
				validators: {
					activeValidators: [],
					atRiskValidators: { "0x1": 3n, "0x2": 4n },
				},
			},
		});
		expect(state.atRiskValidators).toEqual([["0x1", "3"], ["0x2", "4"]]);
	});
});
