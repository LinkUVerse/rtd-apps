// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { format } from "date-fns";
import { Text } from "@linku/ui";

import { useDateLocale, useI18n } from "~/i18n";
import { CollapsibleCard } from "~/ui/collapsible/CollapsibleCard";
import { CollapsibleSection } from "~/ui/collapsible/CollapsibleSection";
import { DescriptionItem, DescriptionList } from "~/ui/DescriptionList";

const FIELD_LABELS: Record<string, string> = {
	epoch: "Epoch",
	round: "Round",
	commitTimestamp: "Consensus Commit Time",
	consensusCommitDigest: "Consensus Commit Digest",
	subDagIndex: "Sub DAG Index",
	consensusDeterminedVersionAssignments: "Version Assignments",
	additionalStateDigest: "Additional State Digest",
	newActiveJwks: "Active JWKs",
	authenticatorObjectInitialSharedVersion: "Authenticator Object Version",
	randomnessRound: "Randomness Round",
	randomBytes: "Random Bytes",
	transactions: "System Operations",
	objects: "Genesis Objects",
};

function isEmpty(value: unknown): boolean {
	return value === null
		|| value === undefined
		|| value === ""
		|| (Array.isArray(value) && value.length === 0)
		|| (typeof value === "object" && Object.keys(value).length === 0);
}

function SystemTransactionValue({ name, value }: { name: string; value: unknown }) {
	const { t } = useI18n();
	const dateLocale = useDateLocale();

	if (isEmpty(value)) return <Text variant="pBody/medium" color="steel">{t("none")}</Text>;
	if (name === "commitTimestamp") {
		return <Text variant="pBody/medium" color="steel-darker">{format(Number(value), "PPpp", { locale: dateLocale })}</Text>;
	}
	if (typeof value === "object") {
		return (
			<pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-gray-40 p-3 text-bodySmall text-steel-darker">
				{JSON.stringify(value, null, 2)}
			</pre>
		);
	}
	return <Text variant="pBody/medium" color="steel-darker">{String(value)}</Text>;
}

export function SystemTransactionCard({ transaction }: { transaction: Record<string, any> }) {
	const { t } = useI18n();
	const { kind, payload, ...details } = transaction;
	const entries = Object.entries(payload ?? details).filter(([, value]) => value !== undefined);

	return (
		<CollapsibleCard title={t("System Transaction")} size="sm">
			<CollapsibleSection>
				<DescriptionList>
					<DescriptionItem title={t("Type")} align="start">
						<Text variant="pBody/medium" color="steel-darker">{kind}</Text>
					</DescriptionItem>
					{entries.map(([name, value]) => (
						<DescriptionItem key={name} title={t(FIELD_LABELS[name] ?? name)} align="start">
							<SystemTransactionValue name={name} value={value} />
						</DescriptionItem>
					))}
				</DescriptionList>
			</CollapsibleSection>
		</CollapsibleCard>
	);
}
