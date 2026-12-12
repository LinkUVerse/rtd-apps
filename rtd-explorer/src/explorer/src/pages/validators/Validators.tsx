// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import {
	roundFloat,
	useGetValidatorsApy,
	type ApyByValidator,
	useGetValidatorsEvents,
	formatPercentageDisplay,
} from "rtd-apps-core";
import { useExplorerQuery } from "~/rpc/explorer-client";
import type { RtdEvent, RtdValidatorSummary } from "~/types/explorerViewModels";
import { Heading, Text } from "@linku/ui";
import { useMemo } from "react";

import { PageLayout } from "~/components/Layout/PageLayout";
import { ErrorBoundary } from "~/components/error-boundary/ErrorBoundary";
import { StakeColumn } from "~/components/top-validators-card/StakeColumn";
import { DelegationAmount } from "~/components/validator/DelegationAmount";
import { useI18n, type Translate } from "~/i18n";
import { Banner } from "~/ui/Banner";
import { Card } from "~/ui/Card";
import { ImageIcon } from "~/ui/ImageIcon";
import { Link } from "~/ui/Link";
import { PlaceholderTable } from "~/ui/PlaceholderTable";
import { Stats } from "~/ui/Stats";
import { TableCard } from "~/ui/TableCard";
import { TableHeader } from "~/ui/TableHeader";
import { Tooltip } from "~/ui/Tooltip";
import { getValidatorMoveEvent } from "~/utils/getValidatorMoveEvent";
import { VALIDATOR_LOW_STAKE_GRACE_PERIOD } from "~/utils/validatorConstants";

// const ValidatorMap = lazy(() => import('../../components/validator-map'));

const identity: Translate = (source) => source;

type ValidatorSummary = Pick<RtdValidatorSummary, "name" | "imageUrl" | "rtdAddress"> & {
	stakingPoolRtdBalance: string | null;
	nextEpochGasPrice: string | null;
	commissionRate: string | null;
	votingPower: string | null;
};

export function validatorsTableData(
	validators: ValidatorSummary[],
	atRiskValidators: [string, string][],
	validatorEvents: RtdEvent[],
	rollingAverageApys: ApyByValidator | null,
	t: Translate = identity,
) {
	return {
		data: [...validators]
			.sort(() => 0.5 - Math.random())
			.map((validator) => {
				const validatorName = validator.name;
				const totalStake = validator.stakingPoolRtdBalance;
				const img = validator.imageUrl;

				const event = getValidatorMoveEvent(validatorEvents, validator.rtdAddress) as {
					pool_staking_reward?: string;
				};

				const atRiskValidator = atRiskValidators.find(
					([address]) => address === validator.rtdAddress,
				);
				const isAtRisk = !!atRiskValidator;
				const lastReward = event?.pool_staking_reward ?? null;
				const { apy, isApyApproxZero } = rollingAverageApys?.[validator.rtdAddress] ?? {
					apy: null,
				};

				return {
					name: {
						name: validatorName,
						logo: validator.imageUrl,
					},
					stake: totalStake,
					apy: {
						apy,
						isApyApproxZero,
					},
					nextEpochGasPrice: validator.nextEpochGasPrice,
					commission: validator.commissionRate === null ? null : Number(validator.commissionRate) / 100,
					img: img,
					address: validator.rtdAddress,
					lastReward: lastReward ?? null,
					votingPower: validator.votingPower === null ? null : Number(validator.votingPower) / 100,
					atRisk: isAtRisk ? VALIDATOR_LOW_STAKE_GRACE_PERIOD - Number(atRiskValidator[1]) : null,
				};
			}),
		columns: [
			{
				header: "#",
				accessorKey: "number",
				cell: (props: any) => (
					<Text variant="bodySmall/medium" color="steel-dark">
						{Number(props.table.getSortedRowModel().flatRows.indexOf(props.row)) + 1}
					</Text>
				),
			},
			{
				header: t("Name"),
				accessorKey: "name",
				enableSorting: true,
				sortingFn: (a: any, b: any, colId: string) =>
					a.getValue(colId).name.localeCompare(b.getValue(colId).name, "en", {
						sensitivity: "base",
						numeric: true,
					}),
				cell: (props: any) => {
					const { name, logo } = props.getValue();
					return (
						<Link
							to={`/validator/${encodeURIComponent(props.row.original.address)}`}
						>
							<div className="flex items-center gap-2.5">
								<ImageIcon src={logo} size="sm" label={name} fallback={name} circle />
								<Text variant="bodySmall/medium" color="steel-darker">
									{name}
								</Text>
							</div>
						</Link>
					);
				},
			},
			{
				header: t("Stake"),
				accessorKey: "stake",
				enableSorting: true,
				cell: (props: any) => <StakeColumn stake={props.getValue()} />,
			},
			{
				header: t("Proposed Next Epoch Gas Price"),
				accessorKey: "nextEpochGasPrice",
				enableSorting: true,
				cell: (props: any) => <StakeColumn stake={props.getValue()} inMIST />,
			},
			{
				header: t("APY"),
				accessorKey: "apy",
				enableSorting: true,
				sortingFn: (a: any, b: any, colId: string) =>
					a.getValue(colId)?.apy < b.getValue(colId)?.apy ? -1 : 1,
				cell: (props: any) => {
					const { apy, isApyApproxZero } = props.getValue();
					return (
						<Text variant="bodySmall/medium" color="steel-darker">
							{formatPercentageDisplay(apy, "--", isApyApproxZero)}
						</Text>
					);
				},
			},
			{
				header: t("Commission"),
				accessorKey: "commission",
				enableSorting: true,
				cell: (props: any) => {
					const commissionRate = props.getValue();
					return (
						<Text variant="bodySmall/medium" color="steel-darker">
							{commissionRate === null ? "--" : `${commissionRate}%`}
						</Text>
					);
				},
			},
			{
				header: t("Last Epoch Rewards"),
				accessorKey: "lastReward",
				enableSorting: true,
				cell: (props: any) => {
					const lastReward = props.getValue();
					return lastReward !== null ? (
						<StakeColumn stake={Number(lastReward)} />
					) : (
						<Text variant="bodySmall/medium" color="steel-darker">
							--
						</Text>
					);
				},
			},
			{
				header: t("Voting Power"),
				accessorKey: "votingPower",
				enableSorting: true,
				cell: (props: any) => {
					const votingPower = props.getValue();
					return (
						<Text variant="bodySmall/medium" color="steel-darker">
							{votingPower === null ? "--" : `${votingPower}%`}
						</Text>
					);
				},
			},
			{
				header: t("Status"),
				accessorKey: "atRisk",
				cell: (props: any) => {
					const atRisk = props.getValue();
					const label = t("At Risk");
					return atRisk !== null ? (
						<Tooltip
							tip={t(
								"Staked RTD is below the minimum RTD stake threshold to remain a validator.",
							)}
						>
							<div className="flex cursor-pointer flex-nowrap items-center">
								<Text color="issue" variant="bodySmall/medium">
									{label}
								</Text>
								&nbsp;
								<Text uppercase variant="bodySmall/medium" color="steel-dark">
									{atRisk > 1
										? t("in {count} epochs", { count: atRisk })
										: t("next epoch")}
								</Text>
							</div>
						</Tooltip>
					) : (
						<Text variant="bodySmall/medium" color="steel-darker">
							{t("Active")}
						</Text>
					);
				},
			},
		],
	};
}

function ValidatorPageResult() {
	const { t } = useI18n();
	const { data, isPending, isSuccess, isError } = useExplorerQuery("getLatestRtdSystemState");

	const numberOfValidators = data?.activeValidators.length || 0;

	const {
		data: validatorEvents,
		isPending: validatorsEventsLoading,
		isError: validatorEventError,
	} = useGetValidatorsEvents({
		limit: numberOfValidators,
		order: "descending",
	});

	const { data: validatorsApy } = useGetValidatorsApy();

	const totalStaked = useMemo(() => {
		if (!data) return 0;
		const validators = data.activeValidators as any[];

		return validators.reduce((acc: number, cur: any) => acc + Number(cur.stakingPoolRtdBalance), 0);
	}, [data]);

	const averageAPY = useMemo(() => {
		if (!validatorsApy || Object.keys(validatorsApy)?.length === 0) return null;

		// if all validators have isApyApproxZero, return ~0
		if (Object.values(validatorsApy as Record<string, { apy: number; isApyApproxZero: boolean }>)?.every(({ isApyApproxZero }) => isApyApproxZero)) {
			return "~0";
		}

		// exclude validators with no apy
		const apys = Object.values(validatorsApy as Record<string, { apy: number; isApyApproxZero: boolean }>)?.filter((a) => a.apy > 0 && !a.isApyApproxZero);
		const averageAPY = apys?.reduce((acc: number, cur: any) => acc + cur.apy, 0);
		// in case of no apy, return 0
		return apys.length > 0 ? roundFloat(averageAPY / apys.length) : 0;
	}, [validatorsApy]);

	const lastEpochRewardOnAllValidators = useMemo(() => {
		if (!validatorEvents) return null;
		let totalRewards = 0;

		validatorEvents.forEach(({ parsedJson }: any) => {
			totalRewards += Number((parsedJson as { pool_staking_reward: string }).pool_staking_reward);
		});

		return totalRewards;
	}, [validatorEvents]);

	const validatorsTable = useMemo(() => {
		if (!data || !validatorEvents) return null;
		return validatorsTableData(
			data.activeValidators,
			data.atRiskValidators,
			validatorEvents,
			validatorsApy || null,
			t,
		);
	}, [data, validatorEvents, validatorsApy, t]);

	return (
		<PageLayout
			content={
				isError || validatorEventError ? (
					<Banner variant="error" fullWidth>
						{t("Validator data could not be loaded")}
					</Banner>
				) : (
					<>
						<div className="grid gap-5 md:grid-cols-1">
							<Card spacing="lg">
								<div className="flex w-full basis-full flex-col gap-8">
									<Heading as="div" variant="heading4/semibold" color="steel-darker">
										{t("Validators")}
									</Heading>

									<div className="flex flex-col gap-8 md:flex-row">
										<div className="flex flex-col gap-8">
											<Stats
												label={t("Last Epoch Rewards")}
												tooltip={t("The stake rewards collected during the last epoch.")}
												unavailable={lastEpochRewardOnAllValidators === null}
											>
												<DelegationAmount
													amount={
														typeof lastEpochRewardOnAllValidators === "number"
															? lastEpochRewardOnAllValidators
															: 0n
													}
													isStats
												/>
											</Stats>
										</div>
										<div className="flex flex-col gap-8">
											<Stats
												label={t("Total RTD Staked")}
												tooltip={t(
													"The total RTD staked on the network by validators and delegators to validate the network and earn rewards.",
												)}
												unavailable={totalStaked <= 0}
											>
												<DelegationAmount amount={totalStaked || 0n} isStats />
											</Stats>
											<Stats
												label={t("AVG APY")}
												tooltip={t(
													"The global average of annualized percentage yield of all participating validators.",
												)}
												unavailable={averageAPY === null}
											>
												{averageAPY}%
											</Stats>
										</div>
									</div>
								</div>
							</Card>

							{/*
							<ErrorBoundary>
								<Suspense fallback={null}>
									<ValidatorMap minHeight={230} />
								</Suspense>
							</ErrorBoundary>
							*/}
						</div>
						<div className="mt-8">
							<ErrorBoundary>
								<TableHeader>{t("All Validators")}</TableHeader>
								{(isPending || validatorsEventsLoading) && (
									<PlaceholderTable
										rowCount={20}
										rowHeight="13px"
										colHeadings={[t("Name"), t("Address"), t("Stake")]}
										colWidths={["220px", "220px", "220px"]}
									/>
								)}

								{isSuccess && validatorsTable?.data && (
									<TableCard
										data={validatorsTable.data}
										columns={validatorsTable.columns}
										sortTable
									/>
								)}
							</ErrorBoundary>
						</div>
					</>
				)
			}
		/>
	);
}

export { ValidatorPageResult };
