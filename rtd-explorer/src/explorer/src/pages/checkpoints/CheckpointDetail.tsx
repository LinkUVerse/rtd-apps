// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { useExplorerClient } from "~/rpc/explorer-client";
import { CheckpointUnavailableError } from "~/rpc/grpc-utils";
import type { Checkpoint } from "~/types/explorerViewModels";
import { Text, LoadingIndicator } from "@linku/ui";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";

import { CheckpointTransactionBlocks } from "./CheckpointTransactionBlocks";
import { PageLayout } from "~/components/Layout/PageLayout";
import { RtdAmount } from "~/components/Table/RtdAmount";
import { Banner } from "~/ui/Banner";
import { DescriptionList, DescriptionItem } from "~/ui/DescriptionList";
import { EpochLink } from "~/ui/InternalLink";
import { useI18n } from "~/i18n";
import { PageHeader } from "~/ui/PageHeader";
import { TabHeader, Tabs, TabsContent, TabsList, TabsTrigger } from "~/ui/Tabs";

export function CheckpointData({ data }: { data: Checkpoint }) {
	const { t } = useI18n();
	const timestamp = data.timestampMs === null ? null : new Date(Number(data.timestampMs));
	const signature = data.validatorSignature;

	return (
		<div className="flex flex-col space-y-12">
			<PageHeader title={data.digest ?? data.sequenceNumber ?? t("Checkpoint")} type="Checkpoint" />
			{data.availability === "unavailable" && (
				<Banner variant="warning" fullWidth>{t("Checkpoint summary is unavailable")}</Banner>
			)}
			<div className="space-y-8">
				<Tabs size="lg" defaultValue="details">
					<TabsList>
						<TabsTrigger value="details">{t("Details")}</TabsTrigger>
						<TabsTrigger value="signatures">{t("Signatures")}</TabsTrigger>
					</TabsList>
					<TabsContent value="details">
						<DescriptionList>
							<DescriptionItem title={t("Checkpoint Sequence No.")}>
								<Text variant="pBody/medium" color="steel-darker">{data.sequenceNumber ?? "--"}</Text>
							</DescriptionItem>
							<DescriptionItem title={t("Epoch")}>
								{data.epoch ? <EpochLink epoch={data.epoch} /> : <Text variant="pBody/medium">--</Text>}
							</DescriptionItem>
							<DescriptionItem title={t("Checkpoint Timestamp")}>
								<Text variant="pBody/medium" color="steel-darker">
									{timestamp && Number.isFinite(timestamp.getTime())
										? timestamp.toLocaleString(undefined, {
											month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC", timeZoneName: "short",
										})
										: "--"}
								</Text>
							</DescriptionItem>
						</DescriptionList>
					</TabsContent>
					<TabsContent value="signatures">
						<DescriptionList>
							<DescriptionItem title={t("Signature Epoch")}>
								<Text variant="pBody/medium" color="steel-darker">{signature?.epoch ?? "--"}</Text>
							</DescriptionItem>
							<DescriptionItem title={t("Signature")}>
								<Text variant="pBody/medium" color="steel-darker"><span className="break-all">{signature?.signature ?? "--"}</span></Text>
							</DescriptionItem>
							<DescriptionItem title={t("Signers Map")}>
								<Text variant="pBody/medium" color="steel-darker"><span className="break-all">{signature?.signersMap ?? "--"}</span></Text>
							</DescriptionItem>
						</DescriptionList>
					</TabsContent>
				</Tabs>

				<TabHeader title={t("Gas & Storage Fees")}>
					<DescriptionList>
						<DescriptionItem title={t("Computation Fee")}><RtdAmount full amount={data.epochRollingGasCostSummary?.computationCost} /></DescriptionItem>
						<DescriptionItem title={t("Storage Fee")}><RtdAmount full amount={data.epochRollingGasCostSummary?.storageCost} /></DescriptionItem>
						<DescriptionItem title={t("Storage Rebate")}><RtdAmount full amount={data.epochRollingGasCostSummary?.storageRebate} /></DescriptionItem>
					</DescriptionList>
				</TabHeader>

				<TabHeader title={t("Checkpoint Transaction Blocks")}>
					<div className="mt-4">
						{data.sequenceNumber
							? <CheckpointTransactionBlocks id={data.sequenceNumber} />
							: <Banner variant="warning" fullWidth>{t("Checkpoint transactions are unavailable")}</Banner>}
					</div>
				</TabHeader>
			</div>
		</div>
	);
}

export default function CheckpointDetail() {
	const { id } = useParams<{ id: string }>();
	const { t } = useI18n();
	const checkpointId = id ?? "";
	const client = useExplorerClient();
	const { data, error, isError, isPending } = useQuery({
		queryKey: ["checkpoints", checkpointId],
		queryFn: () => client.getCheckpoint({ id: checkpointId }),
	});
	const reason = error instanceof CheckpointUnavailableError ? error.reason : null;

	return (
		<PageLayout
			content={
				isError ? (
					<Banner variant="error" fullWidth>
						{reason === "pruned"
							? t("Checkpoint data has been pruned from the archive")
							: t("Checkpoint data is unavailable")}
					</Banner>
				) : isPending ? (
					<LoadingIndicator />
				) : !data ? (
					<Banner variant="warning" fullWidth>{t("Checkpoint not found")}</Banner>
				) : (
					<CheckpointData data={data} />
				)
			}
		/>
	);
}
