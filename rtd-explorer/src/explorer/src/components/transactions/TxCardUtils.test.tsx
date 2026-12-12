import { expect, it } from "vitest";
import { genTableDataFromTxData } from "./TxCardUtils";

it("renders system transactions without reading a missing programmable kind", () => {
	const table = genTableDataFromTxData([{
		digest: "system-digest",
		transaction: null,
		effects: { status: { status: "success" } },
		timestampMs: "1000",
	} as any]);
	expect(table.data).toHaveLength(1);
	expect(table.data[0].txns.props.children).toBe("--");
});

it("shows command counts only for programmable transactions", () => {
	const table = genTableDataFromTxData([{
		digest: "programmable-digest",
		transaction: { data: { sender: `0x${"1".repeat(64)}`, transaction: { kind: "ProgrammableTransaction", transactions: [{}, {}] } } },
		effects: { status: { status: "success" } },
		timestampMs: "1000",
	} as any]);
	expect(table.data[0].txns.props.children).toBe(2);
});
