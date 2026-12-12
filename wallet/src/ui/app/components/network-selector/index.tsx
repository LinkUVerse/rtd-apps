// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { API_ENV_TO_INFO, generateActiveNetworkList } from '_app/ApiProvider';
import { useI18n, type MessageKey } from '_app/i18n';
import { useAppDispatch, useAppSelector } from '_hooks';
import { changeActiveNetwork } from '_redux/slices/app';
import { ampli } from '_src/shared/analytics/ampli';
import { API_ENV } from '_src/shared/api-env';
import { Check24 } from 'rtd-apps-icons';
import cl from 'clsx';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';

import { CustomRPCInput } from './custom-rpc-input';
import * as styles from './NetworkSelector.module.scss';

// Type assertion to access CSS module classes
const st = styles as any;

const NetworkSelector = () => {
	const { t } = useI18n();
	const [activeApiEnv, activeRpcUrl] = useAppSelector(({ app }) => [app.apiEnv, app.customRPC]);
	const [isCustomRpcInputVisible, setCustomRpcInputVisible] = useState<boolean>(
		activeApiEnv === API_ENV.customRPC,
	);
	// change the selected network name whenever the selectedApiEnv changes
	useEffect(() => {
		setCustomRpcInputVisible(activeApiEnv === API_ENV.customRPC);
	}, [activeApiEnv, activeRpcUrl]);
	const dispatch = useAppDispatch();
	const netWorks = useMemo(() => {
		return generateActiveNetworkList().map((itm) => ({
			...API_ENV_TO_INFO[itm as keyof typeof API_ENV],
			networkName: itm,
		}));
	}, []);

	return (
		<div className={st.networkOptions}>
			<ul className={st.networkLists}>
				{netWorks.map((apiEnv) => (
					<li className={st.networkItem} key={apiEnv.networkName}>
						<button
							type="button"
							onClick={async () => {
								if (activeApiEnv === apiEnv.env) {
									if (apiEnv.env === API_ENV.customRPC) setCustomRpcInputVisible(true);
									return;
								}
								setCustomRpcInputVisible(apiEnv.env === API_ENV.customRPC);
								if (apiEnv.env !== API_ENV.customRPC) {
									try {
										await dispatch(
											changeActiveNetwork({
												network: {
													env: apiEnv.env,
													customRpcUrl: null,
												},
												store: true,
											}),
										).unwrap();
										ampli.switchedNetwork({
											toNetwork: apiEnv.env.toUpperCase(),
										});
									} catch (e) {
										toast.error((e as Error).message);
									}
								}
							}}
							className={cl(
								st.networkSelector,
								activeApiEnv === apiEnv.env && st.networkSelected,
							)}
						>
							<span
								className={cl(
									st.networkRadio,
									activeApiEnv === apiEnv.env && st.networkRadioActive,
								)}
							>
								{activeApiEnv === apiEnv.env ? (
									<Check24 className={st.networkCheck} />
								) : null}
							</span>

							{t(`network.${apiEnv.env}` as MessageKey)}
						</button>
					</li>
				))}
			</ul>
			<AnimatePresence>
				{isCustomRpcInputVisible && (
					<motion.div
						initial={{
							opacity: 0,
						}}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						transition={{
							duration: 0.5,
							ease: 'easeInOut',
						}}
						className={st.customRpc}
					>
						<CustomRPCInput />
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
};

export default NetworkSelector;
