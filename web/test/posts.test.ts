import { describe, expect, it } from "vitest";
import type { Event } from "nostr-tools";
import {
  addPost,
  emptyFeed,
  newPostsLabel,
  parseProfile,
  receivePost,
  showWaiting,
  type FeedPosts,
} from "../src/lib/posts";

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

describe("receivePost", () => {
  const me = "b".repeat(64);
  const mine = (id: string, createdAt: number) => ({ ...event(id, createdAt), pubkey: me });
  const ids = (feed: FeedPosts) => ({
    shown: feed.shown.map((p) => p.id),
    waiting: feed.waiting.map((p) => p.id),
  });
  const reading = { hold: true, me };

  const onScreen = receivePost(emptyFeed, event("old", 100), { hold: false });

  it("shows posts straight away when not holding", () => {
    const feed = receivePost(onScreen, event("new", 200), { hold: false, me });
    expect(ids(feed)).toEqual({ shown: ["new", "old"], waiting: [] });
  });

  it("holds back posts newer than the newest one showing", () => {
    let feed = receivePost(onScreen, event("new", 200), reading);
    feed = receivePost(feed, event("newer", 300), reading);
    expect(ids(feed)).toEqual({ shown: ["old"], waiting: ["newer", "new"] });
  });

  it("never counts the same post twice", () => {
    let feed = receivePost(onScreen, event("new", 200), reading);
    const again = receivePost(feed, event("new", 200), reading);
    expect(again).toBe(feed);
    // Nor one that's already on screen, as a relay sends again after a reconnect.
    feed = showWaiting(feed);
    expect(receivePost(feed, event("new", 200), reading)).toBe(feed);
  });

  it("shows a late post that is older than the newest one showing, without counting it", () => {
    const feed = receivePost(onScreen, event("late", 50), reading);
    expect(ids(feed)).toEqual({ shown: ["old", "late"], waiting: [] });
  });

  it("doesn't count a post made in the same second as the newest one showing", () => {
    const feed = receivePost(onScreen, event("same second", 100), reading);
    expect(feed.waiting).toEqual([]);
  });

  it("shows your own post straight away, without showing the others", () => {
    let feed = receivePost(onScreen, event("theirs", 200), reading);
    feed = receivePost(feed, mine("mine", 300), reading);
    expect(ids(feed)).toEqual({ shown: ["mine", "old"], waiting: ["theirs"] });
  });

  it("still counts posts made just before your own one", () => {
    let feed = receivePost(onScreen, mine("mine", 300), reading);
    feed = receivePost(feed, event("theirs", 250), reading);
    expect(ids(feed)).toEqual({ shown: ["mine", "old"], waiting: ["theirs"] });
  });

  it("replaces an edited calendar event where it is, without counting it", () => {
    const calendar = (id: string, createdAt: number, title: string) => ({
      ...event(id, createdAt),
      kind: 31923,
      tags: [
        ["d", "quiz-night"],
        ["title", title],
      ],
    });
    let feed = receivePost(onScreen, calendar("v1", 50, "Quiz night"), { hold: false });
    feed = receivePost(feed, calendar("v2", 300, "Quiz night, now in LHC 004"), reading);
    expect(ids(feed)).toEqual({ shown: ["v2", "old"], waiting: [] });
  });

  it("holds your posts like anyone else's when you're not logged in", () => {
    const feed = receivePost(onScreen, mine("mine", 300), { hold: true });
    expect(ids(feed)).toEqual({ shown: ["old"], waiting: ["mine"] });
  });
});

describe("showWaiting", () => {
  it("shows every waiting post in order", () => {
    const feed = showWaiting({
      shown: [event("old", 100)],
      waiting: [event("b", 300), event("a", 200)],
    });
    expect(feed.shown.map((p) => p.id)).toEqual(["b", "a", "old"]);
    expect(feed.waiting).toEqual([]);
  });

  it("changes nothing when nothing is waiting", () => {
    const feed = { shown: [event("old", 100)], waiting: [] };
    expect(showWaiting(feed)).toBe(feed);
  });
});

describe("newPostsLabel", () => {
  it("says post for one and posts for more", () => {
    expect(newPostsLabel(1)).toBe("1 new post");
    expect(newPostsLabel(3)).toBe("3 new posts");
  });
});
