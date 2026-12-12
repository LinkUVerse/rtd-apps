// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import {
	CoinFormat,
	type TransactionSummary,
	useFormatCoin,
	useResolveRtdNSName,
} from "rtd-apps-core";
import { RTD_TYPE_ARG } from "rtd-typescript/utils";
import { Heading, Text } from "@linku/ui";

import { useI18n } from "~/i18n";
import { CopyToClipboard } from "~/ui/CopyToClipboard";
import { DescriptionItem } from "~/ui/DescriptionList";
import { Divider } from "~/ui/Divider";
import { AddressLink, ObjectLink } from "~/ui/InternalLink";
import { CollapsibleCard } from "~/ui/collapsible/CollapsibleCard";
import { CollapsibleSection } from "~/ui/collapsible/CollapsibleSection";

type GasProps = {
	amount?: bigint | number | string;
};

function GasAmount({ amount }: GasProps) {
	const [formattedAmount, symbol] = useFormatCoin(amount, RTD_TYPE_ARG, CoinFormat.FULL);

	if (amount === null || amount === undefined || amount === "") {
		return null;
	}

	return (
		<div className="flex flex-wrap gap-1">
			<div className="flex flex-wrap items-center gap-1">
				<Text variant="pBody/medium" color="steel-darker">
					{formattedAmount}
				</Text>
				<Text variant="subtitleSmall/medium" color="steel-darker">
					{symbol}
				</Text>
			</div>

			<div className="flex flex-wrap items-center text-body font-medium text-steel">
				({BigInt(amount)?.toLocaleString()}
				<div className="ml-0.5 text-subtitleSmall font-medium text-steel">MIST</div>)
			</div>
		</div>
	);
}

function TotalGasAmount({ amount }: GasProps) {
	const [formattedAmount, symbol] = useFormatCoin(amount, RTD_TYPE_ARG, CoinFormat.FULL);

	if (amount === null || amount === undefined || amount === "") {
		return null;
	}

	return (
		<div className="flex flex-col gap-2">
			<div className="flex items-center gap-0.5">
				<Heading variant="heading3/semibold" color="steel-darker">
					{formattedAmount}
				</Heading>
				<Text variant="body/medium" color="steel-dark">
					{symbol}
				</Text>
			</div>

			<div className="flex items-center gap-0.5">
				<Heading variant="heading6/medium" color="steel">
					{BigInt(amount)?.toLocaleString()}
				</Heading>
				<Text variant="body/medium" color="steel">
					MIST
				</Text>
			</div>
		</div>
	);
}

function GasPaymentLinks({ objectIds }: { objectIds: string[] }) {
	return (
		<div className="flex max-h-20 min-h-[20px] flex-wrap items-center gap-x-4 gap-y-2 overflow-y-auto">
			{objectIds.map((objectId, index) => (
				<div key={index} className="flex items-center gap-x-1.5">
					<ObjectLink objectId={objectId} />
					<CopyToClipboard size="sm" copyText={objectId} />
				</div>
			))}
		</div>
	);
}

type GasBreakdownProps = {
	summary?: TransactionSummary | null;
};

export function GasBreakdown({ summary }: GasBreakdownProps) {
	const { t } = useI18n();
	const gasData = summary?.gas;
	const { data: rtdnsDomainName } = useResolveRtdNSName(gasData?.owner);

	if (!gasData) {
		return null;
	}

	const gasPayment = gasData.payment;
	const gasUsed = gasData.gasUsed;
	const gasPrice = gasData.price;
	const gasBudget = gasData.budget;
	const totalGas = gasData.totalGas;
	const owner = gasData.owner;
	const isSponsored = gasData.isSponsored;

	return (
		<CollapsibleCard
			collapsible
			title={
				<div className="flex flex-col gap-2">
					<Heading variant="heading4/semibold" color="steel-darker">
						{t("Gas & Storage Fee")}
					</Heading>
					<TotalGasAmount amount={totalGas} />
				</div>
			}
		>
			<CollapsibleSection>
				{isSponsored && owner && (
					<div className="mb-4 flex items-center gap-2 rounded-xl bg-rtd/10 px-3 py-2">
						<Text variant="pBody/medium" color="steel-darker">
							{t("Paid by")}
						</Text>
						<AddressLink label={rtdnsDomainName || undefined} address={owner} />
					</div>
				)}

				<div className="flex flex-col gap-3">
					<Divider />

					{gasPayment?.length ? (
						<div className="flex flex-col gap-2 md:flex-row md:gap-10">
							<div className="w-full flex-shrink-0 md:w-40">
								<Text variant="pBody/semibold" color="steel-darker">
									{t("Gas Payment")}
								</Text>
							</div>
							<GasPaymentLinks objectIds={gasPayment.map((gas) => gas.objectId)} />
						</div>
					) : null}

					{gasBudget !== "" && gasBudget !== null && gasBudget !== undefined && (
						<DescriptionItem align="start" title={<Text variant="pBody/semibold">{t("Gas Budget")}</Text>}>
							<GasAmount amount={BigInt(gasBudget)} />
						</DescriptionItem>
					)}
				</div>

				<div className="mt-4 flex flex-col gap-3">
					<Divider />

					<DescriptionItem
						align="start"
						title={<Text variant="pBody/semibold">{t("Computation Fee")}</Text>}
					>
						<GasAmount amount={Number(gasUsed?.computationCost)} />
					</DescriptionItem>

					<DescriptionItem align="start" title={<Text variant="pBody/semibold">{t("Storage Fee")}</Text>}>
						<GasAmount amount={Number(gasUsed?.storageCost)} />
					</DescriptionItem>

					<DescriptionItem
						align="start"
						title={<Text variant="pBody/semibold">{t("Storage Rebate")}</Text>}
					>
						<div className="-ml-1.5 min-w-0 flex-1 leading-none">
							<GasAmount amount={-Number(gasUsed?.storageRebate)} />
						</div>
					</DescriptionItem>
				</div>

				{gasPrice !== "" && gasPrice !== null && gasPrice !== undefined && (
					<div className="mt-6 flex flex-col gap-6">
						<Divider />

						<DescriptionItem align="start" title={<Text variant="pBody/semibold">{t("Gas Price")}</Text>}>
							<GasAmount amount={BigInt(gasPrice)} />
						</DescriptionItem>
					</div>
				)}
			</CollapsibleSection>
		</CollapsibleCard>
	);
}
