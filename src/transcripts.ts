/** The text-stream topic the agent publishes transcripts on (livekit-agents). */
export const TRANSCRIPTION_TOPIC = "lk.transcription";
/** The same id on every update of one utterance. */
export const ATTRIBUTE_SEGMENT_ID = "lk.segment_id";
/** `"true"` on the last update of a segment. */
export const ATTRIBUTE_FINAL = "lk.transcription_final";
/** The audio track that was transcribed: the visitor's microphone, or the agent's voice. */
export const ATTRIBUTE_TRACK_ID = "lk.transcribed_track_id";

/** Who said it: the visitor (`user`) or the agent. */
export type TranscriptRole = "user" | "agent";

/** One utterance, as it is heard so far. */
export interface Transcript {
  /**
   * The segment's id. Every update of one utterance has the same id: replace the line you showed
   * for this id, don't add another.
   */
  id: string;
  /** `user` (the visitor) or `agent`. */
  role: TranscriptRole;
  /** The whole utterance so far (not just what is new). */
  text: string;
  /** True for the last update of the segment: the text will not change again. */
  final: boolean;
}

/** The parts of livekit-client's `TextStreamReader` this reads. */
export interface TranscriptStream extends AsyncIterable<string> {
  readonly info: { id: string; attributes?: Record<string, string> | undefined };
}

interface Segment {
  /** The stream whose chunks make up `text`. */
  streamId: string;
  text: string;
  /** The text last reported, to skip repeats. */
  sent: string | null;
}

/**
 * Turns the agent's transcript streams into one `Transcript` per update.
 *
 * livekit-agents sends two shapes, both keyed by `lk.segment_id`:
 * - the visitor's speech: a new short stream per update, each carrying the whole text so far, the
 *   last one marked final in its header;
 * - the agent's speech: one stream per segment whose chunks each add a little text, marked final
 *   by the attributes on its closing packet.
 *
 * So, within a stream, chunks add up; a new stream for a segment starts its text again.
 */
export class TranscriptMerger {
  readonly #emit: (transcript: Transcript) => void;
  readonly #segments = new Map<string, Segment>();
  #closed = false;

  constructor(emit: (transcript: Transcript) => void) {
    this.#emit = emit;
  }

  /** Stops reporting: streams still open are read to no effect. */
  close(): void {
    this.#closed = true;
    this.#segments.clear();
  }

  /** Reads one stream to its end, reporting each update. Never rejects. */
  async read(stream: TranscriptStream, role: TranscriptRole): Promise<void> {
    const streamId = stream.info.id;
    const segmentId = stream.info.attributes?.[ATTRIBUTE_SEGMENT_ID] || streamId;
    // A stream that opens as final holds the finished text: report it once, at its end.
    const finalFromStart = stream.info.attributes?.[ATTRIBUTE_FINAL] === "true";
    try {
      for await (const chunk of stream) {
        if (this.#closed) return;
        const segment = this.#segment(segmentId, streamId);
        segment.text += chunk;
        if (!finalFromStart) this.#send(segmentId, role, segment, false);
      }
    } catch {
      // The stream broke off (the call ended, or the sender gave up on it): keep what arrived.
      return;
    }
    if (this.#closed) return;
    // livekit-client merges the closing packet's attributes into `info` when the stream ends.
    if (stream.info.attributes?.[ATTRIBUTE_FINAL] === "true") {
      const segment = this.#segments.get(segmentId);
      if (segment) {
        this.#send(segmentId, role, segment, true);
        this.#segments.delete(segmentId);
      }
    }
  }

  #segment(segmentId: string, streamId: string): Segment {
    let segment = this.#segments.get(segmentId);
    if (!segment || segment.streamId !== streamId) {
      segment = { streamId, text: "", sent: segment?.sent ?? null };
      this.#segments.set(segmentId, segment);
    }
    return segment;
  }

  #send(id: string, role: TranscriptRole, segment: Segment, final: boolean): void {
    const text = segment.text.trim();
    if (final ? text === "" && segment.sent === null : text === "" || text === segment.sent) {
      return;
    }
    segment.sent = text;
    this.#emit({ id, role, text, final });
  }
}
