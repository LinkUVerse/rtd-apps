// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Activity } from "./index";

vi.mock("~/i18n", () => ({ useI18n: () => ({ t: (value: string) => value }) }));
vi.mock("./TransactionsActivityTable", () => ({ TransactionsActivityTable: () => <div>transactions-table</div> }));
vi.mock("./EpochsActivityTable", () => ({ EpochsActivityTable: () => <div>epochs-table</div> }));
vi.mock("../checkpoints/CheckpointsTable", () => ({ CheckpointsTable: () => <div>checkpoints-table</div> }));

describe("Activity", () => {
	it("uses the shared transaction-block label and reports tab changes", () => {
		const onTabChange = vi.fn();
		render(<Activity initialLimit={20} activeTab="transactions" onTabChange={onTabChange} />);
		expect(screen.getByRole("heading", { name: "Transaction Blocks" })).toBeTruthy();
		const epochsTab = screen.getByRole("tab", { name: "Epochs" });
		fireEvent.mouseDown(epochsTab, { button: 0 });
		expect(onTabChange).toHaveBeenCalledWith("epochs");
	});
});
