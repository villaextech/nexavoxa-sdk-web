import {
  ConnectionErrorReason,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  createLocalAudioTrack,
} from "livekit-client";
import type {
  LocalAudioTrack,
  Participant,
  RemoteParticipant,
  RemoteTrack,
  TextStreamReader,
} from "livekit-client";
import { prepareRequest, sendRequest } from "./api";
import type { CreateCallOptions, WebCall } from "./api";
import { Emitter } from "./emitter";
import { BrowserRequiredError, CallConnectionError, MicrophoneError } from "./errors";
import type { NexaVoxaError } from "./errors";
import { ATTRIBUTE_TRACK_ID, TRANSCRIPTION_TOPIC, TranscriptMerger } from "./transcripts";
import type { Transcript, TranscriptRole } from "./transcripts";

/** The agent participant's attribute that livekit-agents keeps up to date. */
const ATTRIBUTE_AGENT_STATE = "lk.agent.state";

/** Where the call is: `queued` until it starts joining, then `connecting`, `connected`, `ended`. */
export type CallStatus = "queued" | "connecting" | "connected" | "ended";

/** What the agent is doing, from livekit-agents' `lk.agent.state` attribute. */
export type AgentState = "initializing" | "idle" | "listening" | "thinking" | "speaking";

const AGENT_STATES: ReadonlySet<string> = new Set<AgentState>([
  "initializing",
  "idle",
  "listening",
  "thinking",
  "speaking",
]);

/** Why the call ended. */
export type EndReason =
  /** The agent hung up: it deleted the room (or left it). */
  | "agent_ended"
  /** You called `call.end()`, or the page was closed. */
  | "you_ended"
  /** The connection was lost and could not be resumed, or could not be made. See `error`. */
  | "network"
  /** The join token expired before the call could join (tokens last five minutes). */
  | "token_expired"
  /** The microphone stopped working or could not be sent. See `error` (a `MicrophoneError`). */
  | "microphone"
  /** The server removed this participant from the room. */
  | "removed"
  /** Anything else. See `error`. */
  | "error";

/** The `ended` event's payload. */
export interface CallEnded {
  reason: EndReason;
  /** What went wrong, when something did (also sent as an `error` event just before). */
  error: NexaVoxaError | null;
}

/** Every event a {@link Call} sends, with its payload. */
export interface CallEvents {
  /** The call is joining its room. */
  connecting: [];
  /** The call has joined: the agent's voice will play, and the microphone is being sent. */
  connected: [];
  /** The agent's state changed: `listening`, `thinking`, `speaking` (or `initializing`, `idle`). */
  agentState: [state: AgentState];
  /** An utterance was heard or updated. The same `id` comes again until `final` is true. */
  transcript: [transcript: Transcript];
  /** The visitor started (true) or stopped (false) speaking. */
  userSpeaking: [speaking: boolean];
  /** The agent started (true) or stopped (false) speaking. */
  agentSpeaking: [speaking: boolean];
  /** The microphone was muted with `call.mute()`. */
  muted: [];
  /** The microphone was unmuted with `call.unmute()`. */
  unmuted: [];
  /**
   * The browser would not start the agent's audio without a click. Show a button that calls
   * `call.startAudio()`.
   */
  audioBlocked: [];
  /** Something went wrong during the call. `ended` follows when the call cannot go on. */
  error: [error: NexaVoxaError];
  /** The call is over. Sent once. */
  ended: [ended: CallEnded];
}

/** What {@link startCall} takes: the request's options, plus where to play the agent. */
export interface StartCallOptions extends CreateCallOptions {
  /**
   * The `<audio>` element that plays the agent's voice. Without one, a hidden element is added to
   * the page for the call and removed when it ends.
   */
  audioElement?: HTMLAudioElement | undefined;
}

// DisconnectReason values from the LiveKit protocol, by number: older livekit-client releases
// lack some of the enum's names, and a missing name would compare equal to `undefined`.
const DISCONNECT = {
  UNKNOWN_REASON: 0,
  CLIENT_INITIATED: 1,
  DUPLICATE_IDENTITY: 2,
  SERVER_SHUTDOWN: 3,
  PARTICIPANT_REMOVED: 4,
  ROOM_DELETED: 5,
  STATE_MISMATCH: 6,
  JOIN_FAILURE: 7,
  MIGRATION: 8,
  SIGNAL_CLOSE: 9,
  ROOM_CLOSED: 10,
  CONNECTION_TIMEOUT: 14,
  MEDIA_FAILURE: 15,
} as const;

/**
 * Starts a voice call with the agent behind a publishable key, from a web page.
 *
 * 1. Asks for the microphone. If the visitor refuses, this rejects with a `MicrophoneError` and
 *    no call is started (nothing is charged).
 * 2. Asks the API to start the call. A refusal rejects with an `APIError` subclass (or an
 *    `OriginNotAllowedError` when the browser hides the answer).
 * 3. Returns the {@link Call}, which then joins the room: add your listeners straight away (the
 *    first event, `connecting`, comes on the next task).
 *
 * Call it from a click: browsers play sound, and some only grant the microphone, after one.
 */
export async function startCall(options: StartCallOptions): Promise<Call> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new BrowserRequiredError(
      "startCall runs in a browser only, and there is no window here (server-side rendering?). " +
        "Call it from a click handler in the page.",
    );
  }
  // Bad options throw before the visitor is asked for anything.
  const request = prepareRequest(options);
  const audioElement = options.audioElement;
  if (audioElement !== undefined && !isAudioElement(audioElement)) {
    throw new TypeError("audioElement must be an <audio> element.");
  }

  const microphone = await openMicrophone();
  let created: WebCall;
  try {
    created = await sendRequest(request, options.fetch);
  } catch (error) {
    microphone.stop();
    throw error;
  }
  return new Call(created, microphone, audioElement);
}

/**
 * A voice call in progress. Listen with `on`, and hang up with `end()`:
 *
 * ```ts
 * call.on("transcript", (t) => show(t.id, t.role, t.text));
 * call.on("ended", ({ reason }) => console.log("call over:", reason));
 * ```
 *
 * Make one with {@link startCall}.
 */
export class Call extends Emitter<CallEvents> {
  /** The call's id, `call_...`. Your server can look it up with `GET /v1/calls/{id}`. */
  readonly id: string;
  /** The agent taking the call. */
  readonly agentId: number;

  readonly #room: Room;
  readonly #microphone: LocalAudioTrack;
  readonly #url: string;
  readonly #token: string;
  readonly #expiresAt: number;
  readonly #transcripts: TranscriptMerger;
  #audioElement: HTMLAudioElement | null;
  #ownsAudioElement = false;
  #status: CallStatus = "queued";
  #agentState: AgentState | null = null;
  /** The state last sent as an `agentState` event: events wait until `connected`. */
  #agentStateSent: AgentState | null = null;
  #agentIdentity: string | null = null;
  #muted = false;
  #userSpeaking = false;
  #agentSpeaking = false;
  #ended: Promise<void> | null = null;

  /** @internal Use {@link startCall}. */
  constructor(created: WebCall, microphone: LocalAudioTrack, audioElement?: HTMLAudioElement) {
    super();
    this.id = created.id;
    this.agentId = created.agent_id;
    this.#url = created.url;
    this.#token = created.token;
    const expiresAt = Date.parse(created.expires_at);
    this.#expiresAt = Number.isNaN(expiresAt) ? Infinity : expiresAt;
    this.#microphone = microphone;
    this.#audioElement = audioElement ?? null;
    this.#room = new Room();
    this.#transcripts = new TranscriptMerger((transcript) => this.emit("transcript", transcript));
    // On the next task, so the caller can add listeners after `await startCall(...)`.
    setTimeout(() => void this.#join(), 0);
  }

  /** `queued`, `connecting`, `connected` or `ended`. */
  get status(): CallStatus {
    return this.#status;
  }

  /** What the agent is doing, or null until it has said. */
  get agentState(): AgentState | null {
    return this.#agentState;
  }

  /** Whether the microphone is muted. */
  get muted(): boolean {
    return this.#muted;
  }

  /**
   * The livekit-client `Room` underneath, for what this library does not cover (choosing the
   * microphone, audio levels). Don't connect, disconnect or publish through it.
   */
  get room(): Room {
    return this.#room;
  }

  /** Mutes the microphone. Works before the call has connected too: it joins muted. */
  mute(): Promise<void> {
    return this.#setMuted(true);
  }

  /** Unmutes the microphone. */
  unmute(): Promise<void> {
    return this.#setMuted(false);
  }

  /**
   * Hangs up. `ended` comes with the reason `you_ended` (unless the call had already ended).
   * Safe to call more than once; resolves when the connection is closed.
   */
  end(): Promise<void> {
    this.#finish("you_ended", null);
    return this.#ended ?? Promise.resolve();
  }

  /**
   * Starts the agent's audio after the browser blocked it (the `audioBlocked` event). Call it
   * from a click.
   */
  async startAudio(): Promise<void> {
    if (this.#status === "ended") return;
    await this.#room.startAudio();
  }

  /** A method, not a field check: TypeScript would keep the status it saw before an `await`. */
  #isEnded(): boolean {
    return this.#status === "ended";
  }

  async #join(): Promise<void> {
    if (this.#status !== "queued") return; // ended before it began
    const room = this.#room;
    this.#listen(room);
    this.#status = "connecting";
    this.emit("connecting");

    try {
      // No check of `expires_at` against the local clock first: a visitor's clock can be wrong.
      await room.connect(this.#url, this.#token);
    } catch (cause) {
      if (this.#isEnded()) return; // end() cancelled the connection
      this.#finish(...connectFailure(cause, this.#expiresAt));
      return;
    }
    if (this.#isEnded()) return; // end() while connecting

    this.#status = "connected";
    this.emit("connected");
    for (const participant of room.remoteParticipants.values()) this.#watch(participant);
    this.#sendAgentState();
    if (!room.canPlaybackAudio) this.emit("audioBlocked");

    try {
      await room.localParticipant.publishTrack(this.#microphone);
    } catch (cause) {
      // A room that dropped fails the publish too: its own `disconnected` event says why.
      if (this.#isEnded() || room.state !== ConnectionState.Connected) return;
      this.#finish(
        "microphone",
        new MicrophoneError("unavailable", `The microphone could not be sent: ${message(cause)}`, {
          cause,
        }),
      );
    }
  }

  #listen(room: Room): void {
    room
      .on(RoomEvent.Disconnected, (reason?: number) => this.#onDisconnected(reason))
      .on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Audio && this.#status !== "ended") {
          track.attach(this.#audio());
        }
      })
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Audio && this.#audioElement) {
          track.detach(this.#audioElement);
        }
      })
      .on(RoomEvent.ParticipantConnected, (participant: RemoteParticipant) =>
        this.#watch(participant),
      )
      .on(
        RoomEvent.ParticipantAttributesChanged,
        (changed: Record<string, string>, participant: Participant) => {
          if (participant === room.localParticipant) return;
          if (ATTRIBUTE_AGENT_STATE in changed) {
            this.#agentIdentity ??= participant.identity;
            this.#setAgentState(changed[ATTRIBUTE_AGENT_STATE]);
          }
        },
      )
      .on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
        if (this.#status === "connected" && participant.identity === this.#agentIdentity) {
          this.#finish("agent_ended", null);
        }
      })
      .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => this.#onSpeakers(speakers))
      .on(RoomEvent.AudioPlaybackStatusChanged, () => {
        if (!room.canPlaybackAudio && this.#status !== "ended") this.emit("audioBlocked");
      });
    room.registerTextStreamHandler(TRANSCRIPTION_TOPIC, (reader, from) =>
      this.#onTranscriptStream(reader, from.identity),
    );
  }

  /** Notes the agent (the participant that is an agent, or has the state attribute). */
  #watch(participant: RemoteParticipant): void {
    const state = participant.attributes[ATTRIBUTE_AGENT_STATE];
    if (participant.isAgent || state !== undefined) this.#agentIdentity ??= participant.identity;
    if (state !== undefined && participant.identity === this.#agentIdentity) {
      this.#setAgentState(state);
    }
  }

  #setAgentState(value: string | undefined): void {
    if (value === undefined || !AGENT_STATES.has(value) || this.#status === "ended") return;
    this.#agentState = value as AgentState;
    this.#sendAgentState();
  }

  #sendAgentState(): void {
    const state = this.#agentState;
    if (this.#status !== "connected" || state === null || state === this.#agentStateSent) return;
    this.#agentStateSent = state;
    this.emit("agentState", state);
  }

  #onSpeakers(speakers: Participant[]): void {
    if (this.#status === "ended") return;
    const local = this.#room.localParticipant;
    const user = speakers.some((p) => p.identity === local.identity);
    const agent = speakers.some((p) => p.identity !== local.identity);
    if (user !== this.#userSpeaking) {
      this.#userSpeaking = user;
      this.emit("userSpeaking", user);
    }
    if (agent !== this.#agentSpeaking) {
      this.#agentSpeaking = agent;
      this.emit("agentSpeaking", agent);
    }
  }

  #onTranscriptStream(reader: TextStreamReader, identity: string): void {
    if (this.#status === "ended") return;
    void this.#transcripts.read(reader, this.#roleOf(reader, identity));
  }

  /**
   * The agent sends both sides' transcripts. The visitor's carry the visitor's identity as sender,
   * and name the visitor's microphone track as the one transcribed.
   */
  #roleOf(reader: TextStreamReader, identity: string): TranscriptRole {
    const local = this.#room.localParticipant;
    if (identity === local.identity) return "user";
    const trackId = reader.info.attributes?.[ATTRIBUTE_TRACK_ID];
    if (trackId && local.trackPublications.has(trackId)) return "user";
    return "agent";
  }

  #onDisconnected(reason: number | undefined): void {
    // While joining, a failed join is also a `disconnected` (JOIN_FAILURE), sent before
    // `connect()` rejects. The rejection says more (an expired token), so it decides.
    if (this.#status === "ended" || this.#status === "connecting") return;
    const ending = endingFor(reason);
    this.#finish(ending.reason, ending.error);
  }

  async #setMuted(muted: boolean): Promise<void> {
    if (this.#status === "ended" || this.#muted === muted) return;
    this.#muted = muted;
    this.emit(muted ? "muted" : "unmuted");
    // Before the call publishes it, a muted track is published muted.
    if (muted) await this.#microphone.mute();
    else await this.#microphone.unmute();
  }

  #audio(): HTMLAudioElement {
    if (!this.#audioElement) {
      const element = document.createElement("audio");
      element.autoplay = true;
      element.hidden = true;
      element.setAttribute("data-nexavoxa-call", this.id);
      document.body.appendChild(element);
      this.#audioElement = element;
      this.#ownsAudioElement = true;
    }
    return this.#audioElement;
  }

  /** Ends the call once: reports it, then closes the connection and releases the microphone. */
  #finish(reason: EndReason, error: NexaVoxaError | null): void {
    if (this.#status === "ended") return;
    this.#status = "ended";
    this.#transcripts.close();
    this.#ended = this.#close();
    if (this.#userSpeaking) {
      this.#userSpeaking = false;
      this.emit("userSpeaking", false);
    }
    if (this.#agentSpeaking) {
      this.#agentSpeaking = false;
      this.emit("agentSpeaking", false);
    }
    if (error) this.emit("error", error);
    this.emit("ended", { reason, error });
  }

  async #close(): Promise<void> {
    const room = this.#room;
    try {
      room.unregisterTextStreamHandler(TRANSCRIPTION_TOPIC);
    } catch {
      // never registered: the call ended before it joined
    }
    try {
      await room.disconnect();
    } catch {
      // closing anyway
    }
    room.removeAllListeners();
    this.#microphone.stop();
    if (this.#audioElement) {
      if (this.#ownsAudioElement) this.#audioElement.remove();
      this.#audioElement.srcObject = null;
    }
  }
}

function endingFor(reason: number | undefined): { reason: EndReason; error: NexaVoxaError | null } {
  switch (reason) {
    case DISCONNECT.ROOM_DELETED:
    case DISCONNECT.ROOM_CLOSED:
      return { reason: "agent_ended", error: null };
    case DISCONNECT.CLIENT_INITIATED:
      return { reason: "you_ended", error: null };
    case DISCONNECT.PARTICIPANT_REMOVED:
    case DISCONNECT.DUPLICATE_IDENTITY:
      return {
        reason: "removed",
        error: new CallConnectionError("The server removed this browser from the call."),
      };
    case undefined:
    case DISCONNECT.UNKNOWN_REASON:
    case DISCONNECT.SERVER_SHUTDOWN:
    case DISCONNECT.STATE_MISMATCH:
    case DISCONNECT.MIGRATION:
    case DISCONNECT.SIGNAL_CLOSE:
    case DISCONNECT.CONNECTION_TIMEOUT:
    case DISCONNECT.MEDIA_FAILURE:
      return {
        reason: "network",
        error: new CallConnectionError("The connection to the call was lost."),
      };
    default:
      return {
        reason: "error",
        error: new CallConnectionError(`The call was disconnected (LiveKit reason ${reason}).`),
      };
  }
}

/** Opens the microphone, or explains why it can't be. */
async function openMicrophone(): Promise<LocalAudioTrack> {
  if (window.isSecureContext === false) {
    throw new MicrophoneError(
      "insecure_context",
      "The microphone needs a secure page: https, or http://localhost while you develop.",
    );
  }
  try {
    return await createLocalAudioTrack({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
  } catch (cause) {
    throw microphoneError(cause);
  }
}

function microphoneError(cause: unknown): MicrophoneError {
  const name = cause instanceof Error || isDOMException(cause) ? cause.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return new MicrophoneError(
        "denied",
        "The microphone was refused. Allow it for this site (in the address bar), then try again.",
        { cause },
      );
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return new MicrophoneError("not_found", "No microphone was found.", { cause });
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return new MicrophoneError(
        "in_use",
        "The microphone could not be started: another app may be using it.",
        { cause },
      );
    default:
      return new MicrophoneError(
        "unavailable",
        `The microphone could not be opened: ${message(cause)}`,
        { cause },
      );
  }
}

function isDOMException(value: unknown): value is DOMException {
  return typeof DOMException !== "undefined" && value instanceof DOMException;
}

function isAudioElement(value: unknown): value is HTMLAudioElement {
  return typeof HTMLAudioElement !== "undefined" && value instanceof HTMLAudioElement;
}

/** Why `room.connect` failed, as an ending. */
function connectFailure(cause: unknown, expiresAt: number): [EndReason, NexaVoxaError | null] {
  const reason = connectionErrorReason(cause);
  if (reason === ConnectionErrorReason.LeaveRequest) {
    // The server sent this browser away while it joined: its reason is the context.
    const ending = endingFor((cause as { context?: unknown }).context as number | undefined);
    return [ending.reason, ending.error];
  }
  if (reason !== ConnectionErrorReason.NotAllowed) {
    return [
      "network",
      new CallConnectionError(`The call could not connect: ${message(cause)}`, { cause }),
    ];
  }
  // The server refused the token: expired (five minutes), or not valid at all.
  if (/expired/i.test(message(cause)) || Date.now() >= expiresAt) {
    return [
      "token_expired",
      new CallConnectionError("The join token expired before the call could join.", { cause }),
    ];
  }
  return [
    "error",
    new CallConnectionError(`The server refused to join the call: ${message(cause)}`, { cause }),
  ];
}

/** The `reason` of livekit-client's `ConnectionError`, or null for any other error. */
function connectionErrorReason(error: unknown): ConnectionErrorReason | null {
  if (!(error instanceof Error) || error.name !== "ConnectionError") return null;
  const reason = (error as Error & { reason?: unknown }).reason;
  return typeof reason === "number" ? (reason as ConnectionErrorReason) : null;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
