import { describe, expect, it } from "vitest";
import { GrpcTypes } from "rtd-typescript/grpc";
import { mapGrpcObject, mapGrpcOwner, protoValueToJson } from "./grpc-object";

const address = `0x${"1".repeat(64)}`;
const objectId = `0x${"2".repeat(64)}`;

describe("gRPC object mapping", () => {
	it("decodes generated protobuf Value oneofs", () => {
		const value = {
			kind: {
				oneofKind: "structValue",
				structValue: {
					fields: {
						balance: { kind: { oneofKind: "stringValue", stringValue: "42" } },
						enabled: { kind: { oneofKind: "boolValue", boolValue: true } },
						items: { kind: { oneofKind: "listValue", listValue: { values: [{ kind: { oneofKind: "numberValue", numberValue: 1 } }] } } },
						empty: { kind: { oneofKind: "nullValue", nullValue: 0 } },
					},
				},
			},
		};
		expect(protoValueToJson(value)).toEqual({ balance: "42", enabled: true, items: [1], empty: null });
	});

	it("maps numeric owner enums and consensus addresses", () => {
		expect(mapGrpcOwner({ kind: GrpcTypes.Owner_OwnerKind.ADDRESS, address })).toEqual({ AddressOwner: address });
		expect(mapGrpcOwner({ kind: GrpcTypes.Owner_OwnerKind.OBJECT, address: objectId })).toEqual({ ObjectOwner: objectId });
		expect(mapGrpcOwner({ kind: GrpcTypes.Owner_OwnerKind.SHARED, version: 8n })).toEqual({ Shared: { initial_shared_version: "8" } });
		expect(mapGrpcOwner({ kind: GrpcTypes.Owner_OwnerKind.IMMUTABLE })).toBe("Immutable");
		expect(mapGrpcOwner({ kind: GrpcTypes.Owner_OwnerKind.CONSENSUS_ADDRESS, address, version: 9n })).toEqual({
			ConsensusAddressOwner: { owner: address, start_version: "9" },
		});
	});

	it("preserves coin content, display, owner and BCS without inventing missing values", () => {
		const object = mapGrpcObject({
			objectId,
			version: 8n,
			digest: "digest",
			objectType: "0x2::coin::Coin<0x2::rtd::RTD>",
			owner: { kind: GrpcTypes.Owner_OwnerKind.ADDRESS, address },
			json: {
				kind: {
					oneofKind: "structValue",
					structValue: { fields: { balance: { kind: { oneofKind: "stringValue", stringValue: "42" } } } },
				},
			},
			display: { output: { kind: { oneofKind: "structValue", structValue: { fields: { name: { kind: { oneofKind: "stringValue", stringValue: "RTD" } } } } } } },
			bcs: { value: Uint8Array.of(1, 2, 3) },
			hasPublicTransfer: true,
		});
		expect(object.data).toMatchObject({
			objectId,
			version: "8",
			owner: { AddressOwner: address },
			content: { dataType: "moveObject", fields: { balance: "42" }, hasPublicTransfer: true },
			display: { name: "RTD" },
			bcs: "AQID",
		});
		const missing = mapGrpcObject({ objectId, objectType: "0x2::unknown::Obj" });
		expect(missing.data.version).toBeNull();
		expect(missing.data.owner).toBeNull();
		expect(missing.data.bcs).toBeNull();
		expect(missing.data.content.fields).toBeNull();
	});
});
