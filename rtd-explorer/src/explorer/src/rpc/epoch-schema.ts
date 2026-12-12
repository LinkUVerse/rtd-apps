// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

// RTD crates/rtd-json-rpc-types/src/rtd_extended.rs; these APIs are RTD extensions.
const u64 = z
  .string()
  .regex(/^(0|[1-9][0-9]*)$/)
  .refine(
    (value) =>
      /^(0|[1-9][0-9]*)$/.test(value) && BigInt(value) <= 18446744073709551615n,
  );
export const epochValidatorSchema = z
  .object({
    name: z.string(),
    imageUrl: z.string(),
    rtdAddress: z.string(),
    stakingPoolRtdBalance: u64.nullable(),
    nextEpochGasPrice: u64.nullable(),
    commissionRate: u64.nullable(),
    votingPower: u64.nullable(),
  })
  .passthrough();
const end = z
  .object({
    lastCheckpointId: u64.nullable(),
    epochEndTimestamp: u64.nullable(),
    protocolVersion: u64.nullable(),
    referenceGasPrice: u64.nullable(),
    totalStake: u64.nullable(),
    storageFundReinvestment: u64.nullable(),
    storageCharge: u64.nullable(),
    storageRebate: u64.nullable(),
    storageFundBalance: u64.nullable(),
    stakeSubsidyAmount: u64.nullable(),
    totalGasFees: u64.nullable(),
    totalStakeRewardsDistributed: u64.nullable(),
    leftoverStorageFundInflow: u64.nullable(),
  })
  .passthrough();
export const epochSchema = z
  .object({
    epoch: u64,
    validators: z.array(epochValidatorSchema),
    epochTotalTransactions: u64.nullable(),
    firstCheckpointId: u64.nullable(),
    epochStartTimestamp: u64.nullable(),
    endOfEpochInfo: end.nullable(),
    referenceGasPrice: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .nullable(),
  })
  .passthrough();
export const epochPageSchema = z
  .object({
    data: z.array(epochSchema),
    nextCursor: z.string().nullable(),
    hasNextPage: z.boolean(),
  })
  .refine(
    (page) =>
      !page.hasNextPage || (page.data.length > 0 && page.nextCursor !== null),
    { message: "Next epoch page requires nonempty data and a cursor" },
  );
export type ExplorerEpochInfo = z.infer<typeof epochSchema>;
export type ExplorerEpochPage = z.infer<typeof epochPageSchema>;
export type ExplorerEndOfEpochInfo = z.infer<typeof end>;

export const epochRequestSchema = z.object({
  cursor: z.string().nullable().default(null),
  limit: z
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .nullable()
    .default(null),
  descendingOrder: z.boolean().default(false),
});
