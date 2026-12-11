import type { Event } from "nostr-tools";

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
