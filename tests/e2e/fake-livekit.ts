/**
 * Stands in for livekit-client in the browser tests: the parts src/call.ts uses. The microphone is
 * the browser's own (so a refusal is a real one), and `window.fakeRoom` lets a test play the agent.
 */
type Handler = (...args: never[]) => void;
type TextHandler = (reader: unknown, from: { identity: string }) => void;

export const RoomEvent = {
  Disconnected: "disconnected",
  TrackSubscribed: "trackSubscribed",
  TrackUnsubscribed: "trackUnsubscribed",
  ParticipantConnected: "participantConnected",
  ParticipantDisconnected: "participantDisconnected",
  ParticipantAttributesChanged: "participantAttributesChanged",
  ActiveSpeakersChanged: "activeSpeakersChanged",
  AudioPlaybackStatusChanged: "audioPlaybackChanged",
};
export const ConnectionState = { Connected: "connected" };
export const ConnectionErrorReason = { NotAllowed: 0, LeaveRequest: 4 };
export const Track = { Kind: { Audio: "audio" } };

export async function createLocalAudioTrack(constraints: MediaTrackConstraints) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
  const track = stream.getAudioTracks()[0]!;
  return {
    mediaStreamTrack: track,
    mute: async () => void (track.enabled = false),
    unmute: async () => void (track.enabled = true),
    stop: () => track.stop(),
  };
}

export class Room {
  state = "disconnected";
  canPlaybackAudio = true;
  remoteParticipants = new Map<string, unknown>();
  published: Array<{ mediaStreamTrack: MediaStreamTrack }> = [];
  localParticipant = {
    identity: "visitor",
    trackPublications: new Map<string, unknown>(),
    publishTrack: async (track: { mediaStreamTrack: MediaStreamTrack }) => {
      this.published.push(track);
    },
  };
  #handlers = new Map<string, Handler[]>();
  #text: TextHandler | null = null;

  constructor() {
    (window as unknown as { fakeRoom: Room }).fakeRoom = this;
  }

  on(event: string, handler: Handler): this {
    this.#handlers.set(event, [...(this.#handlers.get(event) ?? []), handler]);
    return this;
  }

  emit(event: string, ...args: unknown[]): void {
    for (const handler of this.#handlers.get(event) ?? []) handler(...(args as never[]));
  }

  removeAllListeners(): void {
    this.#handlers.clear();
  }

  registerTextStreamHandler(_topic: string, handler: TextHandler): void {
    this.#text = handler;
  }

  unregisterTextStreamHandler(): void {
    this.#text = null;
  }

  async connect(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20));
    this.state = "connected";
  }

  async disconnect(): Promise<void> {
    this.state = "disconnected";
    this.emit("disconnected", 1);
  }

  async startAudio(): Promise<void> {
    this.canPlaybackAudio = true;
  }

  // ------------------------------------------------------------ what a test can make happen

  /** The agent's state, as livekit-agents publishes it. */
  agentState(state: string): void {
    const agent = { identity: "agent", isAgent: true, attributes: { "lk.agent.state": state } };
    this.emit("participantAttributesChanged", agent.attributes, agent);
    this.emit("activeSpeakersChanged", state === "speaking" ? [agent] : []);
  }

  /** The agent's voice: a quiet tone. */
  agentVoice(): void {
    const context = new AudioContext();
    const out = context.createMediaStreamDestination();
    context.createOscillator().connect(out);
    this.emit("trackSubscribed", {
      kind: "audio",
      attach: (element: HTMLMediaElement) => {
        element.srcObject = out.stream;
        void element.play().catch(() => {});
      },
      detach: () => {},
    });
  }

  /** The browser will not play the agent until the visitor clicks. */
  blockAudio(): void {
    this.canPlaybackAudio = false;
    this.emit("audioPlaybackChanged");
  }

  /** One utterance, or a correction of it. */
  say(role: "user" | "agent", id: string, text: string, final = true): void {
    const attributes = { "lk.segment_id": id, "lk.transcription_final": String(final) };
    const reader = {
      info: { id: `${id}-${Math.random()}`, attributes },
      async *[Symbol.asyncIterator]() {
        yield text;
      },
    };
    this.#text?.(reader, { identity: role === "user" ? "visitor" : "agent" });
  }

  /** The room goes away: 5 is the agent hanging up, 14 a lost connection. */
  drop(reason: number): void {
    this.state = "disconnected";
    this.emit("disconnected", reason);
  }
}
