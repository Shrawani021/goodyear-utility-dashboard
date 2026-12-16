import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LoginScreen } from "@/components/boilerwatch/login-screen";
import { startDemoSession, useAuthSession } from "@/lib/apiClient";

describe("LoginScreen", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("uses utility dashboard branding for the utility variant", () => {
    render(<LoginScreen backendRequired variant="utility" />);

    expect(screen.getByText("Welcome back")).toBeInTheDocument();
    expect(screen.getByText("Asia Pacific · Utility Operations")).toBeInTheDocument();
    expect(screen.queryByText("BOILERWATCH AP")).not.toBeInTheDocument();
    expect(screen.queryByText("Your 4 Role Login IDs")).not.toBeInTheDocument();
  });

  it("keeps BoilerWatch branding by default", () => {
    render(<LoginScreen />);

    expect(screen.getByText("BOILERWATCH AP")).toBeInTheDocument();
    expect(screen.getByText("Your 4 Role Login IDs")).toBeInTheDocument();
  });

  it("shows a sign-in switch while creating a utility Viewer account", () => {
    render(<LoginScreen backendRequired variant="utility" />);

    fireEvent.click(screen.getByRole("button", { name: "Create a Viewer login ID" }));

    expect(screen.getByRole("button", { name: "Back to sign in" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Self-registration creates Viewer accounts only. Owner access requires an existing Owner account.",
      ),
    ).toBeInTheDocument();
  });

  it("opens the utility dashboard demo without requiring a backend", () => {
    render(<LoginScreen backendRequired variant="utility" />);

    fireEvent.click(screen.getByRole("button", { name: "Explore sample dashboard" }));

    expect(localStorage.getItem("bw_demo_mode")).toBe("1");
    expect(localStorage.getItem("bw_logged_in")).toBe("1");
  });

  it("shows only sample access for the public utility preview", () => {
    render(<LoginScreen backendRequired demoOnly variant="utility" />);

    expect(screen.getByText("Public demo access")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Live account sign-in is unavailable on this public preview. Open the read-only sample dashboard below.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Email (Login ID)" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Explore sample dashboard" }));
    expect(localStorage.getItem("bw_demo_mode")).toBe("1");
  });

  it("clears a saved demo login when a public page is reopened", async () => {
    startDemoSession();

    const { result } = renderHook(() => useAuthSession({ clearDemoSessionOnLoad: true }));

    await waitFor(() => expect(result.current.hydrated).toBe(true));
    expect(result.current.loggedIn).toBe(false);
    expect(localStorage.getItem("bw_demo_mode")).toBeNull();
    expect(localStorage.getItem("bw_logged_in")).toBeNull();
  });
});
