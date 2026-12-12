// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CheckpointData } from "~/pages/checkpoints/CheckpointDetail";
import type { Checkpoint } from "~/types/explorerViewModels";
import { ExplorerRpcClient } from "./ExplorerRpcClient";
import { CheckpointUnavailableError } from "./grpc-utils";
import { mapGrpcCheckpoint } from "./checkpoint";

vi.mock("~/components/Table/RtdAmount", async () => {
  const { createElement } = await import("react");
  return { RtdAmount: ({ amount }: { amount?: string | null }) => createElement("span", null, amount ?? "--") };
});

const emptyCheckpoint: Checkpoint = {
	checkpointCommitments: [], digest: null, epoch: null, epochRollingGasCostSummary: null,
	networkTotalTransactions: null, previousDigest: null, sequenceNumber: null, timestampMs: null,
	transactions: [], validatorSignature: null, availability: "unavailable",
};

describe("checkpoint mapping", () => {
	it("keeps missing values null and renders signatures as structured fields", () => {
		const mapped = mapGrpcCheckpoint({
			sequenceNumber: 9007199254740993n,
			signature: { epoch: 4n, signature: new Uint8Array([1, 2]), bitmap: new Uint8Array([3]) },
			transactions: [{ digest: "tx" }, {}],
		});
		expect(mapped).toMatchObject({
			sequenceNumber: "9007199254740993", digest: null, timestampMs: null, availability: "unavailable",
			transactions: ["tx"], epochRollingGasCostSummary: null,
			validatorSignature: { epoch: "4", signature: "AQI=", signersMap: "Aw==" },
		});
	});

	it("renders absent checkpoint details without treating an object as a React child", () => {
		const html = renderToStaticMarkup(<CheckpointData data={emptyCheckpoint} />);
		expect(html).toContain("Checkpoint summary is unavailable");
		expect(html).not.toContain("[object Object]");
		expect(html).toContain("--");
	});

	it("distinguishes not found, pruned, and unavailable archive responses", async () => {
		const client = new ExplorerRpcClient({ network: "localnet", grpcUrl: "http://a", archiveGrpcUrl: "http://b", graphqlUrl: "http://c" });
		vi.spyOn(client as unknown as { assertChainIdentity(): Promise<string> }, "assertChainIdentity").mockResolvedValue("chain");
		const getCheckpoint = vi.spyOn(client.archiveGrpc.ledgerService, "getCheckpoint");
		getCheckpoint.mockRejectedValueOnce({ code: 5 });
		vi.spyOn(client.archiveGrpc.ledgerService, "getServiceInfo").mockResolvedValue({ response: {} } as never);
		await expect(client.getCheckpoint({ id: "9" })).resolves.toBeNull();

		getCheckpoint.mockRejectedValueOnce({ code: "NOT_FOUND" });
		vi.mocked(client.archiveGrpc.ledgerService.getServiceInfo).mockResolvedValue({ response: { lowestAvailableCheckpoint: 10n } } as never);
		await expect(client.getCheckpoint({ id: "9" })).rejects.toMatchObject({ name: "CheckpointUnavailableError", reason: "pruned" });

		getCheckpoint.mockRejectedValueOnce(new Error("archive disconnected"));
		await expect(client.getCheckpoint({ id: "11" })).rejects.toBeInstanceOf(CheckpointUnavailableError);
	});
});
