// Your key is who you are on Nostr. The secret key signs your posts, and the public key
// (shown as "npub1...") is how everyone else knows it was you.
//
// For now the secret key is kept in this browser's localStorage. That's simple, but any
// script on the page could read it, so a better way is one of the open issues.

import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import { bytesToHex, hexToBytes } from "nostr-tools/utils";

const STORAGE_KEY = "chaupal:secret-key";

export function newSecretKey(): Uint8Array {
  return generateSecretKey();
}

export function loadSecretKey(): Uint8Array | null {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved || !/^[0-9a-f]{64}$/.test(saved)) return null;
  return hexToBytes(saved);
}

export function saveSecretKey(secretKey: Uint8Array): void {
  localStorage.setItem(STORAGE_KEY, bytesToHex(secretKey));
}

export function forgetSecretKey(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function publicKeyOf(secretKey: Uint8Array): string {
  return getPublicKey(secretKey);
}

/** Read a secret key someone pasted: either "nsec1..." or 64 hex characters. */
export function parseSecretKey(text: string): Uint8Array {
  const value = text.trim();
  if (value.startsWith("nsec1")) {
    try {
      const decoded = nip19.decode(value);
      if (decoded.type === "nsec") return decoded.data;
    } catch {
      // Fall through to the error below.
    }
  } else if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return hexToBytes(value.toLowerCase());
  }
  throw new Error("That doesn't look like a secret key. It should start with nsec1.");
}

/** A public key shortened for display, like "npub1abcd…wxyz". */
export function shortKey(pubkey: string): string {
  const npub = nip19.npubEncode(pubkey);
  return `${npub.slice(0, 10)}…${npub.slice(-4)}`;
}
