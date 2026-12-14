import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APIConnectionError,
  APIError,
  APIResponseValidationError,
  CaptchaFailedError,
  InsufficientBalanceError,
  InternalServerError,
  NexaVoxaError,
  NotFoundError,
  OriginNotAllowedError,
  PermissionDeniedError,
  RateLimitError,
  UnprocessableEntityError,
  createCall,
} from "../../src/index";
import { errorBody, jsonFetch, webCallBody } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the request", () => {
  it("is text/plain JSON to the production API, without credentials or auth", async () => {
    const fetch = jsonFetch(201, webCallBody());
    const call = await createCall({
      publicKey: "pk_live_abc",
      turnstileToken: "ts-token",
      metadata: { page: "/pricing" },
      fetch,
    });

    expect(call.id).toBe("call_3f9c2a7d51e04b8c9a6e2d1f");
    expect(call.url).toBe("wss://livekit.example.test");
    expect(call.token).toBe("join-token");
    expect(fetch.calls).toHaveLength(1);
    const { url, init } = fetch.calls[0]!;
    expect(url).toBe("https://api.nexavoxa.com/v1/calls/web/browser");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(init.mode).toBe("cors");
    // Only CORS-safelisted headers, so the browser sends no preflight.
    expect(init.headers).toEqual({ "content-type": "text/plain;charset=UTF-8" });
    const headers = new Headers(init.headers);
    expect(headers.has("authorization")).toBe(false);
    expect(JSON.parse(String(init.body))).toEqual({
      public_key: "pk_live_abc",
      turnstile_token: "ts-token",
      metadata: { page: "/pricing" },
    });
  });

  it("sends only the key when nothing else is given", async () => {
    const fetch = jsonFetch(201, webCallBody());
    await createCall({ publicKey: "pk_abc", fetch });
    expect(JSON.parse(String(fetch.calls[0]!.init.body))).toEqual({ public_key: "pk_abc" });
  });

  it("uses baseURL, without a trailing slash", async () => {
    const fetch = jsonFetch(201, webCallBody());
    await createCall({ publicKey: "pk_abc", baseURL: "https://api-staging.nexavoxa.com/", fetch });
    expect(fetch.calls[0]!.url).toBe("https://api-staging.nexavoxa.com/v1/calls/web/browser");
  });

  it("uses the page's fetch by default", async () => {
    const fetch = jsonFetch(201, webCallBody());
    vi.stubGlobal("fetch", fetch);
    await createCall({ publicKey: "pk_abc" });
    expect(fetch.calls).toHaveLength(1);
  });

  it("refuses bad options before sending anything", async () => {
    const fetch = jsonFetch(201, webCallBody());
    await expect(createCall({ publicKey: "", fetch })).rejects.toThrow(TypeError);
    await expect(createCall({ publicKey: "nxa_live_secret", fetch })).rejects.toThrow(
      /secret API key/,
    );
    await expect(
      createCall({
        publicKey: "pk_abc",
        metadata: [] as unknown as Record<string, unknown>,
        fetch,
      }),
    ).rejects.toThrow(TypeError);
    await expect(createCall({ publicKey: "pk_abc", baseURL: "ftp://x", fetch })).rejects.toThrow(
      TypeError,
    );
    await expect(
      createCall({ publicKey: "pk_abc", metadata: { notes: "x".repeat(5000) }, fetch }),
    ).rejects.toThrow(RangeError);
    expect(fetch.calls).toHaveLength(0);
  });
});

describe("errors", () => {
  const cases: Array<{
    name: string;
    status: number;
    code: string;
    headers?: Record<string, string>;
    type: typeof APIError;
    retryAfter: number | null;
  }> = [
    { name: "unknown key", status: 404, code: "not_found", type: NotFoundError, retryAfter: null },
    {
      name: "key switched off",
      status: 403,
      code: "forbidden",
      type: PermissionDeniedError,
      retryAfter: null,
    },
    {
      name: "Turnstile refused",
      status: 403,
      code: "captcha_failed",
      type: CaptchaFailedError,
      retryAfter: null,
    },
    {
      name: "bad field",
      status: 422,
      code: "validation_error",
      type: UnprocessableEntityError,
      retryAfter: null,
    },
    {
      name: "rate limited",
      status: 429,
      code: "rate_limited",
      headers: { "retry-after": "30" },
      type: RateLimitError,
      retryAfter: 30,
    },
    {
      name: "all calls in use",
      status: 429,
      code: "concurrency_limit",
      headers: { "retry-after": "15" },
      type: RateLimitError,
      retryAfter: 15,
    },
    {
      name: "empty balance",
      status: 402,
      code: "insufficient_balance",
      type: InsufficientBalanceError,
      retryAfter: null,
    },
    {
      name: "busy",
      status: 503,
      code: "unavailable",
      headers: { "retry-after": "60" },
      type: InternalServerError,
      retryAfter: 60,
    },
  ];

  for (const c of cases) {
    it(`${c.status} ${c.code} (${c.name}) is a ${c.type.name}`, async () => {
      const fetch = jsonFetch(
        c.status,
        errorBody(c.status, c.code, `It failed: ${c.name}.`),
        c.headers,
      );
      const error = await createCall({ publicKey: "pk_abc", fetch }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(c.type);
      expect(error).toBeInstanceOf(APIError);
      expect(error).toBeInstanceOf(NexaVoxaError);
      const apiError = error as APIError;
      expect(apiError.status).toBe(c.status);
      expect(apiError.code).toBe(c.code);
      expect(apiError.requestId).toBe("req_test");
      expect(apiError.retryAfter).toBe(c.retryAfter);
      expect(apiError.apiMessage).toBe(`It failed: ${c.name}.`);
      expect(apiError.name).toBe(c.type.name);
    });
  }

  it("a captcha_failed is still a PermissionDeniedError", async () => {
    const fetch = jsonFetch(403, errorBody(403, "captcha_failed", "Solve the check."));
    const error = await createCall({ publicKey: "pk_abc", fetch }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PermissionDeniedError);
  });

  it("keeps the field errors of a 422", async () => {
    const body = errorBody(422, "validation_error", "metadata: Input should be a valid dictionary");
    (body.error as Record<string, unknown>).errors = [
      { field: "metadata", message: "Input should be a valid dictionary" },
    ];
    const error = (await createCall({ publicKey: "pk_abc", fetch: jsonFetch(422, body) }).catch(
      (e: unknown) => e,
    )) as UnprocessableEntityError;
    expect(error.errors).toEqual([
      { field: "metadata", message: "Input should be a valid dictionary" },
    ]);
  });

  it("a proxy's HTML page gives a short plain message", async () => {
    const fetch = jsonFetch(502, "<html><body><h1>502 Bad Gateway</h1></body></html>");
    const error = (await createCall({ publicKey: "pk_abc", fetch }).catch(
      (e: unknown) => e,
    )) as InternalServerError;
    expect(error).toBeInstanceOf(InternalServerError);
    expect(error.message).toBe("HTTP 502: 502 Bad Gateway");
    expect(error.code).toBeNull();
  });

  it("a blocked answer (the browser's TypeError) is reported as an origin problem", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof globalThis.fetch;
    const error = (await createCall({ publicKey: "pk_abc", fetch }).catch(
      (e: unknown) => e,
    )) as OriginNotAllowedError;
    expect(error).toBeInstanceOf(OriginNotAllowedError);
    expect(error).toBeInstanceOf(APIConnectionError);
    expect(error.origin).toBe("http://localhost:3000");
    expect(error.message).toContain("http://localhost:3000");
    expect(error.message).toContain("allowed_origins");
    expect(error.cause).toBeInstanceOf(TypeError);
  });

  it("an offline browser is a connection error, not an origin problem", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof globalThis.fetch;
    const error = await createCall({ publicKey: "pk_abc", fetch }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(APIConnectionError);
    expect(error).not.toBeInstanceOf(OriginNotAllowedError);
  });

  it("a 201 that is not a call is an APIResponseValidationError", async () => {
    const notJson = await createCall({ publicKey: "pk_abc", fetch: jsonFetch(201, "ok") }).catch(
      (e: unknown) => e,
    );
    expect(notJson).toBeInstanceOf(APIResponseValidationError);
    const noToken = await createCall({
      publicKey: "pk_abc",
      fetch: jsonFetch(201, webCallBody({ token: null, url: null })),
    }).catch((e: unknown) => e);
    expect(noToken).toBeInstanceOf(APIResponseValidationError);
  });
});
