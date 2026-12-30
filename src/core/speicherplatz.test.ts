import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({ statfs: vi.fn() }));
vi.mock("node:fs/promises", async (echt) => ({ ...(await echt<typeof import("node:fs/promises")>()), statfs: fs.statfs }));

import { PLATZ_RESERVE_BYTES, platzFuerDateien } from "./speicherplatz";

beforeEach(() => { vi.stubEnv("DATA_DIR", tmpdir()); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("lässt die Reserve frei und lehnt ab, wenn sich der Platz nicht messen lässt", async () => {
  fs.statfs.mockResolvedValueOnce({ bavail: PLATZ_RESERVE_BYTES / 4096, bsize: 4096 });
  expect(await platzFuerDateien()).toBe(true);
  fs.statfs.mockResolvedValueOnce({ bavail: PLATZ_RESERVE_BYTES / 4096 - 1, bsize: 4096 });
  expect(await platzFuerDateien()).toBe(false);
  fs.statfs.mockRejectedValueOnce(new Error("EIO"));
  expect(await platzFuerDateien()).toBe(false);
});
