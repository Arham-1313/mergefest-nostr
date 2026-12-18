import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Join } from "../src/components/Join";

describe("Join with sign-in", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async (url: string) =>
      Response.json(url === "/api/auth/status" ? { sign_in_required: true, signed_in: false } : {}),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("links to the institute sign-in when the server requires it", async () => {
    render(<Join relay={null} onReady={() => {}} />);
    const link = await screen.findByRole("link", { name: "Sign in with your institute account" });
    expect(link).toHaveAttribute("href", "/api/auth/login");
  });

  it("doesn't show the link when joining is open", async () => {
    const fetchStatus = vi.fn(async () => Response.json({ sign_in_required: false }));
    vi.stubGlobal("fetch", fetchStatus);
    render(<Join relay={null} onReady={() => {}} />);
    await act(async () => {});
    expect(fetchStatus).toHaveBeenCalledWith("/api/auth/status");
    expect(screen.queryByRole("link", { name: /institute account/ })).not.toBeInTheDocument();
  });

  it("says so instead of asking for a sign-in when this browser is already signed in", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ sign_in_required: true, signed_in: true }));
    render(<Join relay={null} onReady={() => {}} />);
    expect(
      await screen.findByText(/You're signed in with your institute account/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /institute account/ })).not.toBeInTheDocument();
  });
});
