import { useEffect, useLayoutEffect, useReducer, useRef, useState, type MouseEvent } from "react";
import type { Filter, Relay } from "nostr-tools";
import {
  CALENDAR_KINDS,
  isCalendarKind,
  parseCalendarEvent,
  type CalendarEvent,
} from "../lib/events";
import type { Handles } from "../lib/handles";
import {
  emptyFeed,
  newPostsLabel,
  parseProfile,
  receivePost,
  showWaiting,
  type FeedPosts,
  type Profile,
} from "../lib/posts";
import { EventCard } from "./EventCard";
import { Report } from "./Report";
import { Post } from "./Post";

type Props = {
  relay: Relay;
  handles: Handles;
  /** Your public key, if you're logged in. Your own new posts show straight away. */
  currentPubkey?: string | null;
  canCreateEvents?: boolean;
  onEditEvent?: (event: CalendarEvent) => void;
  secretKey?: Uint8Array | null;
};

// How long posts have to stop arriving before screen readers are told how many are new.
const ANNOUNCE_DELAY_MS = 1000;

// Ask again for this much of what we already have. It covers posts made in the same second as
// the last one we saw, and phones whose clocks are a little slow. Getting a post twice is
// fine, because receivePost skips the ones it has.
const OVERLAP_SECONDS = 60;

// nostr-tools calls oneose by itself if the relay takes too long to send EOSE. Its usual 4.4 s
// is too soon on bad Wi-Fi: we'd think we had everything when we didn't. This is longer than
// the ping in useRelay takes to notice a dead connection.
const EOSE_TIMEOUT_MS = 60_000;

function currentTag() {
  return new URLSearchParams(window.location.search).get("tag")?.trim().toLowerCase() ?? "";
}

export function Feed(props: Props) {
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const [tag, setTag] = useState(currentTag);

  useEffect(() => {
    const update = () => setTag(currentTag());
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  function navigate(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    const link = event.target;
    if (!(link instanceof HTMLAnchorElement) || !link.classList.contains("hashtag")) return;
    event.preventDefault();
    if (link.href === window.location.href) return;
    window.history.pushState(null, "", link.href);
    setTag(currentTag());
  }

  return (
    <div onClick={navigate}>
      {tag && (
        <div className="tag-header">
          <h2>#{tag}</h2>
          <a className="hashtag" href={window.location.pathname}>
            All posts
          </a>
        </div>
      )}
      <PostList key={revision + ":" + tag} {...props} tag={tag} refresh={refresh} />
    </div>
  );
}

/** Whether you've scrolled past the top of the feed, so a post added there would push down what you're reading. */
function scrolledDown(list: HTMLElement | null): boolean {
  return list !== null && list.getBoundingClientRect().top < 0;
}

/** Where a post is from the top of the page, not of the screen, so scrolling doesn't change it. */
function pageTop(element: Element): number {
  return element.getBoundingClientRect().top + window.scrollY;
}

function postElements(list: HTMLElement): HTMLElement[] {
  return Array.from(list.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement && Boolean(child.dataset.id),
  );
}

/** The first post you can see, and where it is. */
function firstVisiblePost(list: HTMLElement): Anchor | null {
  const element = postElements(list).find((post) => post.getBoundingClientRect().bottom > 0);
  return element ? { id: element.dataset.id!, top: pageTop(element) } : null;
}

type Anchor = { id: string; top: number };

/**
 * Matching posts and campus events, newest first. New ones appear as they arrive while you're at
 * the top of the feed. Further down they wait behind a "3 new posts" button, so what you're
 * reading stays put.
 */
function PostList({
  relay,
  handles,
  currentPubkey,
  canCreateEvents,
  onEditEvent,
  secretKey,
  tag,
  refresh,
}: Props & { tag: string; refresh: () => void }) {
  const [feed, setFeed] = useState<FeedPosts>(emptyFeed);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [loading, setLoading] = useState(true);
  const posts = feed.shown;
  const waiting = feed.waiting.length;

  const list = useRef<HTMLElement>(null);

  // We have everything up to this time (in seconds), or 0 if the first load hasn't finished.
  // After a reconnect, only what came later is fetched. Feed gives each tag its own PostList,
  // so changing tag starts again from 0.
  const syncedTo = useRef(0);
  const visibility = useRef<string | null>(null);

  // Posts in the first load are never held back: there's nothing to read yet.
  const loaded = useRef(false);

  // The subscription below reads this, so that logging in doesn't start it again.
  const me = currentPubkey ?? undefined;
  const myKey = useRef(me);
  useEffect(() => {
    myKey.current = me;
  }, [me]);

  // A post you can see and where it was before the feed changed, to put it back there after.
  const anchor = useRef<Anchor | null>(null);

  // Set when you ask to see the new posts, to scroll up to them once they're on the page.
  const scrollUp = useRef(false);

  // Runs after every change to the page, before the browser draws it.
  useLayoutEffect(() => {
    const element = list.current;
    const saved = anchor.current;
    anchor.current = null;
    if (!element) return;

    if (scrollUp.current) {
      scrollUp.current = false;
      element.scrollIntoView({ block: "start" });
      // The button has gone, so keyboard and screen reader users carry on from the top.
      element.focus({ preventScroll: true });
      return;
    }

    // Your own post, or one that arrives late and older than the newest, can still go in above
    // what you're reading. Not every browser keeps your place by itself (scroll anchoring), so
    // we do it, and `overflow-anchor: none` on the feed stops the ones that do from doing it too.
    if (!saved) return;
    const post = postElements(element).find((p) => p.dataset.id === saved.id);
    const moved = post ? pageTop(post) - saved.top : 0;
    if (moved !== 0) window.scrollBy(0, moved);
  });

  // Scrolling back up to the top by hand shows what was waiting.
  useEffect(() => {
    function onScroll() {
      if (!scrolledDown(list.current)) setFeed(showWaiting);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Screen readers hear the count once posts stop arriving, not once for every post in a burst.
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (waiting === 0) return;
    const timer = setTimeout(() => setSettled(waiting), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  const announcement = waiting > 0 && settled === waiting ? newPostsLabel(waiting) : "";

  function showNew() {
    scrollUp.current = true;
    setFeed(showWaiting);
  }

  // useRelay gives us a new relay after each reconnect, so this runs again and catches up.
  useEffect(() => {
    let active = true;
    let caughtUp = false;
    let newest = syncedTo.current;

    // Kind 1 is a post, kinds 31922/31923 are NIP-52 calendar events, and kind 0 is a profile.
    // Profiles are asked for separately so lots of posts can't push them out of the limit.
    const filter: Filter = { kinds: [1, ...CALENDAR_KINDS], limit: 200 };
    const profileFilter: Filter = { kinds: [0] };
    if (tag) filter["#t"] = [tag];
    if (syncedTo.current > 0) {
      // Catching up has no limit of 200, so we get as many missed posts as the relay allows.
      const since = Math.max(0, syncedTo.current - OVERLAP_SECONDS);
      filter.since = since;
      profileFilter.since = since;
      delete filter.limit;
    }

    const subscription = relay.subscribe([filter, profileFilter], {
      label: "chaupal-feed",
      eoseTimeout: EOSE_TIMEOUT_MS,
      onevent(event) {
        // The relay accepts posts dated up to 15 minutes ahead. Using such a date as it is
        // would skip everything posted between now and then, so never go past the present.
        const now = Math.floor(Date.now() / 1000);
        newest = Math.max(newest, Math.min(event.created_at, now));
        if (caughtUp) syncedTo.current = newest;

        if (event.kind === 0) {
          const profile = parseProfile(event);
          if (!profile) return;
          setProfiles((current) => {
            const old = current[event.pubkey];
            if (old && old.createdAt >= profile.createdAt) return current;
            return { ...current, [event.pubkey]: profile };
          });
        } else {
          // Skip calendar events whose start/end tags are missing, broken, or out of range.
          if (isCalendarKind(event.kind) && !parseCalendarEvent(event)) return;
          const hold = loaded.current && scrolledDown(list.current);
          // Several posts can arrive before the page changes: keep the first place we saw.
          if (hold && !anchor.current) anchor.current = firstVisiblePost(list.current!);
          setFeed((current) => receivePost(current, event, { hold, me: myKey.current }));
        }
      },
      oneose() {
        // The timeout above can still fire after the connection or this subscription is gone.
        if (!active || !relay.connected) return;
        // EOSE means all the saved posts have been sent. They come newest first, so if we
        // moved syncedTo before this and the connection dropped, we'd never ask for the
        // older ones.
        caughtUp = true;
        loaded.current = true;
        syncedTo.current = newest;
        setLoading(false);
      },
    });
    // The relay sends the current version on subscribe and after each hide or unhide.
    // An unchanged version keeps the normal incremental catch-up on reconnect.
    subscription.oncustom = ([kind, , version]) => {
      if (!active || kind !== "VISIBILITY" || !version) return;
      if (visibility.current !== null && visibility.current !== version) refresh();
      visibility.current = version;
    };
    return () => {
      active = false;
      subscription.close();
    };
  }, [relay, tag, refresh]);

  if (loading) return <p className="muted">Loading posts…</p>;
  if (posts.length === 0) return <p className="muted">No posts yet. Say hello!</p>;

  return (
    <>
      {/* No height of its own, so showing the button doesn't move the posts. */}
      <div className="new-posts">
        {waiting > 0 && (
          <button type="button" onClick={showNew}>
            <span aria-hidden="true">↑ </span>
            {newPostsLabel(waiting)}
          </button>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <section className="feed" aria-label="Posts" ref={list} tabIndex={-1}>
        {posts.map((event) => {
          const calendarEvent = parseCalendarEvent(event);
          if (calendarEvent) {
            const canEdit = Boolean(canCreateEvents && currentPubkey === event.pubkey);
            return (
              <EventCard
                key={`${event.pubkey}:${event.kind}:${calendarEvent.dTag}`}
                event={calendarEvent}
                profile={profiles[event.pubkey]}
                handle={handles.get(event.pubkey)}
                canEdit={canEdit}
                onEdit={onEditEvent}
              />
            );
          }
          return (
            <Post
              key={event.id}
              event={event}
              profile={profiles[event.pubkey]}
              handle={handles.get(event.pubkey)}
            >
              {secretKey && <Report post={event} relay={relay} secretKey={secretKey} />}
            </Post>
          );
        })}
      </section>
    </>
  );
}
