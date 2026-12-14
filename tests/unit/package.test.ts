import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as sdk from "../../src/index";

describe("the package", () => {
  it("VERSION matches package.json", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
    expect(sdk.VERSION).toBe(pkg.version);
  });

  it("every error class has its own name, even when minified", () => {
    const errors = Object.entries(sdk).filter(
      ([, value]) => typeof value === "function" && value.prototype instanceof Error,
    );
    expect(errors.length).toBeGreaterThan(10);
    for (const [exported, ErrorClass] of errors) {
      expect((ErrorClass as { prototype: Error }).prototype.name).toBe(exported);
    }
  });

  it("exports what the README documents", () => {
    expect(Object.keys(sdk).sort()).toEqual(
      [
        "APIConnectionError",
        "APIError",
        "APIResponseValidationError",
        "AuthenticationError",
        "BadRequestError",
        "BrowserRequiredError",
        "Call",
        "CallConnectionError",
        "CaptchaFailedError",
        "ConflictError",
        "DEFAULT_BASE_URL",
        "InsufficientBalanceError",
        "InternalServerError",
        "MicrophoneError",
        "NexaVoxaError",
        "NotFoundError",
        "OriginNotAllowedError",
        "PermissionDeniedError",
        "RateLimitError",
        "UnprocessableEntityError",
        "VERSION",
        "createCall",
        "startCall",
      ].sort(),
    );
  });
});
