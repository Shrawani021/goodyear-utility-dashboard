import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LoginScreen } from "@/components/boilerwatch/login-screen";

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
});
