// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0

export function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
	const binary = atob(value);
	return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function isNotFound(error: any): boolean {
	const code = error?.code ?? error?.cause?.code;
	const message = String(error?.message ?? error ?? "");
	return code === 5 || code === "NOT_FOUND" || code === "notFound" || /not found/i.test(message);
}

export class CheckpointUnavailableError extends Error {
	readonly reason: "pruned" | "unavailable";
	constructor(reason: "pruned" | "unavailable", checkpoint: string, cause?: unknown) {
		super(`Checkpoint ${checkpoint} is ${reason}`, { cause });
		this.name = "CheckpointUnavailableError";
		this.reason = reason;
	}
}
