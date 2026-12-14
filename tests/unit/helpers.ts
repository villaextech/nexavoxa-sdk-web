import { EventEmitter } from "node:events";
import { vi } from "vitest";

/** A 201 from POST /v1/calls/web/browser. */
export function webCallBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "call_3f9c2a7d51e04b8c9a6e2d1f",
    object: "call",
    direction: "web",
    status: "queued",
    agent_id: 123,
    url: "wss://livekit.example.test",
    token: "join-token",
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    room_name: "room-web-8e1d4c2b",
    sandbox: false,
    ...overrides,
  };
}

export interface RecordedRequest {
  url: string;
  init: RequestInit;
}

/** A fetch that answers every request with one JSON response, and records what it was sent. */
export function jsonFetch(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): typeof fetch & { calls: RecordedRequest[] } {
  const calls: RecordedRequest[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  });
  return Object.assign(fn as unknown as typeof fetch, { calls });
}

/** A public API error body. */
export function errorBody(status: number, code: string, message: string): Record<string, unknown> {
  return { error: { code, message, status, request_id: "req_test" }, detail: message };
}

/** The microphone track `createLocalAudioTrack` gives (the parts the SDK uses). */
export class FakeMicrophone {
  isMuted = false;
  stopped = false;
  sid: string | undefined;
  mute = vi.fn(async () => {
    this.isMuted = true;
    return this;
  });
  unmute = vi.fn(async () => {
    this.isMuted = false;
    return this;
  });
  stop = vi.fn(() => {
    this.stopped = true;
  });
}

export class FakeRemoteParticipant {
  constructor(
    readonly identity: string,
    public attributes: Record<string, string> = {},
    readonly isAgent = false,
  ) {}
}

/** An audio track the room subscribes to (the agent's voice). */
export class FakeRemoteAudioTrack {
  readonly kind = "audio";
  attached: HTMLMediaElement[] = [];
  attach = vi.fn((element: HTMLMediaElement) => {
    this.attached.push(element);
    return element;
  });
  detach = vi.fn((element: HTMLMediaElement) => {
    this.attached = this.attached.filter((e) => e !== element);
    return element;
  });
}

/** A text stream as livekit-client hands it to a handler: async chunks, then trailer attributes. */
export class FakeTextStream {
  readonly info: { id: string; attributes: Record<string, string> };
  #chunks: string[];
  #trailer: Record<string, string>;

  constructor(
    id: string,
    attributes: Record<string, string>,
    chunks: string[],
    trailer: Record<string, string> = {},
  ) {
    this.info = { id, attributes: { ...attributes } };
    this.#chunks = chunks;
    this.#trailer = trailer;
  }

  async *[Symbol.asyncIterator](): AsyncIterator<string> {
    for (const chunk of this.#chunks) {
      await Promise.resolve();
      yield chunk;
    }
    // livekit-client merges the trailer's attributes into `info` when the stream closes.
    this.info.attributes = { ...this.info.attributes, ...this.#trailer };
  }
}

type TextHandler = (reader: FakeTextStream, from: { identity: string }) => void;

/** Stands in for livekit-client's Room. */
export class FakeRoom extends EventEmitter {
  static instances: FakeRoom[] = [];
  static get last(): FakeRoom {
    const room = FakeRoom.instances.at(-1);
    if (!room) throw new Error("no room was made");
    return room;
  }

  readonly options: unknown;
  canPlaybackAudio = true;
  state = "disconnected";
  remoteParticipants = new Map<string, FakeRemoteParticipant>();
  textHandlers = new Map<string, TextHandler>();
  published: FakeMicrophone[] = [];
  localParticipant = {
    identity: "visitor-1",
    trackPublications: new Map<string, unknown>(),
    publishTrack: vi.fn(async (track: FakeMicrophone) => {
      track.sid = "TR_mic";
      this.published.push(track);
      this.localParticipant.trackPublications.set("TR_mic", { trackSid: "TR_mic", track });
      return { trackSid: "TR_mic" };
    }),
  };
  /** Replace to make `connect` fail or hang. */
  connect = vi.fn(async (_url: string, _token: string): Promise<void> => {
    this.state = "connected";
  });
  disconnect = vi.fn(async (): Promise<void> => {
    this.state = "disconnected";
    this.emit("disconnected", 1); // CLIENT_INITIATED
  });
  startAudio = vi.fn(async () => {});

  constructor(options?: unknown) {
    super();
    this.options = options;
    FakeRoom.instances.push(this);
  }

  registerTextStreamHandler(topic: string, handler: TextHandler): void {
    if (this.textHandlers.has(topic)) throw new Error(`a handler for ${topic} is already set`);
    this.textHandlers.set(topic, handler);
  }

  unregisterTextStreamHandler(topic: string): void {
    this.textHandlers.delete(topic);
  }

  /** The agent sends a transcript stream. */
  sendText(stream: FakeTextStream, identity: string): void {
    const handler = this.textHandlers.get("lk.transcription");
    if (!handler) throw new Error("no lk.transcription handler");
    handler(stream, { identity });
  }
}

/** Lets timers and promise chains run (the call joins on the next task). */
export async function flush(times = 3): Promise<void> {
  for (let i = 0; i < times; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
