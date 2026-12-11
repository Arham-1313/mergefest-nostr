import { describe, expect, it } from "vitest";
import type { Event } from "nostr-tools";
import { addPost, parseProfile } from "../src/lib/posts";

function event(id: string, createdAt: number, content = "", kind = 1): Event {
  return { id, pubkey: "a".repeat(64), created_at: createdAt, kind, tags: [], content, sig: "" };
}

describe("addPost", () => {
  it("keeps posts newest first", () => {
    let posts: Event[] = [];
    posts = addPost(posts, event("b", 200));
    posts = addPost(posts, event("a", 100));
    posts = addPost(posts, event("c", 300));
    expect(posts.map((p) => p.id)).toEqual(["c", "b", "a"]);
  });

  it("skips a post it already has", () => {
    const posts = addPost([], event("a", 100));
    expect(addPost(posts, event("a", 100))).toBe(posts);
  });
});

describe("parseProfile", () => {
  it("reads name, about and picture", () => {
    const profile = parseProfile(event("p", 5, '{"name":"Quiz Club","about":"Fridays"}', 0));
    expect(profile).toEqual({
      name: "Quiz Club",
      about: "Fridays",
      picture: undefined,
      createdAt: 5,
    });
  });

  it("ignores broken or odd content", () => {
    expect(parseProfile(event("p", 5, "not json", 0))).toBeNull();
    expect(parseProfile(event("p", 5, "null", 0))).toBeNull();
    expect(parseProfile(event("p", 5, '{"name": 42}', 0))?.name).toBeUndefined();
  });
});
