import type { Event } from "nostr-tools";
import { replacementAddress, upsertFeedItem } from "./events";

/** What a kind 0 event says about a person or club (NIP-01). */
export type Profile = {
  name?: string;
  about?: string;
  picture?: string;
  createdAt: number;
};

/** Add a post to a list kept newest first, skipping it if it's already there. */
export function addPost(posts: Event[], post: Event): Event[] {
  if (posts.some((p) => p.id === post.id)) return posts;
  return [...posts, post].sort((a, b) => b.created_at - a.created_at);
}

/**
 * The posts in a feed: the ones on screen, and new ones held back while you're reading further
 * down, so that they don't push down what you're reading. Both are newest first.
 */
export type FeedPosts = { shown: Event[]; waiting: Event[] };

export const emptyFeed: FeedPosts = { shown: [], waiting: [] };

/**
 * Add a post or calendar event that has just arrived. With `hold`, one newer than everything on
 * screen waits instead of being shown. Your own posts always show, and so does a late post older
 * than what's on screen: it isn't new, so it isn't held or counted. A new version of a calendar
 * event already in the feed replaces it where it is, since it's an edit and not a new post.
 * `me` is your public key, if you have one.
 */
export function receivePost(
  feed: FeedPosts,
  post: Event,
  { hold, me }: { hold: boolean; me?: string },
): FeedPosts {
  const has = (p: Event) => p.id === post.id;
  if (feed.shown.some(has) || feed.waiting.some(has)) return feed;

  const address = replacementAddress(post);
  if (address !== null) {
    const sameEvent = (p: Event) => replacementAddress(p) === address;
    if (feed.waiting.some(sameEvent))
      return { ...feed, waiting: upsertFeedItem(feed.waiting, post) };
    if (feed.shown.some(sameEvent)) return { ...feed, shown: upsertFeedItem(feed.shown, post) };
  }

  const mine = me !== undefined && post.pubkey === me;
  // Your own post goes to the top straight away, so it can't be what we compare with: anything
  // others posted in the meantime would then look old, and wouldn't be counted.
  const newestShown = feed.shown.find((p) => p.pubkey !== me)?.created_at ?? -Infinity;
  if (hold && !mine && post.created_at > newestShown) {
    return { ...feed, waiting: upsertFeedItem(feed.waiting, post) };
  }
  return { ...feed, shown: upsertFeedItem(feed.shown, post) };
}

/** Show every post that was waiting. */
export function showWaiting(feed: FeedPosts): FeedPosts {
  if (feed.waiting.length === 0) return feed;
  return { shown: feed.waiting.reduce(upsertFeedItem, feed.shown), waiting: [] };
}

/** Like "1 new post" or "3 new posts". */
export function newPostsLabel(count: number): string {
  return `${count} new ${count === 1 ? "post" : "posts"}`;
}

/** Read a kind 0 event. Its content is JSON written by any app, so check everything. */
export function parseProfile(event: Event): Profile | null {
  try {
    const data = JSON.parse(event.content);
    if (typeof data !== "object" || data === null) return null;
    const text = (value: unknown) => (typeof value === "string" ? value : undefined);
    return {
      name: text(data.name),
      about: text(data.about),
      picture: text(data.picture),
      createdAt: event.created_at,
    };
  } catch {
    return null;
  }
}

/** Like "11 Dec, 6:05 pm". */
export function formatTime(createdAt: number): string {
  return new Date(createdAt * 1000).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
