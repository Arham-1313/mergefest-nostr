import { useEffect, useState, type ReactNode } from "react";
import type { Handles } from "../lib/handles";
import { parseCalendarEvent } from "../lib/events";
import { shortKey } from "../lib/keys";
import { parseProfile } from "../lib/posts";
import { adminRequest, reasons, type Summary } from "../lib/reports";
import { EventCard } from "./EventCard";
import { Post } from "./Post";

type Props = { secretKey: Uint8Array; handles: Handles; children: ReactNode };

export function Admin({ secretKey, handles, children }: Props) {
  const [allowed, setAllowed] = useState(false);
  const [open, setOpen] = useState(false);
  const [reports, setReports] = useState<Summary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function banAuthor(pubkey: string) {
    const sure = window.confirm(
      "Ban this person? Their key can't join or post again. Their old posts stay until they're hidden.",
    );
    if (!sure) return;
    setBusy(true);
    setError("");
    try {
      const response = await adminRequest(secretKey, "bans/" + pubkey, "POST");
      if (!response.ok) throw new Error("Couldn’t ban this person.");
      const queue = await adminRequest(secretKey, "reports");
      if (!queue.ok) throw new Error("Couldn’t load reports.");
      setReports(await queue.json());
    } catch (err) {
      setReports([]);
      setError(err instanceof Error ? err.message : "Check your connection and refresh.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    adminRequest(secretKey, "reports")
      .then((response) => {
        if (active) setAllowed(response.ok);
      })
      .catch(() => {
        /* Feed stays available if the moderation API is offline. */
      });
    return () => {
      active = false;
    };
  }, [secretKey]);

  async function update(item?: Summary) {
    setBusy(true);
    setError("");
    try {
      if (item) {
        const action = item.hidden ? "unhide" : "hide";
        const response = await adminRequest(
          secretKey,
          "posts/" + item.post.id + "/" + action,
          "POST",
        );
        if (!response.ok) throw new Error("Couldn’t " + action + " this post.");
      }
      const response = await adminRequest(secretKey, "reports");
      if (!response.ok) throw new Error("Couldn’t load reports.");
      setReports(await response.json());
    } catch (err) {
      setReports([]);
      setError(err instanceof Error ? err.message : "Check your connection and refresh.");
    } finally {
      setBusy(false);
    }
  }

  // Keep the feed and composer mounted while the admin check finishes.
  if (!open)
    return (
      <>
        {allowed && (
          <button
            className="link"
            onClick={() => {
              setOpen(true);
              void update();
            }}
          >
            Review reports
          </button>
        )}
        {children}
      </>
    );
  return (
    <section aria-label="Moderation">
      <div className="tag-header">
        <h2>Reported posts</h2>
        <button className="link" disabled={busy} onClick={() => update()}>
          Refresh
        </button>
        <button className="link" onClick={() => setOpen(false)}>
          Back to feed
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {busy && <p role="status">Updating…</p>}
      {!error && !busy && !reports.length && <p className="muted">No reported posts.</p>}
      <div className="feed">
        {reports.map((item) => {
          const actions = (
            <div className="report-actions">
              <strong>
                {item.reporter_count} {item.reporter_count === 1 ? "reporter" : "reporters"}
              </strong>
              <span>
                {item.reasons
                  .map((reason) => reasons[reason as keyof typeof reasons] ?? reason)
                  .join(", ")}
              </span>
              <span className="muted">{item.hidden ? "Hidden" : "Visible"}</span>
              <button disabled={busy} onClick={() => update(item)}>
                {item.hidden ? "Unhide" : "Hide"}
              </button>
              <button disabled={busy} onClick={() => banAuthor(item.post.pubkey)}>
                Ban author
              </button>
            </div>
          );
          const handle = handles.get(item.post.pubkey);
          if (item.post.kind === 0) {
            // A profile: show what it says, not its raw JSON.
            const profile = parseProfile(item.post);
            return (
              <article key={item.post.id} className="post">
                <div className="post-body">
                  <header className="post-header">
                    <strong className="post-name">Profile</strong>
                    <span className="post-handle">
                      {handle ? `@${handle}` : shortKey(item.post.pubkey)}
                    </span>
                  </header>
                  <p className="post-content">Name: {profile?.name || "(none)"}</p>
                  {profile?.about && <p className="post-content">{profile.about}</p>}
                  {actions}
                </div>
              </article>
            );
          }
          const calendarEvent = parseCalendarEvent(item.post);
          if (calendarEvent) {
            return (
              <EventCard key={item.post.id} event={calendarEvent} handle={handle}>
                {actions}
              </EventCard>
            );
          }
          return (
            <Post key={item.post.id} event={item.post} handle={handle}>
              {actions}
            </Post>
          );
        })}
      </div>
    </section>
  );
}
