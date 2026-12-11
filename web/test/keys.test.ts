import { describe, expect, it } from "vitest";
import { nip19 } from "nostr-tools";
import { bytesToHex } from "nostr-tools/utils";
import {
  forgetSecretKey,
  loadSecretKey,
  newSecretKey,
  parseSecretKey,
  saveSecretKey,
  shortKey,
} from "../src/lib/keys";

describe("keys", () => {
  it("saves, loads and forgets a key", () => {
    const key = newSecretKey();
    expect(loadSecretKey()).toBeNull();
    saveSecretKey(key);
    expect(loadSecretKey()).toEqual(key);
    forgetSecretKey();
    expect(loadSecretKey()).toBeNull();
  });

  it("ignores a damaged saved key instead of crashing", () => {
    localStorage.setItem("chaupal:secret-key", "not a key");
    expect(loadSecretKey()).toBeNull();
  });

  it("reads a pasted nsec or hex key", () => {
    const key = newSecretKey();
    expect(parseSecretKey(nip19.nsecEncode(key))).toEqual(key);
    expect(parseSecretKey(`  ${bytesToHex(key).toUpperCase()}\n`)).toEqual(key);
  });

  it("refuses things that aren't secret keys", () => {
    for (const text of ["", "hello", "nsec1abc", nip19.npubEncode("a".repeat(64))]) {
      expect(() => parseSecretKey(text)).toThrow("doesn't look like a secret key");
    }
  });

  it("shortens a public key", () => {
    expect(shortKey("a".repeat(64))).toMatch(/^npub1.{5}….{4}$/);
  });
});
