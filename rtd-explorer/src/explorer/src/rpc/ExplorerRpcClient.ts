// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Explorer read facade. Every method is backed by the RTD v2 gRPC client or
// the archive/indexer GraphQL API from `rtd-typescript`; this module contains
// no JSON-RPC transport and no JSON-RPC method names.
import { RtdGraphQLClient } from "rtd-typescript/graphql";
import { GrpcTypes, RtdGrpcClient, parseGrpcTransactionResponse } from "rtd-typescript/grpc";
import { normalizeRtdObjectId } from "rtd-typescript/utils";

import type { ExplorerEpochInfo, ExplorerEpochPage } from "./epoch-schema";
import { normalizeTransactionResult } from "./transaction-result";
import { mapGrpcCheckpoint } from "./checkpoint";
import { CheckpointUnavailableError, fromBase64, isNotFound, toBase64 } from "./grpc-utils";
import { mapGrpcObject } from "./grpc-object";
import { mapGrpcEpoch, mapGrpcSystemState } from "./grpc-epoch";
import {
	mapGraphqlMoveFunction,
	mapGraphqlMoveStruct,
	type ExplorerMoveModule,
	type GraphqlConnection,
	type GraphqlMoveFunction,
	type GraphqlMoveStruct,
} from "./move-abi";
import type { Checkpoint as ExplorerCheckpoint, RtdMoveNormalizedFunction, RtdMoveNormalizedStruct } from "~/types/explorerViewModels";

export type ExplorerNetwork = "localnet" | "devnet" | "testnet" | "mainnet" | "custom";

export type ValidatorApy = {
	address: string;
	apy: number;
	epoch: string;
};

export type ValidatorsApyResponse = {
	epoch: string;
	apys: ValidatorApy[];
};

export type ExplorerRpcClientOptions = {
	network: ExplorerNetwork | string;
	grpcUrl: string;
	archiveGrpcUrl: string;
	graphqlUrl: string;
	fetch?: typeof fetch;
};

const OWNER_FIELDS = `
__typename
... on AddressOwner { address { address } }
... on ObjectOwner { address { address } }
... on Shared { initialSharedVersion }
... on ConsensusAddressOwner { startVersion address { address } }
`;

export const OBJECT_FIELDS = `
address
digest
version
objectBcs
owner { ${OWNER_FIELDS} }
previousTransaction { digest }
asMoveObject {
  contents {
    json
    bcs
    type { repr }
    display { output errors }
  }
}
asMovePackage { __typename }
`;

const OBJECT_CHANGE_FIELDS = `
address
idCreated
idDeleted
inputState {
  address version digest objectBcs
  owner { ${OWNER_FIELDS} }
  asMoveObject { contents { type { repr } } }
}
outputState {
  address version digest objectBcs
  owner { ${OWNER_FIELDS} }
  asMoveObject { contents { type { repr } } }
}
`;

export const TRANSACTION_FIELDS = `
digest
transactionJson
signatures { signatureBytes }
effects {
  status
  timestamp
  checkpoint { sequenceNumber }
  effectsJson
  balanceChangesJson
  objectChanges(first: 50) { nodes { ${OBJECT_CHANGE_FIELDS} } }
  events(first: 50) {
    nodes {
      transactionModule { package { address } name }
      sender { address }
      contents { type { repr } bcs json }
    }
  }
}
`;

export const EPOCH_FIELDS = `
epochId
startTimestamp
endTimestamp
referenceGasPrice
totalStakeRewards
totalStakeSubsidies
totalTransactions
totalCheckpoints
firstCheckpoint: checkpoints(first: 1) { nodes { sequenceNumber } }
lastCheckpoint: checkpoints(last: 1) { nodes { sequenceNumber } }
validatorSet {
  activeValidators(first: 50) { nodes { contents { json } } }
  contents { json }
}
systemState { json }
`;

const asString = (value: unknown): string =>
	value === null || value === undefined ? "0" : String(value);
const nullableString = (value: unknown): string | null =>
	value === null || value === undefined ? null : String(value);
const toUInt53 = (value: unknown): number | null => {
	if (value === null || value === undefined) return null;
	const numeric = BigInt(value as string | number | bigint);
	if (numeric < 0n || numeric > BigInt(Number.MAX_SAFE_INTEGER)) {
		throw new Error("Snapshot checkpoint/version exceeds the GraphQL UInt53 range");
	}
	return Number(numeric);
};
const fieldsOf = (value: any): any => value?.fields ?? value ?? {};

function mapOwner(owner: any): any {
	if (!owner) return null;
	switch (owner.__typename) {
		case "AddressOwner":
			return { AddressOwner: owner.address?.address };
		case "ObjectOwner":
			return { ObjectOwner: owner.address?.address };
		case "Shared":
			return { Shared: { initial_shared_version: asString(owner.initialSharedVersion) } };
		case "ConsensusAddressOwner":
			return {
				ConsensusAddressOwner: {
					start_version: asString(owner.startVersion),
					owner: owner.address?.address,
				},
			};
		default:
			return null;
	}
}

function mapObject(node: any, snapshotCheckpoint?: string | null): any {
	if (!node) return null;
	const move = node.asMoveObject?.contents;
	const json = fieldsOf(move?.json);
	return {
		data: {
			objectId: node.address,
			version: nullableString(node.version),
			digest: node.digest ?? null,
			type: move?.type?.repr ?? (node.asMovePackage ? "package" : null),
			owner: mapOwner(node.owner),
			previousTransaction: node.previousTransaction?.digest ?? null,
			storageRebate: null,
			display: move?.display?.output ?? undefined,
			content: move
				? { dataType: "moveObject", type: move.type?.repr ?? null, hasPublicTransfer: true, fields: json }
				: null,
			bcs: node.objectBcs ?? null,
			dataSource: "graphql-snapshot",
			snapshotCheckpoint: snapshotCheckpoint ?? null,
		},
	};
}

function mapObjectChange(node: any): any {
	const output = node.outputState;
	const input = node.inputState;
	const inner = output ?? input;
	const mt = inner?.asMoveObject?.contents;
	return {
		type: node.idCreated ? "created" : node.idDeleted ? "deleted" : "mutated",
		objectId: node.address,
		objectType: mt?.type?.repr,
		version: asString(inner?.version),
		digest: inner?.digest,
		owner: mapOwner(inner?.owner),
	};
}

function mapEvent(node: any, digest: string, index: number, timestamp: any): any {
	const timestampMs = timestamp === null || timestamp === undefined
		? undefined
		: new Date(timestamp).getTime();
	return {
		id: `${digest}:${index}`,
		packageId: node.transactionModule?.package?.address,
		transactionModule: node.transactionModule?.name,
		sender: node.sender?.address,
		type: node.contents?.type?.repr,
		parsedJson: node.contents?.json,
		bcs: node.contents?.bcs,
		timestampMs: timestampMs === undefined ? undefined : asString(timestampMs),
	};
}

function mapV2Owner(owner: any): any {
	if (!owner) return null;
	if (owner.kind === "ADDRESS") return { AddressOwner: owner.address };
	if (owner.kind === "OBJECT") return { ObjectOwner: owner.address };
	if (owner.kind === "SHARED") return { Shared: { initial_shared_version: asString(owner.initialSharedVersion) } };
	if (owner.kind === "IMMUTABLE") return "Immutable";
	return null;
}

function mapV2Arg(arg: any): any {
	if (!arg) return null;
	switch (arg.kind) {
		case "GAS":
			return "GasCoin";
		case "INPUT":
			return { Input: arg.input };
		case "RESULT":
			return arg.subresult !== undefined && arg.subresult !== null
				? { NestedResult: [arg.result, arg.subresult] }
				: { Result: arg.result };
		default:
			return "GasCoin";
	}
}

function mapV2Input(input: any): any {
	if (!input) return { Pure: { bytes: "" } };
	switch (input.kind) {
		case "PURE":
			return { Pure: { bytes: input.pure } };
		case "IMMUTABLE_OR_OWNED":
			return {
				Object: {
					ImmutableOrOwned: {
						objectId: input.objectId,
						version: asString(input.version),
						digest: input.digest,
					},
				},
			};
		case "SHARED":
			return {
				Object: {
					Shared: {
						objectId: input.objectId,
						initialSharedVersion: asString(input.initialSharedVersion),
						mutable: Boolean(input.mutable),
					},
				},
			};
		case "RECEIVING":
			return {
				Object: {
					Receiving: {
						objectId: input.objectId,
						version: asString(input.version),
						digest: input.digest,
					},
				},
			};
		default:
			return { Pure: { bytes: input.pure ?? "" } };
	}
}

function mapV2Command(command: any): any {
	if (!command) return null;
	if (command.moveCall) {
		const call = command.moveCall;
		return {
			MoveCall: {
				package: call.package,
				module: call.module,
				function: call.function,
				type_arguments: call.typeArguments ?? [],
				arguments: (call.arguments ?? []).map(mapV2Arg),
			},
		};
	}
	if (command.transferObjects) {
		return {
			TransferObjects: [
				(command.transferObjects.objects ?? []).map(mapV2Arg),
				mapV2Arg(command.transferObjects.address),
			],
		};
	}
	if (command.splitCoins) {
		return {
			SplitCoins: [
				mapV2Arg(command.splitCoins.coin),
				(command.splitCoins.amounts ?? []).map(mapV2Arg),
			],
		};
	}
	if (command.mergeCoins) {
		return {
			MergeCoins: [
				mapV2Arg(command.mergeCoins.destination),
				(command.mergeCoins.sources ?? []).map(mapV2Arg),
			],
		};
	}
	if (command.publish) {
		return {
			Publish: [
				...(command.publish.modules ?? []),
				...(command.publish.dependencies ?? []),
			],
		};
	}
	if (command.upgrade) {
		return {
			Upgrade: [
				command.upgrade.modules ?? [],
				command.upgrade.package ?? "",
				mapV2Arg(command.upgrade.argument),
			],
		};
	}
	if (command.makeMoveVec) {
		return {
			MakeMoveVec: [
				command.makeMoveVec.type ?? null,
				(command.makeMoveVec.elements ?? []).map(mapV2Arg),
			],
		};
	}
	return null;
}

function normalizeTransactionData(jsonValue: any): any {
	const kind = jsonValue?.kind;
	const programmable = kind?.programmableTransaction;
	const base = {
		messageVersion: "v1",
		sender: jsonValue.sender,
		gasData: {
			owner: jsonValue.gasPayment?.owner,
			price: asString(jsonValue.gasPayment?.price),
			budget: asString(jsonValue.gasPayment?.budget),
			payment: (jsonValue.gasPayment?.objects ?? []).map((object: any) => ({
				objectId: object.objectId,
				version: asString(object.version),
				digest: object.digest,
			})),
		},
	};
	if (programmable) {
		return {
			...base,
			transaction: {
				kind: "ProgrammableTransaction",
				inputs: (programmable.inputs ?? []).map(mapV2Input),
				transactions: (programmable.commands ?? []).map(mapV2Command),
			},
		};
	}
	const systemKind = String(kind?.kind ?? "");
	if (systemKind === "GENESIS") {
		return {
			...base,
			transaction: {
				kind: "Genesis",
				objects: (kind?.genesis?.objects ?? []).map((object: any) => object.objectId),
			},
		};
	}
	if (systemKind === "CONSENSUS_COMMIT_PROLOGUE") {
		const prologue = kind?.consensusCommitPrologue ?? {};
		return {
			...base,
			transaction: {
				kind: "ConsensusCommitPrologue",
				commit_timestamp_ms: asString(prologue.commitTimestampMs),
				epoch: asString(prologue.epoch),
				round: asString(prologue.round),
			},
		};
	}
	if (systemKind === "CHANGE_EPOCH") {
		return { ...base, transaction: { kind: "ChangeEpoch", ...(kind?.changeEpoch ?? {}) } };
	}
	return { ...base, transaction: { kind: systemKind || "Unknown" } };
}

function mapV2ObjectRef(entry: any, output: boolean): any {
	const state = output ? entry?.outputState : entry?.inputState;
	const status = String(state ?? "");
	if (status.includes("DOES_NOT_EXIST")) return null;
	const version = output ? entry?.outputVersion : entry?.inputVersion;
	const digest = output ? entry?.outputDigest : entry?.inputDigest;
	const owner = output ? entry?.outputOwner : entry?.inputOwner;
	return {
		owner: mapV2Owner(owner),
		reference: {
			objectId: entry?.objectId,
			version: asString(version),
			digest,
		},
	};
}

function normalizeEffects(effectsJson: any): any {
	if (!effectsJson) return effectsJson;
	const changed = effectsJson.changedObjects ?? [];
	const status = effectsJson.status ?? {};
	return {
		...effectsJson,
		executedEpoch: effectsJson.epoch ?? effectsJson.executedEpoch,
		status: {
			status: status.success === true ? "success" : "failure",
			error: status.success === false ? status.error ?? "Transaction failed" : undefined,
		},
		created: changed
			.filter((entry: any) => entry.idOperation === "CREATED")
			.map((entry: any) => mapV2ObjectRef(entry, true))
			.filter(Boolean),
		mutated: changed
			.filter((entry: any) => entry.idOperation === "NONE" || entry.idOperation === "MUTATED")
			.map((entry: any) => mapV2ObjectRef(entry, true))
			.filter(Boolean),
		deleted: changed
			.filter((entry: any) => entry.idOperation === "DELETED")
			.map((entry: any) => mapV2ObjectRef(entry, false))
			.filter(Boolean),
		gasObject: mapV2ObjectRef(effectsJson.gasObject, true),
	};
}

function protoToPlain(value: any): any {
	if (typeof value === "bigint") return String(value);
	if (value instanceof Uint8Array) return toBase64(value);
	if (Array.isArray(value)) return value.map(protoToPlain);
	if (!value || typeof value !== "object") return value;
	const keys = Object.keys(value);
	if (keys.length === 2 && "seconds" in value && "nanos" in value) {
		return String(BigInt(value.seconds) * 1000n + BigInt(value.nanos) / 1_000_000n);
	}
	if ("oneofKind" in value) {
		return value.oneofKind ? protoToPlain(value[value.oneofKind]) : null;
	}
	return Object.fromEntries(
		Object.entries(value)
			.filter(([, entry]) => entry !== undefined)
			.map(([key, entry]) => [key, protoToPlain(entry)]),
	);
}

function mapGrpcSystemTransaction(transaction: any): any {
	const kind = transaction?.kind?.kind;
	const data = transaction?.kind?.data;
	const systemKinds: Record<number, string> = {
		[GrpcTypes.TransactionKind_Kind.CHANGE_EPOCH]: "ChangeEpoch",
		[GrpcTypes.TransactionKind_Kind.GENESIS]: "Genesis",
		[GrpcTypes.TransactionKind_Kind.CONSENSUS_COMMIT_PROLOGUE_V1]: "ConsensusCommitPrologue",
		[GrpcTypes.TransactionKind_Kind.AUTHENTICATOR_STATE_UPDATE]: "AuthenticatorStateUpdate",
		[GrpcTypes.TransactionKind_Kind.END_OF_EPOCH]: "EndOfEpochTransaction",
		[GrpcTypes.TransactionKind_Kind.RANDOMNESS_STATE_UPDATE]: "RandomnessStateUpdate",
		[GrpcTypes.TransactionKind_Kind.CONSENSUS_COMMIT_PROLOGUE_V2]: "ConsensusCommitPrologue",
		[GrpcTypes.TransactionKind_Kind.CONSENSUS_COMMIT_PROLOGUE_V3]: "ConsensusCommitPrologue",
		[GrpcTypes.TransactionKind_Kind.CONSENSUS_COMMIT_PROLOGUE_V4]: "ConsensusCommitPrologue",
	};
	return {
		kind: systemKinds[kind ?? -1] ?? "Unknown",
		payload: data?.oneofKind ? protoToPlain(data[data.oneofKind]) : {},
	};
}

function normalizeGrpcTransaction(raw: GrpcTypes.ExecutedTransaction): any {
  const kind = raw.transaction?.kind?.kind;
  const programmable = kind === GrpcTypes.TransactionKind_Kind.PROGRAMMABLE_TRANSACTION
    || kind === GrpcTypes.TransactionKind_Kind.PROGRAMMABLE_SYSTEM_TRANSACTION;
  const normalized = normalizeTransactionResult(parseGrpcTransactionResponse(raw, {
    include: {
      effects: true,
      events: true,
      balanceChanges: true,
      objectTypes: true,
      ...(programmable ? { transaction: true } : {}),
    },
  }));
  if (!normalized.transaction) {
    normalized.transaction = {
      data: {
        messageVersion: "v1",
        sender: undefined,
        gasData: { budget: "", owner: "", payment: [], price: "" },
        transaction: mapGrpcSystemTransaction(raw.transaction),
      },
      txSignatures: [],
    };
  } else if (kind === GrpcTypes.TransactionKind_Kind.PROGRAMMABLE_SYSTEM_TRANSACTION) {
    (normalized.transaction.data as any).transaction.kind = "ProgrammableSystemTransaction";
  }
  return normalized;
}

function mapTransaction(node: any): any {
	if (!node) return null;
	const effects = node.effects ?? {};
	const effectsJson = fieldsOf(effects.effectsJson);
	const events = (effects.events?.nodes ?? []).map((event: any, index: number) =>
		mapEvent(event, node.digest, index, effects.timestamp),
	);
	const objectChanges =
		effectsJson.objectChanges ??
		(effects.objectChanges?.nodes ?? []).map(mapObjectChange);
	const balanceChanges = (effects.balanceChangesJson ?? []).map((change: any) => ({
		owner: { AddressOwner: change.address },
		coinType: change.coinType,
		amount: asString(change.amount),
	}));
	return {
		digest: node.digest,
		transaction: node.transactionJson
			? {
					data: normalizeTransactionData(node.transactionJson),
					txSignatures: (node.signatures ?? []).map((s: any) => s.signatureBytes),
				}
			: null,
		effects: normalizeEffects(effectsJson),
		events,
		balanceChanges,
		objectChanges,
		checkpoint: effects.checkpoint?.sequenceNumber
			? asString(effects.checkpoint.sequenceNumber)
			: null,
		timestampMs: effects.timestamp === null || effects.timestamp === undefined
			? null
			: asString(new Date(effects.timestamp).getTime()),
	};
}

const TRANSACTION_KIND: Record<string, string> = {
	programmable: "PROGRAMMABLE_TX",
	ProgrammableTransaction: "PROGRAMMABLE_TX",
	system: "SYSTEM_TX",
	SystemTransaction: "SYSTEM_TX",
};

export function checkpointRange(filter: any): { startCheckpoint?: bigint; endCheckpoint?: bigint } {
	const range: { startCheckpoint?: bigint; endCheckpoint?: bigint } = {};
	const start = filter?.TimeRange?.startTime ?? filter?.TimeRange?.afterCheckpoint;
	const end = filter?.TimeRange?.endTime ?? filter?.TimeRange?.beforeCheckpoint;
	if (start !== null && start !== undefined) range.startCheckpoint = BigInt(start);
	if (end !== null && end !== undefined) range.endCheckpoint = BigInt(end);
	if (filter?.Checkpoint !== null && filter?.Checkpoint !== undefined) {
		const checkpoint = BigInt(filter.Checkpoint);
		range.startCheckpoint = checkpoint;
		range.endCheckpoint = checkpoint + 1n;
	}
	return range;
}

export function mapTransactionFilter(filter: any): any {
	if (!filter) return null;
	if (filter.FromAndToAddress) throw new Error("FromAndToAddress requires a conjunctive archive filter");
	const out: any = {};
	if (filter.FromAddress) out.sentAddress = filter.FromAddress;
	if (filter.ToAddress) out.affectedAddress = filter.ToAddress;
	if (filter.FromOrToAddress) out.affectedAddress = filter.FromOrToAddress;
	if (filter.ChangedObject) out.affectedObject = filter.ChangedObject;
	if (filter.InputObject) out.affectedObject = filter.InputObject;
	if (filter.MoveFunction) {
		const { package: pkg, module, function: fn } = filter.MoveFunction;
		out.function = [pkg, module, fn].filter(Boolean).join("::");
	}
	const kind = TRANSACTION_KIND[filter.TransactionKind];
	if (kind) out.kind = kind;
	if (Array.isArray(filter.TransactionKindIn)) {
		const kinds = filter.TransactionKindIn.map((value: string) => TRANSACTION_KIND[value]).filter(Boolean);
		if (kinds.length !== filter.TransactionKindIn.length) throw new Error("Unsupported transaction kind");
		if (kinds.length === 1) out.kind = kinds[0];
		else if (kinds.length > 1) throw new Error("Archive GraphQL does not support multiple transaction kinds");
	}
	const range = checkpointRange(filter);
	if (range.startCheckpoint !== undefined) out.afterCheckpoint = Number(range.startCheckpoint);
	if (range.endCheckpoint !== undefined) out.beforeCheckpoint = Number(range.endCheckpoint);
	if (filter.Checkpoint !== null && filter.Checkpoint !== undefined) out.atCheckpoint = Number(filter.Checkpoint);
	return out;
}

export function mapGrpcTransactionFilter(filter: any): any {
	if (!filter) return undefined;
	const out: any = {};
	if (filter.FromAddress) out.sender = filter.FromAddress;
	if (filter.ToAddress) out.affectedAddress = filter.ToAddress;
	if (filter.FromOrToAddress) out.affectedAddress = filter.FromOrToAddress;
	if (filter.ChangedObject || filter.InputObject) out.affectedObject = filter.ChangedObject ?? filter.InputObject;
	if (filter.MoveFunction) {
		const { package: pkg, module, function: fn } = filter.MoveFunction;
		out.function = [pkg, module, fn].filter(Boolean).join("::");
	}
	return Object.keys(out).length ? out : undefined;
}

export function mapGrpcEventFilter(query: any): any {
	if (!query) return undefined;
	if (query.MoveEventType) return { eventType: query.MoveEventType };
	if (query.Sender) return { sender: query.Sender };
	if (query.MoveModule) return { emitModule: [query.MoveModule.package, query.MoveModule.module].filter(Boolean).join("::") };
	return undefined;
}

function mapEventFilter(query: any): any {
	if (!query) return null;
	const out: any = {};
	if (query.MoveEventType) out.type = query.MoveEventType;
	if (query.Sender) out.sender = query.Sender;
	if (query.MoveModule) {
		out.module = [query.MoveModule.package, query.MoveModule.module].filter(Boolean).join("::");
	}
	const range = checkpointRange(query);
	if (range.startCheckpoint !== undefined) out.afterCheckpoint = Number(range.startCheckpoint);
	if (range.endCheckpoint !== undefined) out.beforeCheckpoint = Number(range.endCheckpoint);
	return out;
}

function mapValidator(jsonValue: any): any {
	const f = fieldsOf(jsonValue);
	const metadata = fieldsOf(f.metadata);
	return {
		commissionRate: nullableString(f.commission_rate),
		description: metadata.description ?? "",
		exchangeRatesId: "",
		exchangeRatesSize: "0",
		gasPrice: nullableString(f.gas_price),
		imageUrl: metadata.image_url ?? "",
		name: metadata.name ?? "",
		netAddress: metadata.net_address ?? "",
		networkPubkeyBytes: metadata.network_pubkey_bytes ?? "",
		nextEpochCommissionRate: nullableString(f.next_epoch_commission_rate),
		nextEpochGasPrice: nullableString(f.next_epoch_gas_price),
		nextEpochStake: nullableString(f.next_epoch_stake),
		operationCapId: f.operation_cap_id ?? "",
		p2pAddress: metadata.p2p_address ?? "",
		pendingPoolTokenWithdraw: nullableString(f.staking_pool?.pending_pool_token_withdraw ?? f.pending_pool_token_withdraw),
		pendingStake: nullableString(f.staking_pool?.pending_stake ?? f.pending_stake),
		pendingTotalRtdWithdraw: nullableString(f.staking_pool?.pending_total_rtd_withdraw ?? f.pending_total_rtd_withdraw),
		poolTokenBalance: nullableString(f.staking_pool?.pool_token_balance ?? f.pool_token_balance),
		primaryAddress: metadata.primary_address ?? "",
		projectUrl: metadata.project_url ?? "",
		proofOfPossessionBytes: metadata.proof_of_possession_bytes ?? "",
		protocolPubkeyBytes: metadata.protocol_pubkey_bytes ?? "",
		rewardsPool: f.staking_pool?.rewards_pool ?? f.rewards_pool ?? f.rewards_pool_id ?? "",
		stakingPoolActivationEpoch: f.activation_epoch ?? null,
		stakingPoolDeactivationEpoch: f.deactivation_epoch ?? null,
		stakingPoolId: f.staking_pool?.id ?? f.staking_pool_id ?? f.staking_pool?.fields?.id ?? "",
		stakingPoolRtdBalance: nullableString(f.staking_pool?.rtd_balance ?? f.staking_pool_rtd_balance ?? f.stake),
		rtdAddress: metadata.rtd_address ?? f.rtd_address ?? "",
		votingPower: nullableString(f.voting_power),
		workerAddress: metadata.worker_address ?? "",
		workerPubkeyBytes: metadata.worker_pubkey_bytes ?? "",
	};
}

function mapEpoch(epoch: any): ExplorerEpochInfo {
	const validatorNodes = epoch?.validatorSet?.activeValidators?.nodes ?? [];
	const validators = validatorNodes.map((node: any) => mapValidator(node.contents?.json));
	const referenceGasPrice =
		epoch?.referenceGasPrice === null || epoch?.referenceGasPrice === undefined
			? null
			: Number(epoch.referenceGasPrice);
	const system = fieldsOf(epoch?.systemState?.json);
	return {
		epoch: nullableString(epoch?.epochId) ?? "",
		validators: validators.map((v: any) => ({
			name: v.name,
			imageUrl: v.imageUrl,
			rtdAddress: v.rtdAddress,
			stakingPoolRtdBalance: v.stakingPoolRtdBalance,
			nextEpochGasPrice: v.nextEpochGasPrice,
			commissionRate: v.commissionRate,
			votingPower: v.votingPower,
		})),
		epochTotalTransactions: nullableString(epoch?.totalTransactions),
		firstCheckpointId: nullableString(epoch?.firstCheckpoint?.nodes?.[0]?.sequenceNumber),
		epochStartTimestamp: nullableString(epoch?.startTimestamp ? new Date(epoch.startTimestamp).getTime() : null),
		endOfEpochInfo:
			epoch?.endTimestamp === null || epoch?.endTimestamp === undefined
				? null
				: {
						lastCheckpointId: nullableString(epoch?.lastCheckpoint?.nodes?.[0]?.sequenceNumber),
						epochEndTimestamp: nullableString(new Date(epoch.endTimestamp).getTime()),
						protocolVersion: nullableString(system.protocol_version),
						referenceGasPrice: nullableString(epoch.referenceGasPrice),
						totalStake: nullableString(system.total_stake),
						storageFundReinvestment: nullableString(system.storage_fund_reinvestment),
						storageCharge: nullableString(system.storage_charge),
						storageRebate: nullableString(system.storage_rebate),
						storageFundBalance: nullableString(system.storage_fund_balance),
						stakeSubsidyAmount: nullableString(system.stake_subsidy_amount),
						totalGasFees: nullableString(system.total_gas_fees),
						totalStakeRewardsDistributed: nullableString(epoch.totalStakeRewards),
						leftoverStorageFundInflow: nullableString(system.leftover_storage_fund_inflow),
					},
		referenceGasPrice: referenceGasPrice !== null && Number.isFinite(referenceGasPrice) ? referenceGasPrice : null,
	};
}

/**
 * Compatibility surface for the Explorer pages. Method names mirror the
 * pre-migration view models, but the implementation is gRPC/GraphQL only.
 */
function normalizeObjectType(type: string): string {
	const base = type.split("<")[0];
	const separator = base.indexOf("::");
	return separator === -1
		? normalizeRtdObjectId(base)
		: `${normalizeRtdObjectId(base.slice(0, separator))}${base.slice(separator)}`;
}

export class ExplorerRpcClient {
	readonly network: ExplorerNetwork | string;
	readonly grpc: RtdGrpcClient;
	readonly archiveGrpc: RtdGrpcClient;
	readonly graphql: RtdGraphQLClient;
	readonly core: RtdGrpcClient["core"];
	private chainIdentity?: Promise<string>;

	constructor({ network, grpcUrl, archiveGrpcUrl, graphqlUrl, fetch: fetchFn }: ExplorerRpcClientOptions) {
		this.network = network;
		const transport = fetchFn ?? globalThis.fetch.bind(globalThis);
		this.grpc = new RtdGrpcClient({
			network: "custom",
			baseUrl: grpcUrl,
			format: "binary",
			mvr: { url: "" },
			fetch: transport,
		} as any);
		this.archiveGrpc = new RtdGrpcClient({
			network: "custom",
			baseUrl: archiveGrpcUrl,
			format: "binary",
			mvr: { url: "" },
			fetch: transport,
		} as any);
		this.graphql = new RtdGraphQLClient({
			network: "custom",
			url: graphqlUrl,
			mvr: { url: "" },
			fetch: transport,
		});
		this.core = this.grpc.core;
	}

	private async assertChainIdentity(signal?: AbortSignal): Promise<string> {
		this.chainIdentity ??= (async () => {
			const [fullnode, archive, graphql] = await Promise.all([
				this.grpc.ledgerService.getServiceInfo({}, { abort: signal }),
				this.archiveGrpc.ledgerService.getServiceInfo({}, { abort: signal }),
				this.graphql.query<{ chainIdentifier: string }>({ query: "query ExplorerChainIdentity { chainIdentifier }", variables: {}, signal }),
			]);
			const fullnodeId = String(fullnode.response.chainId ?? "");
			const archiveId = String(archive.response.chainId ?? "");
			const graphqlId = String(graphql.data?.chainIdentifier ?? "");
			if (!fullnodeId || !archiveId || !graphqlId) throw new Error("Chain identity is unavailable");
			if (fullnodeId !== archiveId || fullnodeId !== graphqlId) {
				throw new Error(`Chain identity mismatch: fullnode=${fullnodeId}, archive=${archiveId}, graphql=${graphqlId}`);
			}
			return fullnodeId;
		})().catch((error) => {
			this.chainIdentity = undefined;
			throw error;
		});
		return this.chainIdentity;
	}

	private async query<T>(query: string, variables: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
		await this.assertChainIdentity(signal);
		const result = await this.graphql.query<T>({ query, variables, signal });
		if (result.errors?.length) {
			throw new Error(result.errors.map((error) => error.message).join("; "));
		}
		if (!result.data) throw new Error("archive GraphQL returned no data");
		return result.data;
	}

	async getRpcApiVersion({ signal }: { signal?: AbortSignal } = {}): Promise<string | undefined> {
		const { response } = await this.grpc.ledgerService.getServiceInfo({}, { abort: signal, timeout: 10_000 } as any);
		const value = (response as any).version ?? (response as any).binaryVersion;
		return value === null || value === undefined ? String((response as any).chainId ?? "RTD") : String(value);
	}

	async getChainIdentifier({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
		const { response } = await this.grpc.ledgerService.getServiceInfo({}, { abort: signal, timeout: 10_000 } as any);
		return String((response as any).chainId ?? "");
	}

	async getReferenceGasPrice({ signal }: { signal?: AbortSignal } = {}): Promise<bigint> {
		const { referenceGasPrice } = await this.grpc.core.getReferenceGasPrice({
			signal,
		} as any);
		return BigInt(referenceGasPrice || "0");
	}

	async getProtocolConfig(options: any = {}): Promise<any> {
		return this.grpc.core.getProtocolConfig({ signal: options.signal } as any);
	}

	async getObject(input: { id: string; options?: any; signal?: AbortSignal }): Promise<any> {
		const version = input.options?.version;
		const checkpoint = input.options?.checkpoint;
		if (version !== undefined && version !== null || checkpoint !== undefined && checkpoint !== null) {
			const data = await this.query<any>(
				`query ExplorerObjectSnapshot($address: RtdAddress!, $version: UInt53, $checkpoint: UInt53) {
					object(address: $address, version: $version, atCheckpoint: $checkpoint) { ${OBJECT_FIELDS} }
				}`,
				{
					address: input.id,
					version: toUInt53(version),
					checkpoint: toUInt53(checkpoint),
				},
				input.signal,
			);
			return data.object
				? mapObject(data.object, checkpoint === undefined || checkpoint === null ? null : String(checkpoint))
				: { error: { code: "notExists" } };
		}
		await this.assertChainIdentity(input.signal);
		const { response } = await this.grpc.ledgerService.getObject({
			objectId: input.id,
			readMask: { paths: ["object_id", "version", "digest", "owner", "object_type", "contents", "bcs", "json", "display", "previous_transaction", "storage_rebate", "has_public_transfer"] },
		}, { abort: input.signal });
		return response.object ? mapGrpcObject(response.object) : { error: { code: "notExists" } };
	}

	async multiGetObjects(input: { ids: string[]; options?: any; signal?: AbortSignal }): Promise<any[]> {
		if (input.options?.version !== undefined || input.options?.checkpoint !== undefined) {
			return Promise.all(input.ids.map((id) => this.getObject({ id, options: input.options, signal: input.signal })));
		}
		await this.assertChainIdentity(input.signal);
		const { response } = await this.grpc.ledgerService.batchGetObjects({
			requests: input.ids.map((objectId) => ({ objectId })),
			readMask: { paths: ["object_id", "version", "digest", "owner", "object_type", "contents", "bcs", "json", "display", "previous_transaction", "storage_rebate", "has_public_transfer"] },
		}, { abort: input.signal });
		return response.objects.map((result: any) => result.result.oneofKind === "object"
			? mapGrpcObject(result.result.object)
			: { error: { code: result.result.error?.code === 5 ? "notExists" : "unavailable" } });
	}

	async getOwnedObjects(input: {
		owner: string;
		cursor?: string | null;
		limit?: number | null;
		filter?: any;
		options?: any;
		signal?: AbortSignal;
	}): Promise<any> {
		await this.assertChainIdentity(input.signal);
		const excludedTypes = (input.filter?.MatchNone ?? [])
			.map((entry: any) => entry.StructType ?? entry.type)
			.filter(Boolean)
			.map(normalizeObjectType);
		if (!excludedTypes.length) {
			const { response } = await this.grpc.stateService.listOwnedObjects({
				owner: input.owner,
				objectType: input.filter ? (input.filter.StructType ?? input.filter.type) : undefined,
				pageToken: input.cursor ? fromBase64(input.cursor) : undefined,
				pageSize: input.limit ?? 50,
				readMask: { paths: ["object_id", "version", "digest", "owner", "object_type", "contents", "bcs", "json", "display", "previous_transaction", "storage_rebate", "has_public_transfer"] },
			}, { abort: input.signal });
			return {
				data: response.objects.map(mapGrpcObject),
				hasNextPage: Boolean(response.nextPageToken),
				nextCursor: response.nextPageToken ? toBase64(response.nextPageToken) : null,
			};
		}

		const limit = Math.max(1, input.limit ?? 50);
		const data: any[] = [];
		const seenCursors = new Set<string>();
		let cursor = input.cursor ?? null;
		do {
			const { response } = await this.grpc.stateService.listOwnedObjects({
				owner: input.owner,
				pageToken: cursor ? fromBase64(cursor) : undefined,
				pageSize: limit - data.length,
				readMask: { paths: ["object_id", "version", "digest", "owner", "object_type", "contents", "bcs", "json", "display", "previous_transaction", "storage_rebate", "has_public_transfer"] },
			}, { abort: input.signal });
			for (const object of response.objects) {
				const objectType = normalizeObjectType(object.objectType ?? "");
				if (!excludedTypes.includes(objectType)) {
					data.push(mapGrpcObject(object));
				}
			}
			const nextCursor = response.nextPageToken ? toBase64(response.nextPageToken) : null;
			if (!nextCursor || data.length >= limit) {
				return { data, hasNextPage: Boolean(nextCursor), nextCursor };
			}
			if (seenCursors.has(nextCursor)) throw new Error("Owned-object cursor did not advance");
			seenCursors.add(nextCursor);
			cursor = nextCursor;
		} while (cursor);
		return { data, hasNextPage: false, nextCursor: null };
	}

	async getCoins(input: {
		owner: string;
		coinType?: string;
		cursor?: string | null;
		limit?: number | null;
		signal?: AbortSignal;
	}): Promise<any> {
		const coinType = input.coinType ?? "0x2::rtd::RTD";
		await this.assertChainIdentity(input.signal);
		const { response } = await this.grpc.stateService.listOwnedObjects({
			owner: input.owner,
			objectType: `0x2::coin::Coin<${coinType}>`,
			pageToken: input.cursor ? fromBase64(input.cursor) : undefined,
			pageSize: input.limit ?? 50,
			readMask: { paths: ["object_id", "version", "digest", "object_type", "balance", "previous_transaction"] },
		}, { abort: input.signal });
		return {
			data: response.objects.map((object: any) => ({
				coinType,
				coinObjectId: object.objectId,
				version: String(object.version),
				digest: object.digest,
				balance: String(object.balance),
				previousTransaction: object.previousTransaction ?? null,
			})),
			hasNextPage: Boolean(response.nextPageToken),
			nextCursor: response.nextPageToken ? toBase64(response.nextPageToken) : null,
		};
	}

	async getAllBalances(input: { owner: string; signal?: AbortSignal }): Promise<any[]> {
		await this.assertChainIdentity(input.signal);
		const balances: any[] = [];
		const seen = new Set<string>();
		let cursor: string | null = null;
		do {
			const { response } = await this.grpc.stateService.listBalances({
				owner: input.owner,
				pageSize: 50,
				...(cursor ? { pageToken: fromBase64(cursor) } : {}),
			}, { abort: input.signal });
			for (const balance of response.balances) {
				if (!balance.coinType) continue;
				balances.push({
					coinType: balance.coinType,
					coinObjectCount: null,
					totalBalance: balance.balance == null ? null : String(balance.balance),
					lockedBalance: null,
				});
			}
			const nextCursor = response.nextPageToken ? toBase64(response.nextPageToken) : null;
			if (!nextCursor) break;
			if (seen.has(nextCursor)) throw new Error("Balance cursor did not advance");
			seen.add(nextCursor);
			cursor = nextCursor;
		} while (true);
		return balances;
	}

	async getBalance(input: { owner: string; coinType?: string; signal?: AbortSignal }): Promise<any> {
		const coinType = input.coinType ?? "0x2::rtd::RTD";
		await this.assertChainIdentity(input.signal);
		const { response } = await this.grpc.stateService.getBalance({ owner: input.owner, coinType }, { abort: input.signal });
		const balance = response.balance;
		if (!balance) return null;
		return {
			coinType: balance.coinType ?? coinType,
			coinObjectCount: null,
			totalBalance: balance.balance == null ? null : String(balance.balance),
			lockedBalance: null,
		};
	}

	async getCoinMetadata(input: { coinType: string; signal?: AbortSignal }): Promise<any> {
		await this.assertChainIdentity(input.signal);
		const { response } = await this.grpc.stateService.getCoinInfo({ coinType: input.coinType }, { abort: input.signal });
		const metadata = response.metadata;
		if (!metadata) return null;
		return {
			id: metadata.id ?? null,
			decimals: metadata.decimals ?? null,
			name: metadata.name ?? null,
			symbol: metadata.symbol ?? null,
			description: metadata.description ?? null,
			iconUrl: metadata.iconUrl ?? null,
		};
	}

	async getDynamicFields(input: { parentId: string; cursor?: string | null; limit?: number | null; signal?: AbortSignal }): Promise<any> {
		await this.assertChainIdentity(input.signal);
		const page = await this.grpc.listDynamicFields({
			parentId: input.parentId,
			cursor: input.cursor ?? undefined,
			limit: input.limit ?? 50,
			signal: input.signal,
		});
		return {
			data: page.dynamicFields.map((field: any) => ({
				fieldId: field.fieldId,
				name: {
					type: field.name?.type ?? null,
					value: field.name?.bcs instanceof Uint8Array ? toBase64(field.name.bcs) : null,
				},
				objectType: field.valueType ?? null,
				objectId: field.childId ?? null,
				version: null,
				digest: null,
				dynamicFieldType: field.$kind,
			})),
			hasNextPage: page.hasNextPage,
			nextCursor: page.cursor,
		};
	}

	async getDynamicFieldObject(input: { parentId: string; name: any; signal?: AbortSignal }): Promise<any> {
		await this.assertChainIdentity(input.signal);
		const { dynamicField } = await this.grpc.core.getDynamicField({
			parentId: input.parentId,
			name: input.name,
			signal: input.signal,
		} as any);
		if (!dynamicField?.childId) return { error: { code: "notExists" } };
		return this.getObject({ id: dynamicField.childId, signal: input.signal });
	}

	async getTransactionBlock(input: { digest: string; options?: any; signal?: AbortSignal }): Promise<any> {
		await this.assertChainIdentity(input.signal);
		const request = {
			digest: input.digest,
			readMask: {
				paths: [
					"digest",
					"transaction.digest",
					"signatures",
					"effects.status",
					"timestamp",
					"checkpoint",
					"transaction.sender",
					"transaction.gas_payment",
					"transaction.expiration",
					"transaction.kind",
					"balance_changes",
					"effects",
					"events",
					"effects.changed_objects.object_type",
					"effects.changed_objects.object_id",
				],
			},
		};
		try {
			const { response } = await this.archiveGrpc.ledgerService.getTransaction(request, { abort: input.signal });
			if (!response.transaction) throw Object.assign(new Error("not found"), { code: 5 });
			return normalizeGrpcTransaction(response.transaction);
		} catch (error) {
			if (!isNotFound(error)) throw error;
			const { response } = await this.grpc.ledgerService.getTransaction(request, { abort: input.signal });
			if (!response.transaction) throw Object.assign(new Error("not found"), { code: 5 });
			return normalizeGrpcTransaction(response.transaction);
		}
	}

	async queryTransactionBlocks(input: {
		filter?: any;
		cursor?: string | null;
		limit?: number | null;
		order?: "ascending" | "descending";
		options?: any;
		signal?: AbortSignal;
	}): Promise<any> {
		const descending = input.order === "descending";
		// LedgerService has no transaction-kind predicate. Keep that one composite
		// query on GraphQL rather than silently dropping the user's filter.
		if (input.filter?.TransactionKind || input.filter?.TransactionKindIn || input.filter?.Checkpoint || input.filter?.TimeRange || input.filter?.MoveFunction) {
			const data = await this.query<any>(
				descending
					? `query ExplorerTransactions($last: Int, $before: String, $filter: TransactionFilter) {
						transactions(last: $last, before: $before, filter: $filter) {
							pageInfo { hasPreviousPage startCursor }
							nodes { ${TRANSACTION_FIELDS} }
						}
					}`
					: `query ExplorerTransactions($first: Int, $after: String, $filter: TransactionFilter) {
						transactions(first: $first, after: $after, filter: $filter) {
							pageInfo { hasNextPage endCursor }
							nodes { ${TRANSACTION_FIELDS} }
						}
					}`,
				{
					...(descending
						? { last: input.limit ?? 50, before: input.cursor ?? null }
						: { first: input.limit ?? 50, after: input.cursor ?? null }),
					filter: mapTransactionFilter(input.filter),
				},
				input.signal,
			);
			const page = data.transactions;
			return {
				data: (page?.nodes ?? []).map(mapTransaction),
				hasNextPage: descending ? page?.pageInfo?.hasPreviousPage ?? false : page?.pageInfo?.hasNextPage ?? false,
				nextCursor: descending ? page?.pageInfo?.startCursor ?? null : page?.pageInfo?.endCursor ?? null,
			};
		}
		const chain = await this.assertChainIdentity(input.signal);
		const { response: info } = await this.archiveGrpc.ledgerService.getServiceInfo({}, { abort: input.signal });
		if (String(info.chainId ?? "") !== chain || info.checkpointHeight === undefined || info.lowestAvailableCheckpoint === undefined) {
			throw new Error("Archive chain identity or coverage is unavailable");
		}
		const predicates: any[] = [];
		if (input.filter?.FromAddress) predicates.push({ oneofKind: "sender", sender: { address: input.filter.FromAddress } });
		if (input.filter?.ToAddress) predicates.push({ oneofKind: "affectedAddress", affectedAddress: { address: input.filter.ToAddress } });
		if (input.filter?.FromOrToAddress) predicates.push({ oneofKind: "affectedAddress", affectedAddress: { address: input.filter.FromOrToAddress } });
		if (input.filter?.ChangedObject || input.filter?.InputObject) {
			predicates.push({ oneofKind: "affectedObject", affectedObject: { objectId: input.filter.ChangedObject ?? input.filter.InputObject } });
		}
		const limit = input.limit ?? 50;
		const cursor = input.cursor ? fromBase64(input.cursor) : undefined;
		const call = this.archiveGrpc.ledgerService.listTransactions({
			readMask: { paths: ["digest", "transaction", "signatures", "effects", "checkpoint", "balance_changes", "events", "timestamp", "transaction_index"] },
			startCheckpoint: info.lowestAvailableCheckpoint,
			endCheckpoint: info.checkpointHeight + 1n,
			...(predicates.length ? { filter: { terms: [{ literals: predicates.map((predicate) => ({ negated: false, predicate })) }] } } : {}),
			options: {
				limit: limit + 1,
				ordering: descending ? GrpcTypes.Ordering.DESCENDING : GrpcTypes.Ordering.ASCENDING,
				...(cursor ? descending ? { before: cursor } : { after: cursor } : {}),
			},
		}, { abort: input.signal, timeout: 180_000 });
		const rows: GrpcTypes.ExecutedTransaction[] = [];
		let frontier: Uint8Array | undefined;
		let itemCursor: Uint8Array | undefined;
		let sawLookahead = false;
		let endReason: GrpcTypes.QueryEndReason | undefined;
		for await (const frame of call.responses) {
			input.signal?.throwIfAborted();
			if (frame.watermark?.cursor) frontier = frame.watermark.cursor;
			if (frame.transaction) {
				if (rows.length >= limit) sawLookahead = true;
				else {
					if (!frontier) throw new Error("Archive transaction watermark is missing");
					rows.push(frame.transaction);
					itemCursor = frontier;
				}
			}
			if (frame.end) endReason = frame.end.reason;
		}
		const hasNextPage = sawLookahead
			|| endReason === GrpcTypes.QueryEndReason.ITEM_LIMIT
			|| endReason === GrpcTypes.QueryEndReason.SCAN_LIMIT;
		if (hasNextPage && !itemCursor) throw new Error("Archive transaction cursor is missing");
		if (hasNextPage && cursor && itemCursor && cursor.length === itemCursor.length
			&& cursor.every((byte, index) => byte === itemCursor![index])) {
			throw new Error("Archive transaction cursor did not advance");
		}
		return {
			data: rows.map(normalizeGrpcTransaction),
			hasNextPage,
			nextCursor: hasNextPage && itemCursor ? toBase64(itemCursor) : null,
			startCursor: null,
		};
	}

	async multiGetTransactionBlocks(input: { digests: string[]; options?: any; signal?: AbortSignal }): Promise<any[]> {
		const results = await Promise.all(input.digests.map(async (digest) => {
			try {
				return await this.getTransactionBlock({ digest, options: input.options, signal: input.signal });
			} catch (error) {
				if (isNotFound(error)) return null;
				throw error;
			}
		}));
		return results.filter(Boolean);
	}

	async queryEvents(input: { query?: any; cursor?: string | null; limit?: number | null; order?: string; signal?: AbortSignal }): Promise<any> {
		const descending = input.order === "descending";
		const data = await this.query<any>(
				descending
					? `query ExplorerEvents($last: Int, $before: String, $filter: EventFilter) {
						events(last: $last, before: $before, filter: $filter) {
							pageInfo { hasPreviousPage startCursor }
							nodes {
								transaction { digest }
								sequenceNumber
								timestamp
								transactionModule { package { address } name }
								sender { address }
								contents { type { repr } bcs json }
							}
						}
					}`
					: `query ExplorerEvents($first: Int, $after: String, $filter: EventFilter) {
						events(first: $first, after: $after, filter: $filter) {
							pageInfo { hasNextPage endCursor }
							nodes {
								transaction { digest }
								sequenceNumber
								timestamp
								transactionModule { package { address } name }
								sender { address }
								contents { type { repr } bcs json }
							}
						}
					}`,
				{
					...(descending
						? { last: input.limit ?? 50, before: input.cursor ?? null }
						: { first: input.limit ?? 50, after: input.cursor ?? null }),
					filter: mapEventFilter(input.query),
				},
				input.signal,
			);
			const page = data.events;
			return {
				data: (page?.nodes ?? []).map((node: any, index: number) => {
					const digest = node.transaction?.digest ?? "event";
					const eventIndex = node.sequenceNumber ?? index;
					return {
						...mapEvent(node, digest, eventIndex, node.timestamp),
						id: `${digest}:${eventIndex}`,
						transactionDigest: node.transaction?.digest,
						checkpoint: null,
					};
				}),
				hasNextPage: descending ? page?.pageInfo?.hasPreviousPage ?? false : page?.pageInfo?.hasNextPage ?? false,
				nextCursor: descending ? page?.pageInfo?.startCursor ?? null : page?.pageInfo?.endCursor ?? null,
				startCursor: descending ? page?.pageInfo?.startCursor ?? null : null,
			};
		}

	async getLatestCheckpointSequenceNumber({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
		await this.assertChainIdentity(signal);
		const { response } = await this.grpc.ledgerService.getServiceInfo({}, { abort: signal });
		if (response.checkpointHeight === undefined) throw new Error("Latest checkpoint is unavailable");
		return String(response.checkpointHeight);
	}

	async getCheckpoint(input: { id: string; signal?: AbortSignal }): Promise<ExplorerCheckpoint | null> {
		await this.assertChainIdentity(input.signal);
		const numeric = /^\d+$/.test(input.id);
		try {
			const { response } = await this.archiveGrpc.ledgerService.getCheckpoint({
				checkpointId: numeric
					? { oneofKind: "sequenceNumber", sequenceNumber: BigInt(input.id) }
					: { oneofKind: "digest", digest: input.id },
				readMask: { paths: ["sequence_number", "digest", "summary", "signature"] },
			}, { abort: input.signal });
			return response.checkpoint ? mapGrpcCheckpoint(response.checkpoint) : null;
		} catch (error) {
			if (!isNotFound(error)) throw new CheckpointUnavailableError("unavailable", input.id, error);
			if (numeric) {
				const { response } = await this.archiveGrpc.ledgerService.getServiceInfo({}, { abort: input.signal });
				if (response.lowestAvailableCheckpoint !== undefined && BigInt(input.id) < response.lowestAvailableCheckpoint) {
					throw new CheckpointUnavailableError("pruned", input.id, error);
				}
			}
			return null;
		}
	}

	async getCheckpoints(input: {
		cursor?: string | null;
		limit?: number | null;
		descendingOrder?: boolean;
		startCheckpoint?: string;
		endCheckpoint?: string;
		signal?: AbortSignal;
	} = {}): Promise<any> {
		await this.assertChainIdentity(input.signal);
		const descending = input.descendingOrder === true;
		if (input.cursor && /^\d+$/.test(input.cursor)) {
			throw new Error("Checkpoint cursor must be opaque; use startCheckpoint/endCheckpoint for numeric bounds");
		}
		const limit = input.limit ?? 20;
		const call = this.archiveGrpc.ledgerService.listCheckpoints({
			readMask: { paths: ["sequence_number", "digest", "summary", "signature", "contents"] },
			...(input.startCheckpoint !== undefined ? { startCheckpoint: BigInt(input.startCheckpoint) } : {}),
			...(input.endCheckpoint !== undefined ? { endCheckpoint: BigInt(input.endCheckpoint) } : {}),
			options: {
				limit: limit + 1,
				ordering: descending ? 1 : 0,
				...(input.cursor
					? descending
						? { before: fromBase64(input.cursor) }
						: { after: fromBase64(input.cursor) }
					: {}),
			},
		}, { abort: input.signal });
		const entries: Array<{ checkpoint: any; cursor: string | null }> = [];
		let frontier: string | null = null;
		let coverageCheckpoint: string | null = null;
		let endReason: number | undefined;
		let lookahead = false;
		for await (const frame of call.responses) {
			if (frame.watermark?.cursor) frontier = toBase64(frame.watermark.cursor);
			if (frame.watermark?.checkpoint !== undefined) coverageCheckpoint = String(frame.watermark.checkpoint);
			if (frame.checkpoint) {
				if (entries.length >= limit) lookahead = true;
				else entries.push({ checkpoint: frame.checkpoint, cursor: frontier });
			}
			if (frame.end) endReason = frame.end.reason;
		}
		const hasNextPage = lookahead || endReason === 1 || endReason === 2;
		const lastCursor = entries.at(-1)?.cursor ?? null;
		return {
			data: entries.map(({ checkpoint }) => mapGrpcCheckpoint(checkpoint)),
			hasNextPage,
			nextCursor: lookahead ? lastCursor : hasNextPage ? frontier : lastCursor,
			coverageCheckpoint,
		};
	}

	private async readGrpcEpoch(id?: string, signal?: AbortSignal): Promise<any> {
		await this.assertChainIdentity(signal);
		const { response } = await this.grpc.ledgerService.getEpoch({
			...(id === undefined ? {} : { epoch: BigInt(id) }),
			readMask: { paths: ["epoch", "system_state", "first_checkpoint", "last_checkpoint", "start", "end", "reference_gas_price", "protocol_config"] },
		}, { abort: signal });
		if (!response.epoch) throw new Error(id === undefined ? "Current epoch not found" : `Epoch ${id} not found`);
		return response.epoch;
	}

	async getEpoch(input: { id: string; signal?: AbortSignal }): Promise<ExplorerEpochInfo> {
		return mapGrpcEpoch(await this.readGrpcEpoch(input.id, input.signal));
	}

	async getEpochs(input: { cursor?: string | null; limit?: number | null; descendingOrder?: boolean; signal?: AbortSignal } = {}): Promise<ExplorerEpochPage> {
		const descending = input.descendingOrder === true;
		const data = await this.query<any>(
			descending
				? `query ExplorerEpochs($last: Int, $before: String) { epochs(last: $last, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { ${EPOCH_FIELDS} } } }`
				: `query ExplorerEpochs($first: Int, $after: String) { epochs(first: $first, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${EPOCH_FIELDS} } } }`,
			descending
				? { last: input.limit ?? 20, before: input.cursor ?? null }
				: { first: input.limit ?? 20, after: input.cursor ?? null },
			input.signal,
		);
		const page = data.epochs;
		return {
			data: (page?.nodes ?? []).map(mapEpoch),
			hasNextPage: descending ? page?.pageInfo?.hasPreviousPage ?? false : page?.pageInfo?.hasNextPage ?? false,
			nextCursor: descending ? page?.pageInfo?.startCursor ?? null : page?.pageInfo?.endCursor ?? null,
		};
	}

	async getCurrentEpoch({ signal }: { signal?: AbortSignal } = {}): Promise<ExplorerEpochInfo> {
		return mapGrpcEpoch(await this.readGrpcEpoch(undefined, signal));
	}

	async getTotalTransactionBlocks({ signal }: { signal?: AbortSignal } = {}): Promise<bigint> {
		const data = await this.query<any>(
			`query ExplorerTotalTransactions { checkpoint { networkTotalTransactions } }`,
			{},
			signal,
		);
		return BigInt(asString(data.checkpoint?.networkTotalTransactions));
	}

	async getLatestRtdSystemState({ signal }: { signal?: AbortSignal } = {}): Promise<any> {
		return mapGrpcSystemState(await this.readGrpcEpoch(undefined, signal));
	}

	async getValidatorsApy({ signal }: { signal?: AbortSignal } = {}): Promise<ValidatorsApyResponse> {
		const state = await this.getLatestRtdSystemState({ signal });
		const epoch = await this.getCurrentEpoch({ signal });
		const totalStake = Number(state.totalStake);
		const rewards = Number(epoch?.endOfEpochInfo?.totalStakeRewardsDistributed);
		const duration = Number(state.epochDurationMs);
		const apys = !(totalStake > 0) || !(duration > 0) || !Number.isFinite(rewards)
			? []
			: (state.activeValidators ?? [])
				.filter((validator: any) => Boolean(validator.rtdAddress))
				.map((validator: any) => ({
					address: validator.rtdAddress,
					apy: (rewards / totalStake) * ((365 * 24 * 60 * 60 * 1000) / duration),
					epoch: state.epoch,
				}));
		return { epoch: state.epoch, apys };
	}

	async getStakes(input: { owner: string; signal?: AbortSignal }): Promise<any[]> {
		const data = await this.query<any>(
			`query ExplorerStakes($owner: RtdAddress!) {
				address(address: $owner) {
					objects(first: 50, filter: { type: "0x3::staking_pool::StakedRtd" }) {
						nodes { address version digest contents { json } }
					}
				}
			}`,
			{ owner: input.owner },
			input.signal,
		);
		return (data.address?.objects?.nodes ?? []).map((node: any) => {
			const f = fieldsOf(node.contents?.json);
			return {
				validatorAddress: f.validator_address ?? null,
				stakingPool: f.pool_id ?? null,
				stakes: [
					{
						stakedRtd: nullableString(f.principal ?? f.stake_active),
						estimatedReward: null,
						status: "Active",
						requestEpoch: nullableString(f.stake_request_epoch),
					},
				],
			};
		});
	}

	async resolveNameServiceAddress(input: { name: string; signal?: AbortSignal }): Promise<string | null> {
		const result = await this.grpc.core.resolveNameServiceAddress({ name: input.name, signal: input.signal } as any);
		return (result as any)?.address ?? null;
	}

	async resolveNameServiceNames(input: { address: string; cursor?: string | null; limit?: number | null; signal?: AbortSignal }): Promise<any> {
		const result = await this.grpc.core.defaultNameServiceName({ address: input.address, signal: input.signal } as any);
		const name = (result as any)?.data?.name ?? null;
		return { data: name ? [name] : [], hasNextPage: false, nextCursor: null };
	}

	async getNormalizedMoveModulesByPackage(input: { package: string; signal?: AbortSignal }): Promise<Record<string, ExplorerMoveModule>> {
		type ModuleHeader = { name: string; fileFormatVersion?: number | null; friends?: GraphqlConnection<{ fullyQualifiedName: string }> };
		const headers: ModuleHeader[] = [];
		let after: string | null = null;
		do {
			const data: { object?: { asMovePackage?: { modules?: GraphqlConnection<ModuleHeader> } } } = await this.query(
				`query ExplorerMoveModules($package: RtdAddress!, $after: String) {
					object(address: $package) { asMovePackage { modules(first: 50, after: $after) {
						pageInfo { hasNextPage endCursor }
						nodes { name fileFormatVersion friends(first: 50) { pageInfo { hasNextPage } nodes { fullyQualifiedName } } }
					} } }
				}`,
				{ package: input.package, after },
				input.signal,
			);
			const page: GraphqlConnection<ModuleHeader> | undefined = data.object?.asMovePackage?.modules;
			if (page?.nodes?.some((module) => module.friends?.pageInfo?.hasNextPage)) throw new Error("Move friend ABI is truncated");
			headers.push(...(page?.nodes ?? []));
			const next: string | null = page?.pageInfo?.hasNextPage ? page.pageInfo.endCursor ?? null : null;
			if (page?.pageInfo?.hasNextPage && (!next || next === after)) throw new Error("Move module cursor did not advance");
			after = next;
		} while (after);

		return Object.fromEntries(await Promise.all(headers.map(async (header) => {
			const structs: GraphqlMoveStruct[] = [];
			const functions: GraphqlMoveFunction[] = [];
			await Promise.all([
				this.collectMoveConnection<GraphqlMoveStruct>("structs", "name abilities fields { name type { signature } } typeParameters { constraints isPhantom }", input, header.name, structs),
				this.collectMoveConnection<GraphqlMoveFunction>("functions", "name visibility isEntry typeParameters { constraints } parameters { signature } return { signature }", input, header.name, functions),
			]);
			return [header.name, this.mapMoveModule({ ...header, structs, functions }, input.package)] as const;
		})));
	}

	private async collectMoveConnection<T extends { name: string }>(
		kind: "structs" | "functions",
		selection: string,
		input: { package: string; signal?: AbortSignal },
		moduleName: string,
		output: T[],
	): Promise<void> {
		let after: string | null = null;
		do {
			const data: { object?: { asMovePackage?: { module?: Record<typeof kind, GraphqlConnection<T>> } } } = await this.query(
				`query ExplorerMoveABIConnection($package: RtdAddress!, $module: String!, $after: String) {
					object(address: $package) { asMovePackage { module(name: $module) {
						${kind}(first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${selection} } }
					} } }
				}`,
				{ package: input.package, module: moduleName, after },
				input.signal,
			);
			const page: GraphqlConnection<T> | undefined = data.object?.asMovePackage?.module?.[kind];
			output.push(...(page?.nodes ?? []));
			const next: string | null = page?.pageInfo?.hasNextPage ? page.pageInfo.endCursor ?? null : null;
			if (page?.pageInfo?.hasNextPage && (!next || next === after)) throw new Error("Move ABI cursor did not advance");
			after = next;
		} while (after);
	}

	async getNormalizedMoveModule(input: { package: string; module: string; signal?: AbortSignal }): Promise<ExplorerMoveModule | null> {
		const modules = await this.getNormalizedMoveModulesByPackage({ package: input.package, signal: input.signal });
		return modules[input.module] ?? null;
	}

	async getNormalizedMoveStruct(input: { package: string; module: string; struct: string; signal?: AbortSignal }): Promise<RtdMoveNormalizedStruct | null> {
		const module = await this.getNormalizedMoveModule({ package: input.package, module: input.module, signal: input.signal });
		return module?.structs?.[input.struct] ?? null;
	}

	private mapMoveModule(module: { name: string; fileFormatVersion?: number | null; friends?: GraphqlConnection<{ fullyQualifiedName: string }>; structs: GraphqlMoveStruct[]; functions: GraphqlMoveFunction[] }, packageAddress: string): ExplorerMoveModule {
		const structs: Record<string, RtdMoveNormalizedStruct> = {};
		for (const struct of module.structs) {
			structs[struct.name] = mapGraphqlMoveStruct(struct);
		}
		const exposedFunctions: Record<string, RtdMoveNormalizedFunction> = {};
		for (const fn of module.functions) {
			exposedFunctions[fn.name] = mapGraphqlMoveFunction(fn);
		}
		return {
			address: packageAddress,
			fileFormatVersion: module.fileFormatVersion ?? 6,
			moduleName: module.name,
			friends: (module.friends?.nodes ?? []).map((friend) => friend.fullyQualifiedName),
			structs,
			exposedFunctions,
		};
	}

	async executeTransactionBlock(input: any): Promise<any> {
		const transaction = input.transactionBlock ?? input.transaction;
		const signature = input.signature ?? input.signatures;
		const result = await this.grpc.core.executeTransaction({
			transaction,
			signatures: (Array.isArray(signature) ? signature : [signature]).filter(Boolean),
			include: { transaction: true, effects: true, events: true, balanceChanges: true, objectTypes: true },
			signal: input.signal,
		} as any);
		return normalizeTransactionResult(result);
	}
}
