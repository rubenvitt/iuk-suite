// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPortal } from "react-dom";
import { clickElement, mount, query, unmount } from "@/app/m/qr/_lib/test-dom";
import { Kartentabelle } from "./Kartentabelle";

type Z = { id: string; name: string };
const geoeffnet = vi.fn();
const geloescht = vi.fn();

beforeEach(async () => {
  geoeffnet.mockReset();
  geloescht.mockReset();
  await mount(
    <Kartentabelle<Z>
      rowKey="id" aria-label="Liste" zeileOeffnet leer={{ nichts: "leer" }} dataSource={[{ id: "a", name: "Anton" }]}
      onRow={() => ({ className: "eigen" })}
      columns={[
        { title: "Art", key: "art", render: () => <span data-rolle="text">frei</span> },
        { title: "Name", key: "name", render: (_, z) => <a href="#a" onClick={(e) => { e.preventDefault(); geoeffnet(e.metaKey); }}>{z.name}</a> },
        {
          title: "Aktion", key: "aktion",
          render: () => (<><button type="button" onClick={geloescht}>Löschen</button>{createPortal(<p data-rolle="menue">Menü</p>, document.body)}</>),
        },
      ]}
    />,
  );
});
afterEach(async () => { await unmount(); });

describe("zeileOeffnet (IDA-552)", () => {
  it.each(["table", "article"])("ein Klick neben den Link öffnet den Eintrag genau einmal (%s)", async (wo) => {
    await clickElement(query(`${wo} [data-rolle='text']`));
    expect(geoeffnet).toHaveBeenCalledTimes(1);
  });

  it("der Link selbst öffnet nicht doppelt, ein anderer Knopf und ein Portal öffnen nicht", async () => {
    await clickElement(query("table a"));
    expect(geoeffnet).toHaveBeenCalledTimes(1);
    await clickElement(query("table button"));
    expect(geloescht).toHaveBeenCalledTimes(1);
    await clickElement(document.body.querySelector<HTMLElement>("[data-rolle='menue']")!);
    expect(geoeffnet).toHaveBeenCalledTimes(1);
  });

  it("gibt Cmd an den Link weiter, damit ein neuer Tab aufgeht", () => {
    query("table [data-rolle='text']").dispatchEvent(new MouseEvent("click", { bubbles: true, metaKey: true }));
    expect(geoeffnet).toHaveBeenCalledWith(true);
  });

  it("behält die eigene Klasse der Zeile", () => {
    expect(query("table tr[data-row-key='a']").classList.contains("eigen")).toBe(true);
  });
});
