import { useEffect, useState } from "react";
import { Relay } from "nostr-tools";

// The relay is the Python server in server/. On your own computer it runs on port 8000.
// Using the page's own host name means it also works when you open the app from your
// phone over Wi-Fi.
export const RELAY_URL: string =
  import.meta.env.VITE_RELAY_URL || `ws://${window.location.hostname}:8000`;

/** Connect to the relay, and disconnect when the component goes away. */
export function useRelay(url: string): { relay: Relay | null; error: string } {
  const [relay, setRelay] = useState<Relay | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let connected: Relay | null = null;

    Relay.connect(url)
      .then((r) => {
        connected = r;
        if (cancelled) r.close();
        else setRelay(r);
      })
      .catch(() => {
        if (!cancelled) setError(`Can't reach the relay at ${url}. Is the server running?`);
      });

    return () => {
      cancelled = true;
      connected?.close();
    };
  }, [url]);

  return { relay, error };
}
