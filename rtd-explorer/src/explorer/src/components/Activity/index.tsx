// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

// import { Filter16 } from 'rtd-apps-icons';
import { Heading, Text } from "@linku/ui";
import { useState } from "react";

import { EpochsActivityTable } from "./EpochsActivityTable";
import { TransactionsActivityTable } from "./TransactionsActivityTable";
import { CheckpointsTable } from "../checkpoints/CheckpointsTable";
// import { useNetwork } from '~/context';
// import { DropdownMenu, DropdownMenuCheckboxItem } from '~/ui/DropdownMenu';
import { useI18n } from "~/i18n";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/ui/Tabs";
import { Card } from "~/ui/Card";
// import { Network } from '~/utils/api/DefaultRpcClient';

const VALID_TABS = ["transactions", "epochs", "checkpoints"];
const TAB_LABELS: Record<string, string> = {
	transactions: "Transaction Blocks",
	epochs: "Epochs",
	checkpoints: "Checkpoints",
};

type Props = {
	initialTab?: string | null;
	initialLimit: number;
	disablePagination?: boolean;
	activeTab?: string | null;
	onTabChange?: (tab: string) => void;
};

export function Activity({ initialTab, initialLimit, disablePagination, activeTab: controlledTab, onTabChange }: Props) {
	const { t } = useI18n();

	const [localTab, setLocalTab] = useState(() =>
		initialTab && VALID_TABS.includes(initialTab) ? initialTab : "transactions",
	);
	const activeTab = controlledTab && VALID_TABS.includes(controlledTab) ? controlledTab : localTab;
	const activeTabLabel = t(TAB_LABELS[activeTab] ?? TAB_LABELS.transactions);

	const handleTabChange = (tab: string) => {
		setLocalTab(tab);
		onTabChange?.(tab);
	};

	const refetchInterval = undefined;
	// TODO remove network check when querying transactions with TransactionKind filter is fixed on devnet and testnet
	/*const [network] = useNetwork();
	const isTransactionKindFilterEnabled = Network.MAINNET === network || Network.LOCAL === network;
	const [showSystemTransactions, setShowSystemTransaction] = useState(
		!isTransactionKindFilterEnabled,
	);
	useEffect(() => {
		if (!isTransactionKindFilterEnabled) {
			setShowSystemTransaction(true);
		}
	}, [isTransactionKindFilterEnabled]);*/

	return (
		<div>
			<Tabs size="md" value={activeTab} onValueChange={handleTabChange}>
				<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					{!disablePagination && (
						<Heading as="h1" variant="heading3/semibold" color="steel-darker">
							{activeTabLabel}
						</Heading>
					)}
					<TabsList className="max-w-full gap-1 overflow-x-auto rounded-xl border-0 bg-white/70 p-1 shadow-sm">
						<TabsTrigger
							value="transactions"
							className="-mb-0 rounded-lg border-0 px-4 py-2 data-[state=active]:border-0 data-[state=active]:bg-rtd-lightest data-[state=active]:text-rtd-dark"
						>
							<Text variant="body/semibold">{t("Transaction Blocks")}</Text>
						</TabsTrigger>
						<TabsTrigger
							value="epochs"
							className="-mb-0 rounded-lg border-0 px-4 py-2 data-[state=active]:border-0 data-[state=active]:bg-rtd-lightest data-[state=active]:text-rtd-dark"
						>
							<Text variant="body/semibold">{t("Epochs")}</Text>
						</TabsTrigger>
						<TabsTrigger
							value="checkpoints"
							className="-mb-0 rounded-lg border-0 px-4 py-2 data-[state=active]:border-0 data-[state=active]:bg-rtd-lightest data-[state=active]:text-rtd-dark"
						>
							<Text variant="body/semibold">{t("Checkpoints")}</Text>
						</TabsTrigger>
					</TabsList>
				</div>
				<TabsContent value="transactions" noGap>
					<Card spacing="none" rounded="2xl" bg="white/80" className="px-2 pb-3 pt-1 sm:px-4 sm:pb-4">
						<TransactionsActivityTable
							refetchInterval={refetchInterval}
							initialLimit={initialLimit}
							disablePagination={disablePagination}
							transactionKindFilter={undefined}
						/>
					</Card>
				</TabsContent>
				<TabsContent value="epochs" noGap>
					<Card spacing="none" rounded="2xl" bg="white/80" className="px-2 pb-3 pt-1 sm:px-4 sm:pb-4">
						<EpochsActivityTable
							refetchInterval={refetchInterval}
							initialLimit={initialLimit}
							disablePagination={disablePagination}
						/>
					</Card>
				</TabsContent>
				<TabsContent value="checkpoints" noGap>
					<Card spacing="none" rounded="2xl" bg="white/80" className="px-2 pb-3 pt-1 sm:px-4 sm:pb-4">
						<CheckpointsTable
							refetchInterval={refetchInterval}
							initialLimit={initialLimit}
							disablePagination={disablePagination}
						/>
					</Card>
				</TabsContent>
			</Tabs>
		</div>
	);
}
