// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { ArrowUpRight12 } from "rtd-apps-icons";
import type { RtdValidatorSummary } from "~/types/explorerViewModels";
import { Heading, Text } from "@linku/ui";
import clsx from "clsx";
import { useState } from "react";

import { CopyToClipboard } from "~/ui/CopyToClipboard";
import { Card } from "~/ui/Card";
import { DescriptionList, DescriptionItem } from "~/ui/DescriptionList";
import { AddressLink } from "~/ui/InternalLink";
import { useI18n } from "~/i18n";

type ValidatorMetaProps = {
	validatorData: RtdValidatorSummary;
	isAtRisk?: boolean;
};

function ValidatorAvatar({ name, src }: { name: string; src?: string }) {
	const [failed, setFailed] = useState(false);
	const initial = name.trim().charAt(0).toUpperCase() || "V";

	return (
		<div className="relative shrink-0">
			<div
				aria-hidden="true"
				className="absolute -inset-2 rounded-[1.75rem] bg-gradient-to-br from-rtd/30 via-rtd-light/10 to-transparent blur-xl"
			/>
			<div
				role="img"
				aria-label={name}
				className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-gray-90 via-rtd-dark to-black text-2xl font-semibold text-white shadow-lg ring-1 ring-white/30 sm:h-20 sm:w-20 sm:text-3xl"
			>
				{src && !failed ? (
					<img
						src={src}
						alt={name}
						className="h-full w-full object-cover"
						onError={() => setFailed(true)}
					/>
				) : (
					<span aria-hidden="true">{initial}</span>
				)}
			</div>
		</div>
	);
}

export function ValidatorMeta({ validatorData, isAtRisk = false }: ValidatorMetaProps) {
	const { t } = useI18n();
	const validatorPublicKey = validatorData.protocolPubkeyBytes;
	const validatorName = validatorData.name;
	const logo = validatorData.imageUrl;
	const description = validatorData.description;
	const projectUrl = validatorData.projectUrl;

	return (
		<Card spacing="lg" rounded="2xl" bg="white/80" className="relative">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-gradient-to-br from-rtd/10 via-rtd-light/5 to-transparent blur-3xl"
			/>
			<div className="relative flex flex-col gap-6 lg:flex-row lg:items-start">
				<div className="flex min-w-0 flex-1 items-center gap-5 lg:max-w-[38%]">
					<ValidatorAvatar name={validatorName} src={logo} />
					<div className="min-w-0">
						<div className="flex flex-wrap items-center gap-2">
							<Text variant="caption/semibold" color="steel">
								{t("Validator")}
							</Text>
							<span
								className={clsx(
									"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-semibold",
									isAtRisk ? "bg-issue/10 text-issue" : "bg-success-light text-success-dark",
								)}
							>
								<span
									aria-hidden="true"
									className={clsx("h-1.5 w-1.5 rounded-full", isAtRisk ? "bg-issue" : "bg-success-dark")}
								/>
								{isAtRisk ? t("At Risk") : t("Active")}
							</span>
						</div>
						<Heading as="h1" variant="heading2/bold" color="gray-90">
							{validatorName}
						</Heading>
						{projectUrl && (
							<a
								href={projectUrl}
								target="_blank"
								rel="noreferrer noopener"
								className="mt-2 inline-flex max-w-full items-center gap-1.5 break-all text-body font-medium text-rtd-dark no-underline"
							>
								{projectUrl.replace(/\/$/, "")}
								<ArrowUpRight12 className="shrink-0 text-steel" />
							</a>
						)}
					</div>
				</div>

				<div className="hidden w-px self-stretch bg-gradient-to-b from-transparent via-line to-transparent lg:block" />

				<div className="min-w-0 flex-[2]">
					<DescriptionList className="mt-0 gap-4">
						<DescriptionItem title={t("Description")} align="start">
							<Text variant="pBody/medium" color="gray-90">
								{description || "--"}
							</Text>
						</DescriptionItem>
						<DescriptionItem title={t("Location")} align="start">
							<Text variant="pBody/medium" color="gray-90">
								--
							</Text>
						</DescriptionItem>
						<DescriptionItem title={t("Address")} align="start">
							<div className="flex min-w-0 items-start gap-1">
								<AddressLink address={validatorData.rtdAddress} noTruncate />
								<CopyToClipboard size="md" color="steel" copyText={validatorData.rtdAddress} />
							</div>
						</DescriptionItem>
						<DescriptionItem title={t("Pool ID")} align="start">
							<div className="flex min-w-0 items-start gap-1 break-all">
								<Text variant="pBody/medium" color="steel-darker">
									{validatorData.stakingPoolId}
								</Text>
								<CopyToClipboard size="md" color="steel" copyText={validatorData.stakingPoolId} />
							</div>
						</DescriptionItem>
						<DescriptionItem title={t("Public Key")} align="start">
							<div className="flex min-w-0 items-start gap-1">
								<div className="min-w-0 truncate" title={validatorPublicKey}>
									<Text variant="pBody/medium" color="steel-darker" truncate>
										{validatorPublicKey}
									</Text>
								</div>
								<CopyToClipboard size="md" color="steel" copyText={validatorPublicKey} />
							</div>
						</DescriptionItem>
					</DescriptionList>
				</div>
			</div>
		</Card>
	);
}
