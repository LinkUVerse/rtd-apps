// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { useExplorerClientContext } from "~/rpc/explorer-client";
import type { CheckpointPage } from "~/types/explorerViewModels";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";

export const DEFAULT_CHECKPOINTS_LIMIT = 20;

export type CheckpointBounds = {
	startCheckpoint?: string;
	endCheckpoint?: string;
};

export function useGetCheckpoints(
	limit = DEFAULT_CHECKPOINTS_LIMIT,
	bounds: CheckpointBounds = {},
) {
	const { client, network } = useExplorerClientContext();

	return useInfiniteQuery<CheckpointPage>({
		queryKey: ["get-checkpoints", network, limit, bounds],
		queryFn: async ({ pageParam, signal }) => {
			const cursor = pageParam as string | null;
			const page = await client.getCheckpoints({
				...bounds,
				descendingOrder: true,
				signal,
				cursor,
				limit,
			});
			if (page.hasNextPage && page.nextCursor === cursor) {
				throw new Error("Checkpoint cursor did not advance");
			}
			return page;
		},
		initialPageParam: null as string | null,
		getNextPageParam: ({ hasNextPage, nextCursor }) => (hasNextPage ? nextCursor : null),
		staleTime: 10 * 1000,
		gcTime: 24 * 60 * 60 * 1000,
		retry: 2,
		placeholderData: keepPreviousData,
	});
}
