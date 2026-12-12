// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { useExplorerQuery } from "~/rpc/explorer-client";
import { ArrowRight12 } from "rtd-apps-icons";
import { Text } from "@linku/ui";
import { useMemo, useState } from "react";

import { genTableDataFromCheckpointsData } from "./utils";
import { useGetCheckpoints } from "~/hooks/useGetCheckpoints";
import { useI18n } from "~/i18n";
import { Link } from "~/ui/Link";
import { Pagination, useCursorPagination } from "~/ui/Pagination";
import { PlaceholderTable } from "~/ui/PlaceholderTable";
import { TableCard } from "~/ui/TableCard";
import { numberSuffix } from "~/utils/numberUtil";

const DEFAULT_CHECKPOINTS_LIMIT = 20;

type Props = {
	disablePagination?: boolean;
	refetchInterval?: number;
	initialLimit?: number;
	startCheckpoint?: string;
	endCheckpoint?: string;
};

export function CheckpointsTable({
	disablePagination,
	initialLimit = DEFAULT_CHECKPOINTS_LIMIT,
	startCheckpoint,
	endCheckpoint,
}: Props) {
	const [limit, setLimit] = useState(initialLimit);
	const { t } = useI18n();

	const countQuery = useExplorerQuery("getLatestCheckpointSequenceNumber");

	const checkpoints = useGetCheckpoints(limit, { startCheckpoint, endCheckpoint });

	const { data, isFetching, pagination, isPending, isError } = useCursorPagination(checkpoints);

	const count = useMemo(() => {
		if (!startCheckpoint) return countQuery.data ? Number(countQuery.data) + 1 : null;
		const upper = endCheckpoint ?? countQuery.data;
		if (!upper) return null;
		const total = BigInt(upper) - BigInt(startCheckpoint) + 1n;
		return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) : null;
	}, [countQuery.data, startCheckpoint, endCheckpoint]);

	const cardData = data ? genTableDataFromCheckpointsData(data, t) : undefined;

	return (
		<div className="flex flex-col space-y-3 text-left xl:pr-10">
			{isError && (
				<div className="pt-2 font-sans font-semibold text-issue-dark">
					{t("Failed to load Checkpoints")}
				</div>
			)}
			{isPending || isFetching || !cardData ? (
				<PlaceholderTable
					rowCount={Number(limit)}
					rowHeight="16px"
					colHeadings={[
						t("Digest"),
						t("Sequence Number"),
						t("Time"),
						t("Transaction Block Count"),
					]}
					colWidths={["100px", "120px", "204px", "90px", "38px"]}
				/>
			) : (
				<div>
					<TableCard data={cardData.data} columns={cardData.columns} />
				</div>
			)}

			<div className="flex justify-between">
				{!disablePagination ? (
					<Pagination {...pagination} />
				) : (
					<Link
						to="/recent?tab=checkpoints"
						after={<ArrowRight12 className="h-3 w-3 -rotate-45" />}
					>
						{t("View all")}
					</Link>
				)}

				<div className="flex items-center space-x-3">
					<Text variant="body/medium" color="steel-dark">
						{count ? numberSuffix(Number(count)) : "-"}
						{` ${t("Total")}`}
					</Text>
					{!disablePagination && (
						<select
							className="form-select rounded-md border border-gray-45 px-3 py-2 pr-8 text-bodySmall font-medium leading-[1.2] text-steel-dark shadow-button"
							value={limit}
							onChange={(e) => {
								setLimit(Number(e.target.value));
								pagination.onFirst();
							}}
						>
							<option value={20}>{t("20 Per Page")}</option>
							<option value={40}>{t("40 Per Page")}</option>
							<option value={60}>{t("60 Per Page")}</option>
						</select>
					)}
				</div>
			</div>
		</div>
	);
}
