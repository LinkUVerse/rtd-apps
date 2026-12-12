import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useTransactionSummary } from "rtd-apps-core";
import { TransactionData } from "./TransactionData";

vi.mock("rtd-apps-core", () => ({ useTransactionSummary: vi.fn(() => null) }));
vi.mock("~/hooks/useRecognizedPackages", () => ({ useRecognizedPackages: () => [] }));
vi.mock("./transaction-summary/TransactionDetailCard", () => ({
  TransactionDetailCard: () => <div>transaction-detail</div>,
}));
vi.mock("~/components/GasBreakdown", () => ({ GasBreakdown: () => <div>gas</div> }));
vi.mock("~/pages/transaction-result/programmable-transaction-view/InputsCard", () => ({
  InputsCard: () => <div>inputs</div>,
}));
vi.mock("~/pages/transaction-result/programmable-transaction-view/TransactionsCard", () => ({
  TransactionsCard: () => <div>commands</div>,
}));
vi.mock("~/pages/transaction-result/SystemTransactionCard", () => ({
  SystemTransactionCard: () => <div>system-details</div>,
}));

it("renders system transaction details without programmable transaction fields", () => {
  const html = renderToStaticMarkup(<TransactionData transaction={{
    digest: "system",
    transaction: { data: { transaction: { kind: "Genesis" } }, txSignatures: [] },
    effects: null,
    events: [],
    balanceChanges: [],
    objectChanges: [],
    checkpoint: "0",
    timestampMs: null,
    error: null,
  } as any} />);
  expect(html).toContain("transaction-detail");
  expect(html).toContain("system-details");
  expect(html).not.toContain("inputs");
  expect(html).not.toContain("commands");
});

it("renders gas for a system transaction without programmable commands", () => {
  vi.mocked(useTransactionSummary).mockReturnValueOnce({
    gas: {
      computationCost: "1",
      storageCost: "2",
      storageRebate: "0",
      nonRefundableStorageFee: "0",
      isSponsored: false,
      gasUsed: { computationCost: "1", storageCost: "2", storageRebate: "0", nonRefundableStorageFee: "0" },
    },
  } as any);
  const html = renderToStaticMarkup(<TransactionData transaction={{
    digest: "system",
    transaction: { data: { transaction: { kind: "ConsensusCommitPrologue", payload: { epoch: "2" } } }, txSignatures: [] },
    effects: null,
    events: [],
    balanceChanges: [],
    objectChanges: [],
    checkpoint: "0",
    timestampMs: null,
    error: null,
  } as any} />);
  expect(html).toContain("gas");
  expect(html).toContain("system-details");
  expect(html).not.toContain("inputs");
  expect(html).not.toContain("commands");
});
