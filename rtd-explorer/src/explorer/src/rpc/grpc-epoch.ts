// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type { ExplorerEpochInfo } from "./epoch-schema";
import { toBase64 } from "./grpc-utils";

const stringOrNull = (value: any): string | null => value === null || value === undefined ? null : String(value);
const timestampMs = (value: any): string | null => value
	? String(Number(value.seconds ?? 0) * 1000 + Math.floor((value.nanos ?? 0) / 1_000_000))
	: null;

export function mapGrpcValidator(validator: any): any {
	const pool = validator.stakingPool;
	return {
		name: validator.name ?? "",
		imageUrl: validator.imageUrl ?? "",
		rtdAddress: validator.address ?? "",
		stakingPoolRtdBalance: stringOrNull(pool?.rtdBalance),
		nextEpochGasPrice: stringOrNull(validator.nextEpochGasPrice),
		commissionRate: stringOrNull(validator.commissionRate),
		votingPower: stringOrNull(validator.votingPower),
		description: validator.description ?? "",
		projectUrl: validator.projectUrl ?? "",
		networkPubkeyBytes: validator.networkPublicKey ? toBase64(validator.networkPublicKey) : "",
		protocolPubkeyBytes: validator.protocolPublicKey ? toBase64(validator.protocolPublicKey) : "",
		proofOfPossessionBytes: validator.proofOfPossession ? toBase64(validator.proofOfPossession) : "",
		workerPubkeyBytes: validator.workerPublicKey ? toBase64(validator.workerPublicKey) : "",
		netAddress: validator.networkAddress ?? "",
		p2pAddress: validator.p2PAddress ?? "",
		primaryAddress: validator.primaryAddress ?? "",
		workerAddress: validator.workerAddress ?? "",
		gasPrice: stringOrNull(validator.gasPrice),
		nextEpochCommissionRate: stringOrNull(validator.nextEpochCommissionRate),
		nextEpochStake: stringOrNull(validator.nextEpochStake),
		operationCapId: validator.operationCapId ?? "",
		stakingPoolId: pool?.id ?? "",
		stakingPoolActivationEpoch: stringOrNull(pool?.activationEpoch),
		stakingPoolDeactivationEpoch: stringOrNull(pool?.deactivationEpoch),
		poolTokenBalance: stringOrNull(pool?.poolTokenBalance),
		pendingStake: stringOrNull(pool?.pendingStake),
		pendingPoolTokenWithdraw: stringOrNull(pool?.pendingPoolTokenWithdraw),
		pendingTotalRtdWithdraw: stringOrNull(pool?.pendingTotalRtdWithdraw),
		rewardsPool: stringOrNull(pool?.rewardsPool),
	};
}

export function mapGrpcEpoch(epoch: any): ExplorerEpochInfo {
	const system = epoch.systemState;
	const validators = system?.validators?.activeValidators ?? [];
	const end = epoch.end ? {
		lastCheckpointId: stringOrNull(epoch.lastCheckpoint),
		epochEndTimestamp: timestampMs(epoch.end),
		protocolVersion: stringOrNull(epoch.protocolConfig?.protocolVersion),
		referenceGasPrice: stringOrNull(epoch.referenceGasPrice),
		totalStake: stringOrNull(system?.validators?.totalStake),
		storageFundReinvestment: null,
		storageCharge: null,
		storageRebate: null,
		storageFundBalance: stringOrNull(system?.storageFund?.nonRefundableBalance),
		stakeSubsidyAmount: null,
		totalGasFees: null,
		totalStakeRewardsDistributed: null,
		leftoverStorageFundInflow: null,
	} : null;
	return {
		epoch: String(epoch.epoch ?? system?.epoch ?? ""),
		validators: validators.map((validator: any) => mapGrpcValidator(validator)),
		epochTotalTransactions: null,
		firstCheckpointId: stringOrNull(epoch.firstCheckpoint),
		epochStartTimestamp: timestampMs(epoch.start) ?? stringOrNull(system?.epochStartTimestampMs),
		endOfEpochInfo: end,
		referenceGasPrice: epoch.referenceGasPrice === undefined ? null : Number(epoch.referenceGasPrice),
	};
}

export function mapGrpcSystemState(epoch: any): any {
	const system = epoch.systemState;
	if (!system) throw new Error("System state not found in response");
	const validators = system.validators ?? {};
	const mapTable = (table: any) => table ? { id: table.id ?? null, size: stringOrNull(table.size) } : null;
	return {
		activeValidators: (validators.activeValidators ?? []).map(mapGrpcValidator),
		atRiskValidators: Object.entries(validators.atRiskValidators ?? {}).map(([address, epoch]) => [address, String(epoch)]),
		epoch: stringOrNull(system.epoch),
		epochDurationMs: stringOrNull(system.parameters?.epochDurationMs),
		epochStartTimestampMs: timestampMs(epoch.start) ?? stringOrNull(system.epochStartTimestampMs),
		inactivePoolsId: validators.inactiveValidators?.id ?? null,
		inactivePoolsSize: stringOrNull(validators.inactiveValidators?.size),
		maxValidatorCount: stringOrNull(system.parameters?.maxValidatorCount),
		minValidatorJoiningStake: stringOrNull(system.parameters?.minValidatorJoiningStake),
		pendingActiveValidatorsId: validators.pendingActiveValidators?.id ?? null,
		pendingActiveValidatorsSize: stringOrNull(validators.pendingActiveValidators?.size),
		pendingRemovals: (validators.pendingRemovals ?? []).map(String),
		protocolVersion: stringOrNull(system.protocolVersion),
		referenceGasPrice: stringOrNull(system.referenceGasPrice),
		safeMode: system.safeMode ?? false,
		safeModeComputationRewards: stringOrNull(system.safeModeComputationRewards),
		safeModeNonRefundableStorageFee: stringOrNull(system.safeModeNonRefundableStorageFee),
		safeModeStorageRebates: stringOrNull(system.safeModeStorageRebates),
		safeModeStorageRewards: stringOrNull(system.safeModeStorageRewards),
		stakeSubsidyBalance: stringOrNull(system.stakeSubsidy?.balance),
		stakeSubsidyCurrentDistributionAmount: stringOrNull(system.stakeSubsidy?.currentDistributionAmount),
		stakeSubsidyDecreaseRate: system.stakeSubsidy?.stakeSubsidyDecreaseRate ?? null,
		stakeSubsidyDistributionCounter: stringOrNull(system.stakeSubsidy?.distributionCounter),
		stakeSubsidyPeriodLength: stringOrNull(system.stakeSubsidy?.stakeSubsidyPeriodLength),
		stakeSubsidyStartEpoch: stringOrNull(system.parameters?.stakeSubsidyStartEpoch),
		stakingPoolMappingsId: validators.stakingPoolMappings?.id ?? null,
		stakingPoolMappingsSize: stringOrNull(validators.stakingPoolMappings?.size),
		storageFundNonRefundableBalance: stringOrNull(system.storageFund?.nonRefundableBalance),
		storageFundTotalObjectStorageRebates: stringOrNull(system.storageFund?.totalObjectStorageRebates),
		systemStateVersion: stringOrNull(system.version),
		totalStake: stringOrNull(validators.totalStake),
		validatorCandidatesId: mapTable(validators.validatorCandidates)?.id ?? null,
		validatorCandidatesSize: mapTable(validators.validatorCandidates)?.size ?? null,
		validatorLowStakeGracePeriod: stringOrNull(system.parameters?.validatorLowStakeGracePeriod),
		validatorLowStakeThreshold: stringOrNull(system.parameters?.validatorLowStakeThreshold),
		validatorReportRecords: system.validatorReportRecords ?? [],
		validatorVeryLowStakeThreshold: stringOrNull(system.parameters?.validatorVeryLowStakeThreshold),
	};
}
