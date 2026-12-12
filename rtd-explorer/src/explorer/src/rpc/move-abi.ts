// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

import type {
    RtdMoveAbility,
    RtdMoveNormalizedField,
    RtdMoveNormalizedFunction,
    RtdMoveNormalizedStruct,
    RtdMoveNormalizedType,
    RtdMoveVisibility,
} from "~/types/explorerViewModels";

export type GraphqlConnection<T> = {
    nodes?: T[] | null;
    pageInfo?: { hasNextPage?: boolean | null; endCursor?: string | null } | null;
};

export type GraphqlOpenMoveType = { signature?: unknown };
export type ExplorerMoveModule = {
	address: string;
	fileFormatVersion: number;
	moduleName: string;
	friends: string[];
	structs: Record<string, RtdMoveNormalizedStruct>;
	exposedFunctions: Record<string, RtdMoveNormalizedFunction>;
};
export type GraphqlMoveFunction = {
    name: string;
    visibility?: unknown;
    isEntry?: unknown;
    typeParameters?: { constraints?: unknown }[] | null;
    parameters?: GraphqlOpenMoveType[] | null;
    return?: GraphqlOpenMoveType[] | null;
};
export type GraphqlMoveStruct = {
    name: string;
    abilities?: unknown;
    fields?: ({ name: string; type?: GraphqlOpenMoveType | null } | null)[] | null;
    typeParameters?: { constraints?: unknown; isPhantom?: unknown }[] | null;
};

const PRIMITIVE_TYPES: Record<string, RtdMoveNormalizedType> = {
    address: "Address",
    bool: "Bool",
    u8: "U8",
    u16: "U16",
    u32: "U32",
    u64: "U64",
    u128: "U128",
    u256: "U256",
    signer: "Signer",
};

function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Malformed GraphQL Move ABI type");
    }
    return value as Record<string, unknown>;
}

function nonEmptyString(value: unknown, label: string): string {
    if (typeof value !== "string" || !value) throw new Error(`Missing ${label} in GraphQL Move ABI`);
    return value;
}

export function mapOpenMoveType(value: unknown, typeParameterCount = Infinity): RtdMoveNormalizedType {
    const signature = record(value);
    let mapped: RtdMoveNormalizedType;

    if (typeof signature.body === "string") {
        mapped = PRIMITIVE_TYPES[signature.body];
        if (!mapped) throw new Error(`Unsupported GraphQL Move type: ${signature.body}`);
    } else {
        const body = record(signature.body);
        if ("vector" in body) {
        mapped = { Vector: mapOpenMoveType({ body: body.vector }, typeParameterCount) };
    } else if ("typeParameter" in body) {
        if (!Number.isInteger(body.typeParameter) || (body.typeParameter as number) < 0 || (body.typeParameter as number) >= typeParameterCount) {
            throw new Error("GraphQL Move type parameter is out of range");
        }
        mapped = { TypeParameter: body.typeParameter as number };
    } else if ("datatype" in body) {
        const datatype = record(body.datatype);
        const parameters = datatype.typeParameters;
        if (!Array.isArray(parameters)) throw new Error("Missing datatype type parameters in GraphQL Move ABI");
        mapped = {
            Struct: {
                address: nonEmptyString(datatype.package, "datatype package"),
                module: nonEmptyString(datatype.module, "datatype module"),
                name: nonEmptyString(datatype.type, "datatype name"),
                typeArguments: parameters.map((parameter) => mapOpenMoveType({ body: parameter }, typeParameterCount)),
            },
        };
    } else {
        throw new Error("Unsupported GraphQL Move type signature body");
    }
    }

    if (signature.ref !== undefined && signature.ref !== null) {
        if (signature.ref !== "&" && signature.ref !== "&mut") throw new Error("Malformed GraphQL Move reference");
        mapped = signature.ref === "&" ? { Reference: mapped } : { MutableReference: mapped };
    }
    return mapped;
}

function mapAbilitySet(value: unknown): { abilities: RtdMoveAbility[] } {
    if (!Array.isArray(value)) throw new Error("Missing GraphQL Move ability constraints");
    const abilities: Record<string, RtdMoveAbility> = { COPY: "Copy", DROP: "Drop", STORE: "Store", KEY: "Key" };
    return { abilities: value.map((ability) => {
        if (typeof ability !== "string" || !abilities[ability]) throw new Error("Unsupported GraphQL Move ability");
        return abilities[ability];
    }) };
}

export function mapGraphqlMoveFunction(fn: GraphqlMoveFunction): RtdMoveNormalizedFunction & { abiComplete: boolean } {
    const typeParameters = (fn.typeParameters ?? []).map((parameter) => mapAbilitySet(parameter.constraints));
    const visibility: Record<string, RtdMoveVisibility> = { PUBLIC: "Public", PRIVATE: "Private", FRIEND: "Friend" };
    const complete = Array.isArray(fn.typeParameters) && Array.isArray(fn.parameters) && Array.isArray(fn.return) && typeof visibility[String(fn.visibility)] === "string";
    let parameters: RtdMoveNormalizedType[] = [];
    let returns: RtdMoveNormalizedType[] = [];
    if (complete) {
        try {
            parameters = fn.parameters!.map((parameter) => mapOpenMoveType(parameter.signature, typeParameters.length));
            returns = fn.return!.map((parameter) => mapOpenMoveType(parameter.signature, typeParameters.length));
        } catch {
            return { abiComplete: false, isEntry: false, parameters: [], return: [], typeParameters, visibility: "Private" };
        }
    }
    return {
        abiComplete: complete,
        isEntry: Boolean(fn.isEntry),
        parameters,
        return: returns,
        typeParameters,
        visibility: visibility[String(fn.visibility)] ?? "Private",
    };
}

export function mapGraphqlMoveStruct(struct: GraphqlMoveStruct): RtdMoveNormalizedStruct {
    if (!Array.isArray(struct.abilities) || !Array.isArray(struct.fields) || !Array.isArray(struct.typeParameters)) {
        throw new Error("Incomplete GraphQL struct ABI");
    }
    const typeParameters = struct.typeParameters.map((parameter) => ({
        constraints: mapAbilitySet(parameter.constraints),
        isPhantom: Boolean(parameter.isPhantom),
    }));
    const fields: RtdMoveNormalizedField[] = struct.fields.map((field) => {
        if (!field?.name || !field.type) throw new Error("Incomplete GraphQL struct field ABI");
        return { name: field.name, type: mapOpenMoveType(field.type.signature, typeParameters.length) };
    });
    return { abilities: mapAbilitySet(struct.abilities), fields, typeParameters };
}
