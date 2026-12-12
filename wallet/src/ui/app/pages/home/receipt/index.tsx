// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { ReceiptNotice } from "_components/receipt-card/ReceiptNotice";
import { DateCard } from "_app/shared/date-card";
import * as styles from "_components/receipt-card/Receipt.module.scss";
import Loading from "_components/loading";
import Overlay from "_components/overlay";
import { ReceiptCard } from "_src/ui/app/components/receipt-card";
import { useActiveAddress } from "_src/ui/app/hooks/useActiveAddress";
import { useUnlockedGuard } from "_src/ui/app/hooks/useUnlockedGuard";
import { useI18n } from "_src/ui/app/i18n";
import { useStoredTransactionReceipt } from "_src/ui/app/hooks/useStoredTransactionReceipt";
import { useReceiptIndexing } from "_src/ui/app/hooks/useReceiptIndexing";
import { useLocalActivityEntry } from "_src/ui/app/hooks/usePendingActivity";
import { ActivityStatusTag } from "_components/transactions-card/ActivityStatusTag";
import { ReceiptIdentifier } from "_components/receipt-card/ReceiptIdentifier";
import { ExplorerLinkType } from "_components/explorer-link/ExplorerLinkType";
import { GAS_SYMBOL } from "_src/ui/app/redux/slices/rtd-objects/Coin";
import type { LocalActivitySummary } from "_src/shared/rpc/activity-pending";
import { selectReceiptFacts } from "_src/shared/rpc/stored-receipt";
import { WalletLedgerReadError } from "_src/shared/rpc/ledger-reader";
import { useWalletTransactionDetails } from "rtd-apps-core/src/rpc/receipt-hooks";
import { useWalletRpc } from "rtd-apps-core/src/rpc/WalletRpcContext";
import { Check32 } from "rtd-apps-icons";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";

function ReceiptPage() {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const [showModal, setShowModal] = useState(true);
  const activeAddress = useActiveAddress();

  // get tx results from url params
  const transactionId = searchParams.get("txdigest");
  const fromParam = searchParams.get("from");
  const nativeCheckpoint = Number(searchParams.get("checkpoint"));
  const nativeTimestamp = Number(searchParams.get("timestamp"));
  const nativeStatus = searchParams.get("status");
  const nativeFacts =
    searchParams.get("native") === "1" &&
    Number.isSafeInteger(nativeCheckpoint) &&
    nativeCheckpoint >= 0 &&
    Number.isSafeInteger(nativeTimestamp) &&
    nativeTimestamp >= 0 &&
    (nativeStatus === "SUCCESS" || nativeStatus === "FAILURE");
  const rpc = useWalletRpc();
  const {
    data: details,
    isPending,
    isError,
    error,
    refetch,
  } = useWalletTransactionDetails(transactionId);
  // A system transaction has no programmable body, so there is nothing to
  // decode; saying "unreadable" and offering a refresh would mislead.
  const unsupported =
    error instanceof WalletLedgerReadError && error.reason === "unsupported";
  const nativeOnly = nativeFacts && !details;
  const stored = useStoredTransactionReceipt(transactionId);
  const facts = selectReceiptFacts(details, stored.data);
  const data = facts.transaction;
  const local = useLocalActivityEntry(activeAddress, transactionId);
  // Rich details already contain the receipt and balance effects. Only a
  // local-only terminal receipt needs an independent asset-coverage check.
  const indexingCheckpoint =
    !data && !isPending && !isError && !facts.conflict
      ? (facts.receipt?.checkpoint ?? null)
      : null;
  const indexing = useReceiptIndexing(transactionId, indexingCheckpoint);

  const navigate = useNavigate();
  // return to previous route or from param if available
  const closeReceipt = useCallback(() => {
    fromParam ? navigate(`/${fromParam}`) : navigate(-1);
  }, [fromParam, navigate]);

  const pageTitle = useMemo(() => {
    if (facts.confirmed !== undefined) {
      const executionStatus = facts.confirmed;

      // TODO: Infer out better name:
      return executionStatus ? t("receipt.transaction") : t("receipt.failed");
    }

    return t("receipt.transaction");
  }, [facts.confirmed, t]);

  const isGuardLoading = useUnlockedGuard();

  // A cold-opened receipt must keep its URL while the account query loads.
  if (!transactionId || (!activeAddress && !isGuardLoading)) {
    return <Navigate to="/transactions" replace={true} />;
  }

  return (
    <Loading
      loading={
        (isPending &&
          facts.confirmed === undefined &&
          (rpc.state === "configured" || rpc.state === "initializing")) ||
        isGuardLoading
      }
    >
      <Overlay
        showModal={showModal}
        setShowModal={setShowModal}
        title={pageTitle}
        className={styles.overlay}
        closeLabel={t("common.done")}
        closeOverlay={closeReceipt}
        closeIcon={
          <>
            <Check32
              fill="currentColor"
              className="w-5 h-5"
              aria-hidden="true"
            />
            <span>{t("common.done")}</span>
          </>
        }
      >
        <div className={styles.page}>
          <div data-testid="transaction-id" className={styles.transactionId}>
            <span className="mb-2 block text-xs font-semibold text-steel-dark">
              {t("receipt.transactionId")}
            </span>
            <ReceiptIdentifier
              value={transactionId}
              type="transaction"
              explorerLink={{
                type: ExplorerLinkType.transaction,
                transactionID: transactionId,
              }}
            />
          </div>
          {nativeOnly ? (
            <ReceiptNotice
              tone={nativeStatus === "SUCCESS" ? "success" : "issue"}
            >
              <div className="flex items-start justify-between gap-3">
                <p>
                  {nativeStatus === "SUCCESS"
                    ? t("receipt.success")
                    : t("receipt.failed")}
                </p>
                <ActivityStatusTag
                  status={
                    nativeStatus === "SUCCESS" ? "complete" : "confirming"
                  }
                />
              </div>
              <p>
                {t("receipt.confirmedCheckpoint", {
                  checkpoint: nativeCheckpoint,
                })}
              </p>
              <DateCard timestamp={nativeTimestamp} size="sm" />
            </ReceiptNotice>
          ) : unsupported ? (
            <ReceiptNotice>{t("receipt.detailsUnsupported")}</ReceiptNotice>
          ) : isError ||
            rpc.state === "unconfigured" ||
            rpc.state === "invalid" ? (
            <ReceiptNotice tone="warning">
              {t("receipt.detailsUnavailable")}
            </ReceiptNotice>
          ) : null}
          {facts.conflict && (
            <ReceiptNotice tone="issue">
              {t("receipt.factMismatch")}
            </ReceiptNotice>
          )}
          {!data &&
            !isPending &&
            !isError &&
            !facts.conflict &&
            facts.receipt?.checkpoint != null &&
            indexing.data === false && (
              <ReceiptNotice>{t("receipt.indexingPending")}</ReceiptNotice>
            )}
          {facts.receipt && !data && (
            <ReceiptNotice tone={facts.receipt.success ? "success" : "issue"}>
              <div className="flex items-start justify-between gap-3">
                <p>
                  {facts.receipt.success
                    ? t("receipt.confirmedSuccess")
                    : t("receipt.confirmedFailure")}
                </p>
                <ActivityStatusTag
                  status={facts.receipt.success ? "complete" : "confirming"}
                />
              </div>
              {facts.receipt.checkpoint !== null && (
                <p>
                  {t("receipt.confirmedCheckpoint", {
                    checkpoint: facts.receipt.checkpoint,
                  })}
                </p>
              )}
              {local?.summary ? <LocalSummary summary={local.summary} /> : null}
              <p>{t("receipt.detailsPending")}</p>
            </ReceiptNotice>
          )}

          {details === null && facts.confirmed === undefined && (
            <ReceiptNotice tone="warning">
              {t("receipt.awaitingConfirmation")}
            </ReceiptNotice>
          )}
          {!nativeOnly && !unsupported ? (
            <button
              type="button"
              data-testid="refresh-receipt"
              className={styles.action}
              onClick={() => {
                void refetch();
                if (indexingCheckpoint !== null) void indexing.refetch();
                void stored.refetch();
              }}
            >
              {t("receipt.refreshDetails")}
            </button>
          ) : null}
          {data && activeAddress && (
            <ReceiptCard txn={data} activeAddress={activeAddress} />
          )}
        </div>
      </Overlay>
    </Loading>
  );
}

function LocalSummaryRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 text-xs leading-5">
      <span className="shrink-0 text-steel-dark">{label}</span>
      <div className="flex min-w-0 flex-col items-end gap-1 text-right font-medium tabular-nums text-gray-90">
        {value}
      </div>
    </div>
  );
}

function LocalSummary({ summary }: { summary: LocalActivitySummary }) {
  const { t } = useI18n();
  return (
    <div
      data-testid="receipt-local-summary"
      className="mt-3 rounded-xl border border-solid border-gray-45 bg-gray-40 px-3 py-2.5"
    >
      <p className="m-0 text-xs font-semibold text-gray-90">
        {t("receipt.localSummaryTitle")}
      </p>
      <p className="m-0 mt-0.5 text-[11px] leading-4 text-steel-dark">
        {t("receipt.localSummaryHint")}
      </p>
      <div className="mt-2 flex flex-col gap-1.5">
        <LocalSummaryRow
          label={t("receipt.localRecipient")}
          value={
            <>
              {summary.recipientName && <span>{summary.recipientName}</span>}
              <ReceiptIdentifier
                value={summary.recipient}
                type="address"
                explorerLink={{
                  type: ExplorerLinkType.address,
                  address: summary.recipient,
                }}
              />
            </>
          }
        />
        {summary.amount ? (
          <LocalSummaryRow
            label={t("receipt.localAmount")}
            value={`${summary.amount}${
              summary.coinSymbol ? ` ${summary.coinSymbol}` : ""
            }`}
          />
        ) : null}
        {summary.gasBudget ? (
          <LocalSummaryRow
            label={t("receipt.localGas")}
            value={`${summary.gasBudget} ${GAS_SYMBOL}`}
          />
        ) : null}
        {summary.objectId ? (
          <LocalSummaryRow
            label={t("receipt.localObject")}
            value={
              <ReceiptIdentifier
                value={summary.objectId}
                type="object"
                explorerLink={{
                  type: ExplorerLinkType.object,
                  objectID: summary.objectId,
                }}
              />
            }
          />
        ) : null}
      </div>
    </div>
  );
}

export default ReceiptPage;
