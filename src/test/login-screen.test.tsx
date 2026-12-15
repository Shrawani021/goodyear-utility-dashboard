import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoginScreen } from "@/components/boilerwatch/login-screen";

describe("LoginScreen", () => {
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
});
