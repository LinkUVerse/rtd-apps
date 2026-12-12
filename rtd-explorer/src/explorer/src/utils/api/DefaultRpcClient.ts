// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { ExplorerRpcClient } from "../../rpc/ExplorerRpcClient";

export enum Network {
	LOCAL = "LOCAL",
	DEVNET = "DEVNET",
	TESTNET = "TESTNET",
	MAINNET = "MAINNET",
}

export type NetworkConfig = {
	grpcUrl: string;
	archiveGrpcUrl: string;
	graphqlUrl: string;
};

type Env = Record<string, string | undefined>;

/** Resolve endpoints without allowing a production network to inherit localhost dev paths. */
export function resolveNetworkConfig(
	network: Network | string,
	env: Env = import.meta.env as Env,
	isDev = import.meta.env.DEV,
): NetworkConfig {
	const devConfig: NetworkConfig = {
		grpcUrl: env.VITE_LOCAL_GRPC_URL || (isDev ? "/fullnode" : ""),
		archiveGrpcUrl: env.VITE_LOCAL_ARCHIVE_GRPC_URL || (isDev ? "/archive-grpc" : ""),
		graphqlUrl: env.VITE_LOCAL_GRAPHQL_URL || (isDev ? "/archive/graphql" : ""),
	};
	if (Object.values(Network).includes(network as Network)) {
		if (network === Network.LOCAL) {
			if (!devConfig.grpcUrl || !devConfig.archiveGrpcUrl || !devConfig.graphqlUrl) {
				throw new Error("LOCAL network endpoints are not configured");
			}
			return devConfig;
		}
		const suffix = network;
		const config = {
			grpcUrl: env[`VITE_${suffix}_GRPC_URL`] ?? "",
			archiveGrpcUrl: env[`VITE_${suffix}_ARCHIVE_GRPC_URL`] ?? "",
			graphqlUrl: env[`VITE_${suffix}_GRAPHQL_URL`] ?? "",
		};
		if (!config.grpcUrl || !config.archiveGrpcUrl || !config.graphqlUrl) {
			throw new Error(`${network} network endpoints are not configured`);
		}
		return config;
	}

	const url = new URL(network);
	if (!/^https?:$/.test(url.protocol)) throw new Error("Custom RPC URL must use HTTP or HTTPS");
	let config: NetworkConfig;
	if (isDev) {
		const host = `http://${url.hostname}`;
		config = {
			grpcUrl: url.href.replace(/\/+$/, ""),
			archiveGrpcUrl: env.VITE_CUSTOM_ARCHIVE_GRPC_URL || `${host}:43404`,
			graphqlUrl: env.VITE_CUSTOM_GRAPHQL_URL || `${host}:43412/graphql`,
		};
	} else {
		config = {
			grpcUrl: url.href.replace(/\/+$/, ""),
			archiveGrpcUrl: env.VITE_CUSTOM_ARCHIVE_GRPC_URL ?? "",
			graphqlUrl: env.VITE_CUSTOM_GRAPHQL_URL ?? "",
		};
	}
	if (!config.archiveGrpcUrl || !config.graphqlUrl) throw new Error("Custom archive endpoints are not configured");
	return config;
}

const defaultClientMap = new Map<Network | string, ExplorerRpcClient>();

const sdkNetworkFor = (network: Network | string): string => {
	switch (network) {
		case Network.LOCAL: return "localnet";
		case Network.DEVNET: return "devnet";
		case Network.TESTNET: return "testnet";
		case Network.MAINNET: return "mainnet";
		default: return "custom";
	}
};

export const createRtdClient = (network: Network | string) => {
	const existingClient = defaultClientMap.get(network);
	if (existingClient) return existingClient;
	const config = resolveNetworkConfig(network);
	const client = new ExplorerRpcClient({ network: sdkNetworkFor(network), ...config });
	defaultClientMap.set(network, client);
	return client;
};
