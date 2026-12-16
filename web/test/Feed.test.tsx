import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Event, Relay } from "nostr-tools";
import { Feed } from "../src/components/Feed";
import { FakeRelay } from "./fakeRelay";

const NOW = 1765000000;

function post(content: string, createdAt: number): Event {
  return {
    id: content,
    pubkey: "a".repeat(64),
    created_at: createdAt,
    kind: 1,
    tags: [],
    content,
    sig: "",
  };
}

const feed = (relay: FakeRelay) => <Feed relay={relay as unknown as Relay} handles={new Map()} />;

function connectedRelay() {
  const relay = new FakeRelay();
  relay.connected = true;
  return relay;
}

/** Send these posts as the relay would, then EOSE unless told not to. */
function send(relay: FakeRelay, posts: Event[], { eose = true } = {}) {
  const [subscription] = relay.subscriptions;
  act(() => {
    posts.forEach((p) => subscription.onevent(p));
    if (eose) subscription.oneose();
  });
}

const shownPosts = () =>
  [...document.querySelectorAll(".post-content")].map((element) => element.textContent);
const sinceAskedFor = (relay: FakeRelay) => relay.subscriptions[0].filters.map((f) => f.since);

describe("Feed after a reconnect", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW * 1000 });
  });
  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, "", "/");
  });

  it("asks only for what it missed, and shows no post twice", () => {
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    expect(sinceAskedFor(first)).toEqual([undefined, undefined]);
    const quiz = post("quiz", NOW - 100);
    const movie = post("movie", NOW - 200);
    send(first, [quiz, movie]);

    first.drop();
    const second = connectedRelay();
    rerender(feed(second));
    expect(first.subscriptions[0].closed).toBe(true);
    expect(sinceAskedFor(second)).toEqual([NOW - 160, NOW - 160]);
    // The old posts stay while it catches up.
    expect(shownPosts()).toEqual(["quiz", "movie"]);

    // "lost keys" was made in the same second as the last post we had.
    send(second, [post("cricket", NOW - 50), post("lost keys", NOW - 100), quiz]);
    expect(shownPosts()).toHaveLength(4);
    expect(new Set(shownPosts())).toEqual(new Set(["cricket", "quiz", "lost keys", "movie"]));
  });

  it("keeps the tag when catching up on a hashtag page", () => {
    window.history.replaceState(null, "", "/?tag=quiz");
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    expect(first.subscriptions[0].filters).toEqual([
      { kinds: [1, 31922, 31923], "#t": ["quiz"], limit: 200 },
      { kinds: [0] },
    ]);
    send(first, [post("round one", NOW - 100)]);

    first.drop();
    const second = connectedRelay();
    rerender(feed(second));
    // Profiles have no hashtags, so only the posts are filtered by tag.
    expect(second.subscriptions[0].filters).toEqual([
      { kinds: [1, 31922, 31923], "#t": ["quiz"], since: NOW - 160 },
      { kinds: [0], since: NOW - 160 },
    ]);
    send(second, [post("round two", NOW - 50), post("round one", NOW - 100)]);
    expect(shownPosts()).toEqual(["round two", "round one"]);
  });

  it("counts posts that arrived live", () => {
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    send(first, [post("quiz", NOW - 500)]);
    send(first, [post("live", NOW - 10)], { eose: false });

    const second = connectedRelay();
    rerender(feed(second));
    expect(sinceAskedFor(second)).toEqual([NOW - 70, NOW - 70]);
  });

  it("isn't fooled by a post dated in the future", () => {
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    send(first, [post("from the future", NOW + 900)]);

    vi.setSystemTime((NOW + 600) * 1000);
    const second = connectedRelay();
    rerender(feed(second));
    expect(sinceAskedFor(second)).toEqual([NOW - 60, NOW - 60]);
  });

  it("loads everything again if the connection dropped before EOSE", () => {
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    send(first, [post("newest", NOW - 10)], { eose: false });
    first.drop();
    // nostr-tools gives up waiting for EOSE, on a connection that's already gone.
    act(() => first.subscriptions[0].oneose());

    const second = connectedRelay();
    rerender(feed(second));
    expect(sinceAskedFor(second)).toEqual([undefined, undefined]);
    send(second, [post("newest", NOW - 10), post("older", NOW - 1000)]);
    expect(shownPosts()).toEqual(["newest", "older"]);
  });

  it("asks from the same time again if it dropped while catching up", () => {
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    send(first, [post("quiz", NOW - 500)]);
    const second = connectedRelay();
    rerender(feed(second));
    send(second, [post("newest", NOW - 10)], { eose: false });
    second.drop();

    const third = connectedRelay();
    rerender(feed(third));
    expect(sinceAskedFor(third)).toEqual([NOW - 560, NOW - 560]);
  });

  it("doesn't go back to the loading message", () => {
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    expect(screen.getByText("Loading posts…")).toBeInTheDocument();
    send(first, [post("quiz", NOW)]);
    rerender(feed(connectedRelay()));
    expect(screen.queryByText("Loading posts…")).not.toBeInTheDocument();
  });
});

describe("Feed while you're reading", () => {
  // jsdom doesn't lay pages out, so this stands in: the feed starts 200 px down the page and
  // every post is 100 px tall. `scrolled` is how far down the page you've scrolled.
  const FEED_TOP = 200;
  const POST_HEIGHT = 100;
  let scrolled = 0;
  const scrollBy = vi.fn((_x: number, y: number) => (scrolled += y));
  const scrollIntoView = vi.fn();
  const me = "b".repeat(64);

  function rect(top: number, height: number) {
    return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top };
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW * 1000 });
    scrolled = 0;
    scrollBy.mockClear();
    scrollIntoView.mockClear();
    vi.stubGlobal("scrollBy", scrollBy);
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains("feed")) return rect(FEED_TOP - scrolled, 10_000) as DOMRect;
      if (this.classList.contains("post")) {
        const index = Array.from(this.parentElement!.children).indexOf(this);
        return rect(FEED_TOP + index * POST_HEIGHT - scrolled, POST_HEIGHT) as DOMRect;
      }
      return rect(0, 0) as DOMRect;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function scrollTo(y: number) {
    scrolled = y;
    fireEvent.scroll(window);
  }

  /** A feed with three posts on screen, scrolled down to the third. */
  function readingFeed(props: { currentPubkey?: string } = {}) {
    const relay = connectedRelay();
    render(<Feed relay={relay as unknown as Relay} handles={new Map()} {...props} />);
    send(relay, [post("one", NOW - 100), post("two", NOW - 200), post("three", NOW - 300)]);
    scrollTo(450);
    return relay;
  }

  const live = (relay: FakeRelay, ...posts: Event[]) => send(relay, posts, { eose: false });
  const newPostsButton = () => screen.queryByRole("button", { name: /new post/ });

  it("shows new posts straight away at the top of the feed", () => {
    const relay = connectedRelay();
    render(feed(relay));
    send(relay, [post("one", NOW - 100)]);
    live(relay, post("new", NOW));
    expect(shownPosts()).toEqual(["new", "one"]);
    expect(newPostsButton()).not.toBeInTheDocument();
  });

  it("holds new posts back when you've scrolled down, and counts them", () => {
    const relay = readingFeed();
    live(relay, post("new", NOW - 50));
    expect(shownPosts()).toEqual(["one", "two", "three"]);
    expect(newPostsButton()).toHaveTextContent("1 new post");
    expect(newPostsButton()).not.toHaveTextContent("posts");

    live(relay, post("newer", NOW - 20), post("newest", NOW - 10), post("new", NOW - 50));
    expect(newPostsButton()).toHaveTextContent("3 new posts");
    // Nothing on screen moved, so there was nothing to put back.
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("shows the new posts and scrolls up when the button is pressed with the keyboard", async () => {
    // userEvent waits on real timers between key presses.
    vi.useRealTimers();
    const user = userEvent.setup();
    const relay = readingFeed();
    live(relay, post("new", NOW - 50), post("newer", NOW - 20));

    await user.tab();
    expect(newPostsButton()).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(shownPosts()).toEqual(["newer", "new", "one", "two", "three"]);
    expect(newPostsButton()).not.toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(screen.getByRole("region", { name: "Posts" })).toHaveFocus();
  });

  it("shows your own new post straight away, without the others", () => {
    const relay = readingFeed({ currentPubkey: me });
    live(relay, post("theirs", NOW - 50), { ...post("mine", NOW), pubkey: me });
    expect(shownPosts()).toEqual(["mine", "one", "two", "three"]);
    expect(newPostsButton()).toHaveTextContent("1 new post");
    // Your post went in above what you were reading, so the page scrolled to make up for it.
    expect(scrollBy).toHaveBeenCalledWith(0, POST_HEIGHT);
  });

  it("shows a late older post without counting it, and keeps your place", () => {
    const relay = readingFeed();
    // You're reading "three". This post goes in between "one" and "two", above it.
    live(relay, post("late", NOW - 150));
    expect(shownPosts()).toEqual(["one", "late", "two", "three"]);
    expect(newPostsButton()).not.toBeInTheDocument();
    expect(scrollBy).toHaveBeenCalledWith(0, POST_HEIGHT);
  });

  it("shows the waiting posts when you scroll back up to the top by hand", () => {
    const relay = readingFeed();
    live(relay, post("new", NOW - 50));
    act(() => scrollTo(FEED_TOP - 10));
    expect(shownPosts()).toEqual(["new", "one", "two", "three"]);
    expect(newPostsButton()).not.toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("tells screen readers once a burst of posts has stopped arriving", () => {
    const relay = readingFeed();
    const status = screen.getByRole("status");
    live(relay, post("a", NOW - 50));
    act(() => vi.advanceTimersByTime(500));
    live(relay, post("b", NOW - 40));
    act(() => vi.advanceTimersByTime(500));
    live(relay, post("c", NOW - 30));
    expect(status).toBeEmptyDOMElement();

    act(() => vi.advanceTimersByTime(1000));
    expect(status).toHaveTextContent("3 new posts");
  });

  it("doesn't hold back posts that come with the first load", () => {
    const relay = connectedRelay();
    render(feed(relay));
    scrollTo(450);
    send(relay, [post("one", NOW - 100), post("two", NOW - 200)]);
    expect(shownPosts()).toEqual(["one", "two"]);
  });

  it("holds back posts caught up after a reconnect", () => {
    const first = connectedRelay();
    const { rerender } = render(feed(first));
    send(first, [post("one", NOW - 100), post("two", NOW - 200), post("three", NOW - 300)]);
    scrollTo(450);

    first.drop();
    const second = connectedRelay();
    rerender(feed(second));
    send(second, [post("missed", NOW - 30), post("one", NOW - 100)]);
    expect(shownPosts()).toEqual(["one", "two", "three"]);
    expect(newPostsButton()).toHaveTextContent("1 new post");
  });
});
