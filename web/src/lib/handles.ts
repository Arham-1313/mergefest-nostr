import { useCallback, useEffect, useState } from "react";

/** Public key -> handle, for everyone who is a member of this relay. */
export type Handles = Map<string, string>;

// The server lists its members at /.well-known/nostr.json, the standard place Nostr apps
// look to check that "meera@this-server" really is Meera's key (NIP-05). A key listed
// there gets the verified tick.
export async function fetchHandles(): Promise<Handles> {
  const response = await fetch("/.well-known/nostr.json");
  if (!response.ok) throw new Error(`nostr.json returned ${response.status}`);
  const body: { names?: Record<string, string> } = await response.json();
  const handles: Handles = new Map();
  for (const [handle, pubkey] of Object.entries(body.names ?? {})) {
    handles.set(pubkey, handle);
  }
  return handles;
}

export function useHandles(): { handles: Handles; reload: () => void } {
  const [handles, setHandles] = useState<Handles>(new Map());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchHandles()
      .then((h) => {
        if (!cancelled) setHandles(h);
      })
      // Without the list, posts just show without ticks.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { handles, reload };
}
