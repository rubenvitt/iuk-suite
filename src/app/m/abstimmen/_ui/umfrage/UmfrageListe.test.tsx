// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "antd";
import { mount, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../../_actions/umfrage", () => ({ umfrageAnlegen: vi.fn() }));

const { UmfrageListe } = await import("./UmfrageListe");

afterEach(unmount);

describe("UmfrageListe: Weg zur Auswertung", () => {
  it("die Antwortzahl führt zur Auswertung, null Antworten bleiben Text", async () => {
    await mount(
      <App>
        <UmfrageListe zeilen={[
          { id: "u1", titel: "A", status: "offen", antworten: 3, frist: "—", erstellt: "01.12." },
          { id: "u2", titel: "B", status: "entwurf", antworten: 0, frist: "—", erstellt: "01.12." },
        ]} />
      </App>,
    );
    const links = queryAll<HTMLAnchorElement>("[data-rolle='auswertung-link']");
    // Tabelle und Kartenansicht rendern je einen Link; beide führen nur für u1 dorthin.
    expect(new Set(links.map((l) => `${l.textContent} ${l.getAttribute("href")}`))).toEqual(new Set(["3 /umfragen/u1/auswertung"]));
    expect(links[0].getAttribute("aria-label")).toBe("Auswertung: 3 Antworten");
  });
});
