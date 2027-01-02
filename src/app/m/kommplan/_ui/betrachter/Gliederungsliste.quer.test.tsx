import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { baue } from "../../_lib/beispiele/bau";
import { Gliederungsliste } from "./Gliederungsliste";

it("nennt eine Querverbindung an beiden Enden", () => {
  const html = renderToStaticMarkup(<Gliederungsliste inhalt={baue({
    verbindungen: [{ id: "v1", art: "tmo", bezeichnung: "K_UE_2" }],
    stellen: [{ id: "l", titel: "Leitstelle" }, { id: "t", titel: "Trupp", eltern: "l" }],
    querverbindungen: [{ von: "t", nach: "l", verbindungId: "v1" }],
  })} />);
  expect(html).toContain("<dt>Verbunden mit</dt><dd>Trupp über Digitalfunk TMO · K_UE_2</dd>");
  expect(html).toContain("<dt>Verbunden mit</dt><dd>Leitstelle über Digitalfunk TMO · K_UE_2</dd>");
});
