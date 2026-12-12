// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { mapGrpcOwner } from "./grpc-object";

export type ExplorerTransactionResult = {
	digest: string;
	transaction: { data: unknown; txSignatures: string[] } | null;
	effects: Record<string, any> | null;
	events: Array<Record<string, any>>;
	balanceChanges: Array<Record<string, any>>;
	objectChanges: Array<Record<string, any>>;
	checkpoint: string | null;
	timestampMs: string | null;
	error: string | null;
};

function errorMessage(error: any): string {
	if (!error) return "Transaction failed";
	if (typeof error === "string") return error;
	if (typeof error.message === "string") return error.message;
	if (error.$kind === "MoveAbort" && error.MoveAbort) {
		return `Move abort: ${error.MoveAbort.abortCode ?? "unknown"}`;
	}
	if (error.$kind === "Unknown" && error.Unknown) return String(error.Unknown);
	return JSON.stringify(error);
}

function legacyOwner(owner: any): any {
	if (!owner) return null;
	if (typeof owner === "string") return owner;
	if (typeof owner.kind === "number") return mapGrpcOwner(owner);
	if (owner.$kind === "Immutable") return "Immutable";
	if (owner.$kind === "Shared") {
		return { Shared: { initial_shared_version: String(owner.Shared?.initialSharedVersion ?? "") } };
	}
	if (owner.$kind === "ConsensusAddressOwner") {
		return {
			ConsensusAddressOwner: {
				owner: owner.ConsensusAddressOwner?.owner ?? "",
				start_version: String(owner.ConsensusAddressOwner?.startVersion ?? ""),
			},
		};
	}
	if (owner.$kind === "AddressOwner") return { AddressOwner: owner.AddressOwner };
	if (owner.$kind === "ObjectOwner") return { ObjectOwner: owner.ObjectOwner };
	return owner;
}

function changedObject(change: any, input = false): any {
	if (!change) return null;
	const state = input ? change.inputState : change.outputState;
	if (state === "DoesNotExist" || state === "Unknown") return null;
	return {
		owner: legacyOwner(input ? change.inputOwner : change.outputOwner),
		reference: {
			objectId: change.objectId,
			version: String(input ? change.inputVersion : change.outputVersion),
			digest: input ? change.inputDigest : change.outputDigest,
		},
	};
}

function mapSdkArgument(argument: any): any {
	if (!argument) return null;
	switch (argument.$kind) {
		case "GasCoin":
			return "GasCoin";
		case "Input":
			return { Input: argument.Input };
		case "Result":
			return { Result: argument.Result };
		case "NestedResult":
			return { NestedResult: argument.NestedResult };
		default:
			return null;
	}
}

function mapSdkInput(input: any): any {
	if (!input) return null;
	if (input.$kind === "Pure") {
		return { type: "pure", value: input.Pure?.bytes ?? "", valueType: "bcs" };
	}
	if (input.$kind === "UnresolvedPure") {
		return { type: "pure", value: input.UnresolvedPure?.value };
	}
	if (input.$kind === "UnresolvedObject") {
		const object = input.UnresolvedObject;
		return object?.initialSharedVersion !== null && object?.initialSharedVersion !== undefined
			? {
					type: "object",
					objectType: "sharedObject",
					objectId: object.objectId,
					initialSharedVersion: String(object.initialSharedVersion),
					mutable: Boolean(object.mutable),
				}
			: {
					type: "object",
					objectType: "immOrOwnedObject",
					objectId: object?.objectId,
					version: String(object?.version ?? ""),
					digest: object?.digest ?? "",
				};
	}
	if (input.$kind === "Object") {
		const object = input.Object;
		if (object?.$kind === "SharedObject") {
			return {
				type: "object",
				objectType: "sharedObject",
				objectId: object.SharedObject?.objectId,
				initialSharedVersion: String(object.SharedObject?.initialSharedVersion ?? ""),
				mutable: Boolean(object.SharedObject?.mutable),
			};
		}
		const reference = object?.$kind === "Receiving" ? object.Receiving : object?.ImmOrOwnedObject;
		return {
			type: "object",
			objectType: object?.$kind === "Receiving" ? "receiving" : "immOrOwnedObject",
			objectId: reference?.objectId,
			version: String(reference?.version ?? ""),
			digest: reference?.digest ?? "",
		};
	}
	if (input.$kind === "FundsWithdrawal") {
		return { type: "fundsWithdrawal", ...input.FundsWithdrawal };
	}
	return null;
}

function mapSdkCommand(command: any): any {
	if (!command) return null;
	const data = command[command.$kind];
	switch (command.$kind) {
		case "MoveCall":
			return {
				MoveCall: {
					package: data?.package,
					module: data?.module,
					function: data?.function,
					type_arguments: data?.typeArguments ?? [],
					arguments: (data?.arguments ?? []).map(mapSdkArgument),
				},
			};
		case "TransferObjects":
			return {
				TransferObjects: [
					(data?.objects ?? []).map(mapSdkArgument),
					mapSdkArgument(data?.address),
				],
			};
		case "SplitCoins":
			return {
				SplitCoins: [mapSdkArgument(data?.coin), (data?.amounts ?? []).map(mapSdkArgument)],
			};
		case "MergeCoins":
			return {
				MergeCoins: [mapSdkArgument(data?.destination), (data?.sources ?? []).map(mapSdkArgument)],
			};
		case "Publish":
			return { Publish: [...(data?.modules ?? []), ...(data?.dependencies ?? [])] };
		case "Upgrade":
			return {
				Upgrade: [data?.modules ?? [], data?.package ?? "", mapSdkArgument(data?.ticket)],
			};
		case "MakeMoveVec":
			return {
				MakeMoveVec: [data?.type ?? null, (data?.elements ?? []).map(mapSdkArgument)],
			};
		default:
			return null;
	}
}

function mapSdkTransactionData(transaction: any): any {
	if (!transaction) return null;
	if (transaction.version !== 2 || !Array.isArray(transaction.commands)) return transaction;
	return {
		messageVersion: "v1",
		sender: transaction.sender,
		gasData: {
			budget: String(transaction.gasData?.budget ?? ""),
			owner: transaction.gasData?.owner ?? "",
			payment: (transaction.gasData?.payment ?? []).map((object: any) => ({
				objectId: object.objectId,
				version: String(object.version),
				digest: object.digest,
			})),
			price: String(transaction.gasData?.price ?? ""),
		},
		transaction: {
			kind: "ProgrammableTransaction",
			inputs: (transaction.inputs ?? []).map(mapSdkInput).filter(Boolean),
			transactions: (transaction.commands ?? []).map(mapSdkCommand).filter(Boolean),
		},
	};
}

function mapObjectChange(change: any, objectTypes: Record<string, string>, sender: string): any {
	const objectId = change?.objectId;
	if (!objectId) return null;
	const objectType = objectTypes[objectId] ?? "";
	if (change.idOperation === "Created") {
		return {
			type: "created",
			digest: change.outputDigest ?? "",
			objectId,
			objectType,
			owner: legacyOwner(change.outputOwner),
			sender,
			version: String(change.outputVersion ?? ""),
		};
	}
	if (change.idOperation === "Deleted") {
		return {
			type: "deleted",
			objectId,
			objectType,
			sender,
			version: String(change.inputVersion ?? ""),
		};
	}
	if (change.idOperation === "None") {
		return {
			type: "mutated",
			digest: change.outputDigest ?? "",
			objectId,
			objectType,
			owner: legacyOwner(change.outputOwner),
			previousVersion: String(change.inputVersion ?? ""),
			sender,
			version: String(change.outputVersion ?? ""),
		};
	}
	return null;
}

function mapEvent(event: any, digest: string, index: number): any {
	return {
		id: `${digest}:${index}`,
		packageId: event.packageId,
		transactionModule: event.module,
		sender: event.sender,
		type: event.eventType,
		parsedJson: event.json,
		bcs: event.bcs,
	};
}

/** Normalize the SDK's discriminated result without treating the union wrapper as a transaction. */
export function normalizeTransactionResult(result: any): ExplorerTransactionResult {
	if (!result || (result.$kind !== "Transaction" && result.$kind !== "FailedTransaction")) {
		throw new Error("Invalid transaction result: expected Transaction or FailedTransaction");
	}
	const tx = result.$kind === "Transaction" ? result.Transaction : result.FailedTransaction;
	if (!tx) throw new Error(`Invalid transaction result: missing ${result.$kind}`);
	const success = tx.status?.success === true || result.$kind === "Transaction";
	const error = success ? null : errorMessage(tx.status?.error);
	const transactionData = mapSdkTransactionData(tx.transaction);
	const effects = tx.effects ? {
		...tx.effects,
		status: {
			...(tx.effects.status ?? {}),
			status: success ? "success" : "failure",
			success,
			error,
		},
		created: (tx.effects.changedObjects ?? [])
			.filter((change: any) => change.idOperation === "Created")
			.map((change: any) => changedObject(change))
			.filter(Boolean),
		mutated: (tx.effects.changedObjects ?? [])
			.filter((change: any) => change.idOperation === "None")
			.map((change: any) => changedObject(change))
			.filter(Boolean),
		deleted: (tx.effects.changedObjects ?? [])
			.filter((change: any) => change.idOperation === "Deleted")
			.map((change: any) => changedObject(change, true))
			.filter(Boolean),
		gasObject: changedObject(tx.effects.gasObject),
		executedEpoch: tx.epoch,
	} : null;
	return {
		digest: tx.digest,
		transaction: transactionData
			? { data: transactionData, txSignatures: tx.signatures ?? [] }
			: null,
		effects,
		events: (tx.events ?? []).map((event: any, index: number) => mapEvent(event, tx.digest, index)),
		balanceChanges: (tx.balanceChanges ?? []).map((change: any) => ({
			owner: { AddressOwner: change.address },
			coinType: change.coinType,
			amount: String(change.amount),
		})),
		objectChanges: (tx.effects?.changedObjects ?? [])
			.map((change: any) => mapObjectChange(change, tx.objectTypes ?? {}, transactionData?.sender ?? ""))
			.filter(Boolean),
		checkpoint: tx.checkpoint ?? null,
		timestampMs: tx.timestampMs === null || tx.timestampMs === undefined ? null : String(tx.timestampMs),
		error,
	};
}
