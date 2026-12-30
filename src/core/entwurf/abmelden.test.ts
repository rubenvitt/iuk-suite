// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ signOut }));

import { ladeEntwurf, speichereEntwurf, vergissFluechtig } from "./ablage";
import { meldeAb, RUECKMELDUNG_ENTWURF } from "./abmelden";

beforeEach(() => {
  signOut.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  vergissFluechtig();
  speichereEntwurf("m:a", { stand: { a: 1 }, geaendert: Date.now(), pfad: "/", sendung: null });
  sessionStorage.setItem(`${RUECKMELDUNG_ENTWURF}:k-1`, "{}");
  sessionStorage.setItem("anderes", "x");
});

describe("meldeAb (IDA-509)", () => {
  it("beendet die Sitzung und nimmt Entwürfe und Feedback-Entwurf vom Gerät", async () => {
    await meldeAb();
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/api/auth/oidc-signout" });
    expect(localStorage.length).toBe(0);
    expect(Object.keys(sessionStorage)).toEqual(["anderes"]);
  });

  it("lässt die Eingaben stehen, wenn das Abmelden scheitert", async () => {
    signOut.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(meldeAb()).rejects.toThrow();
    expect(ladeEntwurf("m:a")).not.toBeNull();
  });
});
