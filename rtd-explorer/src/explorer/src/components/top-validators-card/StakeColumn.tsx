// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { useFormatCoin, CoinFormat, formatBalance } from "rtd-apps-core";
import { RTD_TYPE_ARG } from "rtd-typescript/utils";
import { Text } from "@linku/ui";

type StakeColumnProps = {
	stake: bigint | number | string | null | undefined;
	hideCoinSymbol?: boolean;
	inMIST?: boolean;
};

export function StakeColumn({ stake, hideCoinSymbol, inMIST = false }: StakeColumnProps) {
	const coinFormat = hideCoinSymbol ? CoinFormat.FULL : CoinFormat.ROUNDED;
	const available = stake !== null && stake !== undefined && stake !== "";
	const [amount, symbol] = useFormatCoin(available ? stake : 0, RTD_TYPE_ARG, coinFormat);
	return (
		<div className="flex items-end gap-0.5">
			<Text variant="bodySmall/medium" color="steel-darker">
				{available ? (inMIST ? formatBalance(stake!, 0, coinFormat) : amount) : "--"}
			</Text>
			{!hideCoinSymbol && (
				<Text variant="captionSmall/medium" color="steel-dark">
					{available ? (inMIST ? "MIST" : symbol) : ""}
				</Text>
			)}
		</div>
	);
}
