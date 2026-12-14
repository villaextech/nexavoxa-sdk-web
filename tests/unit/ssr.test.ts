// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BrowserRequiredError, NexaVoxaError, createCall, startCall } from "../../src/index";
import { jsonFetch, webCallBody } from "./helpers";

describe("outside a browser (server-side rendering)", () => {
  it("the module loads", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof startCall).toBe("function");
  });

  it("startCall rejects with BrowserRequiredError and sends nothing", async () => {
    const fetch = jsonFetch(201, webCallBody());
    const error = await startCall({ publicKey: "pk_abc", fetch }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BrowserRequiredError);
    expect(error).toBeInstanceOf(NexaVoxaError);
    expect((error as Error).message).toMatch(/browser only/);
    expect(fetch.calls).toHaveLength(0);
  });

  it("createCall still works (it is only a request)", async () => {
    const fetch = jsonFetch(201, webCallBody());
    const call = await createCall({ publicKey: "pk_abc", fetch });
    expect(call.token).toBe("join-token");
  });
});
