import { GrpcTypes } from "rtd-typescript/grpc";
import { toBase64 } from "./grpc-utils";

function nullableString(value: bigint | number | string | null | undefined): string | null {
	return value === null || value === undefined ? null : String(value);
}

export function protoValueToJson(value: any): any {
	if (!value) return null;
	switch (value.kind?.oneofKind) {
		case "nullValue":
			return null;
		case "numberValue":
			return value.kind.numberValue;
		case "stringValue":
			return value.kind.stringValue;
		case "boolValue":
			return value.kind.boolValue;
		case "structValue":
			return Object.fromEntries(Object.entries(value.kind.structValue?.fields ?? {}).map(([key, entry]) => [key, protoValueToJson(entry)]));
		case "listValue":
			return (value.kind.listValue?.values ?? []).map(protoValueToJson);
		default:
			return null;
	}
}

export function mapGrpcOwner(owner: any): any {
	if (!owner) return null;
	switch (owner.kind) {
		case GrpcTypes.Owner_OwnerKind.ADDRESS:
			return { AddressOwner: owner.address };
		case GrpcTypes.Owner_OwnerKind.OBJECT:
			return { ObjectOwner: owner.address };
		case GrpcTypes.Owner_OwnerKind.SHARED:
			return { Shared: { initial_shared_version: nullableString(owner.version) } };
		case GrpcTypes.Owner_OwnerKind.IMMUTABLE:
			return "Immutable";
		case GrpcTypes.Owner_OwnerKind.CONSENSUS_ADDRESS:
			return {
				ConsensusAddressOwner: {
					start_version: nullableString(owner.version),
					owner: owner.address,
				},
			};
		default:
			return null;
	}
}

export function mapGrpcObject(object: any): any {
	if (!object) return null;
	const isPackage = object.objectType === "package" || Boolean(object.package);
	const json = protoValueToJson(object.json);
	return {
		data: {
			objectId: object.objectId,
			version: nullableString(object.version),
			digest: object.digest ?? null,
			type: object.objectType ?? (isPackage ? "package" : null),
			owner: mapGrpcOwner(object.owner),
			previousTransaction: object.previousTransaction ?? null,
			storageRebate: nullableString(object.storageRebate),
			display: object.display?.output ? protoValueToJson(object.display.output) : undefined,
			content: isPackage
				? null
				: { dataType: "moveObject", type: object.objectType ?? null, hasPublicTransfer: object.hasPublicTransfer ?? false, fields: json },
			bcs: object.bcs?.value ? toBase64(object.bcs.value) : null,
			dataSource: "fullnode",
			snapshotCheckpoint: null,
		},
	};
}
