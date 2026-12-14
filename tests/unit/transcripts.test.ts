import { describe, expect, it } from "vitest";
import { TranscriptMerger } from "../../src/transcripts";
import type { Transcript } from "../../src/transcripts";
import { FakeTextStream } from "./helpers";

function merger(): { merger: TranscriptMerger; seen: Transcript[] } {
  const seen: Transcript[] = [];
  return { merger: new TranscriptMerger((t) => seen.push(t)), seen };
}

describe("TranscriptMerger", () => {
  it("adds up the chunks of one stream, and reports the final text once at its end", async () => {
    const { merger: m, seen } = merger();
    await m.read(
      new FakeTextStream("ST_1", { "lk.segment_id": "SG_1" }, ["Good ", "morning", "."], {
        "lk.transcription_final": "true",
      }),
      "agent",
    );
    expect(seen.map((t) => [t.text, t.final])).toEqual([
      ["Good", false],
      ["Good morning", false],
      ["Good morning.", false],
      ["Good morning.", true],
    ]);
  });

  it("a new stream for the segment replaces its text", async () => {
    const { merger: m, seen } = merger();
    await m.read(new FakeTextStream("ST_1", { "lk.segment_id": "SG_1" }, ["I want"]), "user");
    await m.read(new FakeTextStream("ST_2", { "lk.segment_id": "SG_1" }, ["I want two"]), "user");
    expect(seen.map((t) => t.text)).toEqual(["I want", "I want two"]);
    expect(seen.every((t) => t.id === "SG_1" && t.role === "user")).toBe(true);
  });

  it("a stream that opens final is reported once", async () => {
    const { merger: m, seen } = merger();
    await m.read(
      new FakeTextStream("ST_1", { "lk.segment_id": "SG_1", "lk.transcription_final": "true" }, [
        "Two ",
        "tickets.",
      ]),
      "user",
    );
    expect(seen).toEqual([{ id: "SG_1", role: "user", text: "Two tickets.", final: true }]);
  });

  it("a final stream with no text closes the segment with the text it had", async () => {
    const { merger: m, seen } = merger();
    await m.read(new FakeTextStream("ST_1", { "lk.segment_id": "SG_1" }, ["Yes"]), "user");
    await m.read(
      new FakeTextStream("ST_2", { "lk.segment_id": "SG_1", "lk.transcription_final": "true" }, []),
      "user",
    );
    expect(seen.at(-1)).toEqual({ id: "SG_1", role: "user", text: "Yes", final: true });
  });

  it("skips blank and repeated updates", async () => {
    const { merger: m, seen } = merger();
    await m.read(
      new FakeTextStream("ST_1", { "lk.segment_id": "SG_1" }, [" ", "Hi", " "]),
      "agent",
    );
    expect(seen.map((t) => t.text)).toEqual(["Hi"]);
  });

  it("without a segment id, the stream's id is the segment", async () => {
    const { merger: m, seen } = merger();
    await m.read(new FakeTextStream("ST_7", {}, ["Hello"]), "agent");
    expect(seen[0]!.id).toBe("ST_7");
  });

  it("a stream that breaks off keeps what arrived and does not reject", async () => {
    const { merger: m, seen } = merger();
    const broken = {
      info: { id: "ST_1", attributes: { "lk.segment_id": "SG_1" } },
      async *[Symbol.asyncIterator]() {
        yield "Half a";
        throw new Error("Data stream ST_1 closed abnormally");
      },
    };
    await expect(m.read(broken, "agent")).resolves.toBeUndefined();
    expect(seen.map((t) => [t.text, t.final])).toEqual([["Half a", false]]);
  });

  it("reports nothing after close()", async () => {
    const { merger: m, seen } = merger();
    m.close();
    await m.read(new FakeTextStream("ST_1", { "lk.segment_id": "SG_1" }, ["late"]), "agent");
    expect(seen).toEqual([]);
  });
});
