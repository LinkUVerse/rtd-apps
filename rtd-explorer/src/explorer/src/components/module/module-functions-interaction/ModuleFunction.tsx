// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import { useZodForm } from "rtd-apps-core";
import { useExplorerClient } from "~/rpc/explorer-client";
import { useExplorerSignTransaction } from "~/rpc/explorer-wallet";
import { useCurrentAccount } from "rtd-dapp-kit-react";
import { ConnectButton } from "rtd-dapp-kit-react/ui";
import { ArrowRight12 } from "rtd-apps-icons";
import type { RtdMoveNormalizedFunction } from "~/types/explorerViewModels";
import { Transaction } from "rtd-typescript/transactions";
import { Button } from "@linku/ui";
import { Banner } from "~/ui/Banner";
import { useMutation } from "@tanstack/react-query";
import clsx from "clsx";
import { useMemo } from "react";
import { useWatch } from "react-hook-form";
import type { TypeOf } from "zod";
import { z } from "zod";
import { DisclosureBox } from "~/ui/DisclosureBox";
import { Input } from "~/ui/Input";
import { Label } from "~/ui/utils/Label";
import { FunctionExecutionResult } from "./FunctionExecutionResult";
import { getSerializationTypesAndValue } from "./serializer";
import { createBcsType } from "./bcs-argument";
import { useFunctionParamsDetails } from "./useFunctionParamsDetails";
import { useFunctionTypeArguments } from "./useFunctionTypeArguments";
import { useI18n } from "~/i18n";

const argsSchema = z.object({
    params: z.optional(z.array(z.string().trim().min(1))),
    types: z.optional(z.array(z.string().trim().min(1))),
});

export type ModuleFunctionProps = {
    packageId: string;
    moduleName: string;
    functionName: string;
    functionDetails: RtdMoveNormalizedFunction;
    defaultOpen?: boolean;
};

export function ModuleFunction({
    defaultOpen,
    packageId,
    moduleName,
    functionName,
    functionDetails,
}: ModuleFunctionProps) {
    const { t } = useI18n();
    const currentAccount = useCurrentAccount();
    const rtdClient = useExplorerClient();
    const { mutateAsync: signTransaction } = useExplorerSignTransaction();
    const { handleSubmit, formState, register, control } = useZodForm({
        schema: argsSchema,
    });
    const { isValidating, isValid, isSubmitting } = formState;

    const typeArguments = useFunctionTypeArguments(functionDetails.typeParameters);
    const formTypeInputs = useWatch({ control, name: "types" });
    const resolvedTypeArguments = useMemo(
        () => typeArguments.map((aType, index) => formTypeInputs?.[index] || aType),
        [typeArguments, formTypeInputs],
    );
    const paramsDetails = useFunctionParamsDetails(functionDetails.parameters, resolvedTypeArguments);
    const returnDetails = useFunctionParamsDetails(functionDetails.return, resolvedTypeArguments);

    const execute = useMutation({
        mutationFn: async ({ params, types }: TypeOf<typeof argsSchema>) =>
        {
            if (!functionDetails.abiComplete) {
                throw new Error(t("Move function ABI is incomplete; execution is disabled."));
            }
            if (!currentAccount) {
                return;
            }
            const tx = new Transaction();
            console.debug(`\n===== ${functionName} =====\n`);
            const results = tx.moveCall({
                target: `${packageId}::${moduleName}::${functionName}`,
                typeArguments: types ?? [],
                arguments:
                    params?.map((param, i) => {
                        console.debug(`=== param ${i}:`, param);
                        const { types, value } = getSerializationTypesAndValue(
                            functionDetails.parameters[i],
                            param,
                            resolvedTypeArguments,
                        );
                        console.debug("types:", types, "value:", value);

                        // Object arguments
                        if (typeof types[0] === "undefined") {
                            return tx.object(param);
                        }

                        // Pure arguments and nested types (Vector, Option)
                        return createBcsType(types).serialize(value);
                    }) ?? [],
            });

            if (functionDetails.return.length > 0)
            {
                // Find returned objects in the transaction results
                const returnedObjects = [];
                for (let i = 0; i < functionDetails.return.length; i++) {
                    const returnType = functionDetails.return[i];
                    const isObject =
                        (
                            typeof returnType === "object"
                        ) && (
                            (
                                "Struct" in returnType
                            ) || (
                                "TypeParameter" in returnType
                                &&
                                resolvedTypeArguments[returnType.TypeParameter].startsWith("0x")
                            )
                        );
                    if (isObject) {
                        returnedObjects.push(results[i]);
                    }
                }

                // Transfer all returned objects to the sender // TODO: transfer only rtdtable objects
                if (returnedObjects.length > 0) {
                    tx.transferObjects(returnedObjects, currentAccount.address);
                }
            }

            const signedTx = await signTransaction({
                transaction: tx,
            });

            const resp = await rtdClient.executeTransactionBlock({
                transactionBlock: signedTx.bytes,
                signature: signedTx.signature,
                options: {
                    showEffects: true,
                    showEvents: true,
                    showInput: true,
                },
            });

            if (resp.error || resp.effects?.status.success === false) {
                throw new Error(resp.error || resp.effects.status.error || t("Transaction failed"));
            }
            return resp;
        },
    });

    const isExecuteDisabled = isValidating || !isValid || isSubmitting || !currentAccount || !functionDetails.abiComplete;

    return (
        <DisclosureBox defaultOpen={defaultOpen} title={functionName}>
            <form
                onSubmit={handleSubmit((formData) =>
                    execute.mutateAsync(formData).catch(() => {
                        // ignore tx execution errors
                    }),
                )}
                autoComplete="off"
                className="flex flex-col flex-nowrap items-stretch gap-4"
            >
                {!functionDetails.abiComplete && (
                    <Banner variant="warning" fullWidth>
                        {t("Move function ABI is incomplete; execution is disabled.")}
                    </Banner>
                )}
                <div className="flex w-11/12 flex-1 gap-1 text-body font-semibold text-gray-90 pt-2">
                    {t("type arguments:")}
                </div>
                {typeArguments.map((aTypeArgument, index) => (
                    <Input
                        key={index}
                        label={t("Type {index}", { index })}
                        {...register(`types.${index}` as const)}
                        placeholder={aTypeArgument}
                    />
                ))}
                {typeArguments.length === 0 && <Label label={t("none")} />}

                <div className="flex w-11/12 flex-1 gap-1 text-body font-semibold text-gray-90 pt-2">
                    {t("arguments:")}
                </div>
                {paramsDetails.map(({ paramTypeText }, index) => (
                    <Input
                        key={index}
                        label={t("Arg {index}", { index })}
                        {...register(`params.${index}` as const)}
                        placeholder={paramTypeText}
                        disabled={isSubmitting}
                    />
                ))}
                {paramsDetails.length === 0 && <Label label={t("none")} />}

                <div className="flex w-11/12 flex-1 gap-1 text-body font-semibold text-gray-90 pt-2">
                    {t("returns:")}
                </div>
                {returnDetails.map(({ paramTypeText }, index) => (
                    <Label key={index} label={paramTypeText} />
                ))}
                {returnDetails.length === 0 && <Label label={t("nothing")} />}

                <div className="flex items-stretch justify-end gap-1.5 py-1.5">
                    <Button
                        variant="primary"
                        type="submit"
                        disabled={isExecuteDisabled}
                        loading={execute.isPending}
                    >
                        {t("Execute")}
                    </Button>
                    <ConnectButton
                        children={
                            <>
                                {t("Connect Wallet")}
                                <ArrowRight12 fill="currentColor" className="-rotate-45" />
                            </>
                        }
                        className={clsx(
                            "!rounded-md !text-bodySmall",
                            currentAccount
                                ? "!border !border-solid !border-steel !bg-white !font-mono !text-hero-dark !shadow-sm !shadow-ebony/5"
                                : "!flex !flex-nowrap !items-center !gap-1 !bg-rtd-dark !font-sans !text-rtd-light hover:!bg-rtd-dark hover:!text-white",
                        )}
                    />
                </div>

                {execute.error || execute.data ? (
                    <FunctionExecutionResult
                        error={execute.error ? (execute.error).message || t("Error") : false}
                        result={execute.data || null}
                        onClear={() => {
                            execute.reset();
                        }}
                    />
                ) : null}
            </form>
        </DisclosureBox>
    );
}
