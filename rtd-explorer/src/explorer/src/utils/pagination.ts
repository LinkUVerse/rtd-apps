// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

export function getNextPageCursor(
	page: { hasNextPage: boolean; nextCursor?: string | null },
	previousCursor: unknown,
): string | null {
	if (!page.hasNextPage) return null;
	const cursor = page.nextCursor;
	if (!cursor) throw new Error("Next page is missing a cursor");
	if (cursor === previousCursor) throw new Error("Archive returned a repeated pagination cursor");
	return cursor;
}
