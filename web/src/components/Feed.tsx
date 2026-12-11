import { useEffect, useState } from "react";
import type { Event, Relay } from "nostr-tools";
import type { Handles } from "../lib/handles";
import { addPost, parseProfile, type Profile } from "../lib/posts";
import { Post } from "./Post";

type Props = {
  relay: Relay;
  handles: Handles;
};

/** Every post on the relay, newest first, with new ones appearing as they arrive. */
export function Feed({ relay, handles }: Props) {
  const [posts, setPosts] = useState<Event[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Kind 1 is a post and kind 0 is a profile (name, about, picture). They're asked for
    // separately so that lots of posts can't push the profiles out of the limit.
    const subscription = relay.subscribe([{ kinds: [1], limit: 200 }, { kinds: [0] }], {
      onevent(event) {
        if (event.kind === 0) {
          const profile = parseProfile(event);
          if (!profile) return;
          // Only keep the newest profile for each key.
          setProfiles((current) => {
            const old = current[event.pubkey];
            if (old && old.createdAt >= profile.createdAt) return current;
            return { ...current, [event.pubkey]: profile };
          });
        } else {
          setPosts((current) => addPost(current, event));
        }
      },
      oneose() {
        setLoading(false);
      },
    });
    return () => subscription.close();
  }, [relay]);

  if (loading) return <p className="muted">Loading posts…</p>;
  if (posts.length === 0) return <p className="muted">No posts yet. Say hello!</p>;

  return (
    <section className="feed" aria-label="Posts">
      {posts.map((event) => (
        <Post
          key={event.id}
          event={event}
          profile={profiles[event.pubkey]}
          handle={handles.get(event.pubkey)}
        />
      ))}
    </section>
  );
}
