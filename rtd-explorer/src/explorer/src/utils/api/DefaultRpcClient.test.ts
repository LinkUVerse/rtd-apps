// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { Network, resolveNetworkConfig } from "./DefaultRpcClient";
import viteConfig from "../../../vite.config";

describe("network endpoint configuration", () => {
	it("uses same-origin archive gRPC and GraphQL paths only in development", () => {
		expect(resolveNetworkConfig(Network.LOCAL, {}, true)).toEqual({
			grpcUrl: "/fullnode",
			archiveGrpcUrl: "/archive-grpc",
			graphqlUrl: "/archive/graphql",
		});
		expect(() => resolveNetworkConfig(Network.LOCAL, {}, false)).toThrow(/not configured/);
	});

	it.each([Network.MAINNET, Network.TESTNET, Network.DEVNET])("fails %s when any production endpoint is missing", (network) => {
		const configured = {
			[`VITE_${network}_GRPC_URL`]: "https://grpc.example",
			[`VITE_${network}_ARCHIVE_GRPC_URL`]: "https://archive.example",
			[`VITE_${network}_GRAPHQL_URL`]: "https://index.example/graphql",
		};
		expect(() => resolveNetworkConfig(network, configured, false)).not.toThrow();
		expect(() => resolveNetworkConfig(network, { ...configured, [`VITE_${network}_GRAPHQL_URL`]: undefined }, false)).toThrow(/not configured/);
		expect(() => resolveNetworkConfig(network, {}, true)).toThrow(/not configured/);
	});

	it("proxies local archive gRPC on port 43404", () => {
		const proxy = (viteConfig as any).server.proxy["/archive-grpc"];
		expect(proxy.target).toBe(process.env.VITE_ARCHIVE_GRPC_URL || "http://127.0.0.1:43404");
		expect(proxy.rewrite("/archive-grpc/rtd.rpc.v2.LedgerService/GetCheckpoint")).toBe("/rtd.rpc.v2.LedgerService/GetCheckpoint");
	});

	it("does not derive production custom archive endpoints from the fullnode host", () => {
		expect(() => resolveNetworkConfig("https://node.example", {}, false)).toThrow(/archive endpoints/);
		expect(resolveNetworkConfig("https://node.example", {
			VITE_CUSTOM_ARCHIVE_GRPC_URL: "https://archive.example",
			VITE_CUSTOM_GRAPHQL_URL: "https://index.example/graphql",
		}, false).archiveGrpcUrl).toBe("https://archive.example");
	});
});
