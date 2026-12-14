import type * as LiveKit from "livekit-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CallConnectionError,
  MicrophoneError,
  NotFoundError,
  OriginNotAllowedError,
  startCall,
} from "../../src/index";
import type { Call, CallEnded, CallEvents, NexaVoxaError, Transcript } from "../../src/index";
import {
  FakeMicrophone,
  FakeRemoteAudioTrack,
  FakeRemoteParticipant,
  FakeRoom,
  FakeTextStream,
  errorBody,
  flush,
  jsonFetch,
  webCallBody,
} from "./helpers";

const mocks = vi.hoisted(() => ({
  createLocalAudioTrack: vi.fn(),
}));

vi.mock("livekit-client", async (importOriginal) => {
  const actual = await importOriginal<typeof LiveKit>();
  const helpers = await import("./helpers");
  return {
    ...actual,
    Room: helpers.FakeRoom,
    createLocalAudioTrack: mocks.createLocalAudioTrack,
  };
});

let microphone: FakeMicrophone;

beforeEach(() => {
  FakeRoom.instances = [];
  microphone = new FakeMicrophone();
  mocks.createLocalAudioTrack.mockReset();
  mocks.createLocalAudioTrack.mockResolvedValue(microphone);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

/** Records every event a call sends, in order, as `name` or `name:payload`. */
function record(call: Call): string[] {
  const log: string[] = [];
  const names: Array<keyof CallEvents> = [
    "connecting",
    "connected",
    "agentState",
    "transcript",
    "userSpeaking",
    "agentSpeaking",
    "muted",
    "unmuted",
    "audioBlocked",
    "error",
    "ended",
  ];
  for (const name of names) {
    call.on(name, (...args: unknown[]) => {
      const [payload] = args;
      if (payload === undefined) log.push(name);
      else if (name === "ended") log.push(`ended:${(payload as CallEnded).reason}`);
      else if (name === "error") log.push(`error:${(payload as Error).name}`);
      else if (name === "transcript") {
        const t = payload as Transcript;
        log.push(`transcript:${t.role}:${t.final ? "final" : "partial"}:${t.text}`);
      } else log.push(`${name}:${String(payload)}`);
    });
  }
  return log;
}

async function started(options: Parameters<typeof startCall>[0] | null = null) {
  const call = await startCall(
    options ?? { publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) },
  );
  const log = record(call);
  await flush();
  return { call, log, room: FakeRoom.last };
}

describe("startCall", () => {
  it("connects, then publishes the microphone, in this order", async () => {
    const fetch = jsonFetch(201, webCallBody());
    const call = await startCall({ publicKey: "pk_abc", fetch });
    const log = record(call);
    expect(call.status).toBe("queued");
    expect(call.id).toBe("call_3f9c2a7d51e04b8c9a6e2d1f");
    expect(call.agentId).toBe(123);
    expect(call.agentState).toBeNull();
    // The microphone was asked for before the call was started.
    expect(mocks.createLocalAudioTrack).toHaveBeenCalledTimes(1);
    expect(mocks.createLocalAudioTrack.mock.invocationCallOrder[0]!).toBeLessThan(
      (fetch as unknown as { mock: { invocationCallOrder: number[] } }).mock
        .invocationCallOrder[0]!,
    );

    await flush();
    const room = FakeRoom.last;
    expect(log).toEqual(["connecting", "connected"]);
    expect(call.status).toBe("connected");
    expect(room.connect).toHaveBeenCalledWith("wss://livekit.example.test", "join-token");
    expect(room.published).toEqual([microphone]);
    expect(room.textHandlers.has("lk.transcription")).toBe(true);
  });

  it("plays the agent's audio in a hidden <audio> it adds, and removes it at the end", async () => {
    const { call, room } = await started();
    const track = new FakeRemoteAudioTrack();
    room.emit("trackSubscribed", track, {}, new FakeRemoteParticipant("agent-1", {}, true));
    const element = track.attached[0]!;
    expect(element).toBeInstanceOf(HTMLAudioElement);
    expect(element.hidden).toBe(true);
    expect(element.autoplay).toBe(true);
    expect(document.body.contains(element)).toBe(true);

    await call.end();
    expect(document.body.contains(element)).toBe(false);
  });

  it("plays the agent's audio in the element you give, and leaves it on the page", async () => {
    const audio = document.createElement("audio");
    document.body.appendChild(audio);
    const { call, room } = await started({
      publicKey: "pk_abc",
      audioElement: audio,
      fetch: jsonFetch(201, webCallBody()),
    });
    const track = new FakeRemoteAudioTrack();
    room.emit("trackSubscribed", track, {}, new FakeRemoteParticipant("agent-1", {}, true));
    expect(track.attach).toHaveBeenCalledWith(audio);
    await call.end();
    expect(document.body.contains(audio)).toBe(true);
    expect(document.querySelectorAll("audio")).toHaveLength(1);
  });

  it("an API refusal rejects, and releases the microphone", async () => {
    const fetch = jsonFetch(
      404,
      errorBody(404, "not_found", "No web call key with that public_key."),
    );
    await expect(startCall({ publicKey: "pk_nope", fetch })).rejects.toBeInstanceOf(NotFoundError);
    expect(microphone.stop).toHaveBeenCalled();
    expect(FakeRoom.instances).toHaveLength(0);
  });

  it("a blocked answer rejects with OriginNotAllowedError", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof globalThis.fetch;
    await expect(startCall({ publicKey: "pk_abc", fetch })).rejects.toBeInstanceOf(
      OriginNotAllowedError,
    );
    expect(microphone.stop).toHaveBeenCalled();
  });

  it("checks the options before asking for the microphone", async () => {
    await expect(startCall({ publicKey: "nxa_secret" })).rejects.toThrow(TypeError);
    expect(mocks.createLocalAudioTrack).not.toHaveBeenCalled();
  });
});

describe("the microphone", () => {
  it("a refused microphone rejects with MicrophoneError, and starts no call", async () => {
    mocks.createLocalAudioTrack.mockRejectedValue(
      new DOMException("Permission denied", "NotAllowedError"),
    );
    const fetch = jsonFetch(201, webCallBody());
    const error = (await startCall({ publicKey: "pk_abc", fetch }).catch(
      (e: unknown) => e,
    )) as MicrophoneError;
    expect(error).toBeInstanceOf(MicrophoneError);
    expect(error.reason).toBe("denied");
    expect(error.message).toMatch(/refused/);
    expect(fetch.calls).toHaveLength(0);
  });

  it.each([
    ["NotFoundError", "not_found"],
    ["NotReadableError", "in_use"],
    ["SomethingElse", "unavailable"],
  ])("%s is the reason %s", async (name, reason) => {
    mocks.createLocalAudioTrack.mockRejectedValue(new DOMException("no", name));
    const error = (await startCall({
      publicKey: "pk_abc",
      fetch: jsonFetch(201, webCallBody()),
    }).catch((e: unknown) => e)) as MicrophoneError;
    expect(error.reason).toBe(reason);
  });

  it("an insecure page has no microphone", async () => {
    vi.stubGlobal("isSecureContext", false);
    const error = (await startCall({
      publicKey: "pk_abc",
      fetch: jsonFetch(201, webCallBody()),
    }).catch((e: unknown) => e)) as MicrophoneError;
    expect(error.reason).toBe("insecure_context");
    expect(mocks.createLocalAudioTrack).not.toHaveBeenCalled();
  });

  it("a microphone that can't be sent once the call started ends it", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    let ended: CallEnded | undefined;
    call.on("ended", (e) => (ended = e));
    FakeRoom.last.localParticipant.publishTrack.mockRejectedValueOnce(
      new Error("publishing rejected"),
    );
    await flush();
    expect(log).toEqual(["connecting", "connected", "error:MicrophoneError", "ended:microphone"]);
    expect(ended?.error).toBeInstanceOf(MicrophoneError);
    expect((ended?.error as MicrophoneError).reason).toBe("unavailable");
    expect(call.status).toBe("ended");
    expect(FakeRoom.last.disconnect).toHaveBeenCalled();
    expect(microphone.stop).toHaveBeenCalled();
  });

  it("a publish that fails because the room dropped is reported as the drop", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const room = FakeRoom.last;
    room.localParticipant.publishTrack.mockImplementationOnce(async () => {
      room.state = "disconnected";
      throw new Error("engine not connected");
    });
    await flush();
    room.emit("disconnected", 9); // SIGNAL_CLOSE, after the publish failed
    expect(log).toEqual(["connecting", "connected", "error:CallConnectionError", "ended:network"]);
  });
});

describe("mute", () => {
  it("before the call connects, is remembered: the microphone is published muted", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    await call.mute();
    expect(call.muted).toBe(true);
    expect(microphone.isMuted).toBe(true);
    await flush();
    expect(FakeRoom.last.published).toEqual([microphone]);
    expect(microphone.isMuted).toBe(true);
    expect(log).toEqual(["muted", "connecting", "connected"]);
  });

  it("mute and unmute send one event per change", async () => {
    const { call, log } = await started();
    await call.mute();
    await call.mute();
    await call.unmute();
    await call.unmute();
    expect(log).toEqual(["connecting", "connected", "muted", "unmuted"]);
    expect(microphone.mute).toHaveBeenCalledTimes(1);
    expect(microphone.unmute).toHaveBeenCalledTimes(1);
    expect(call.muted).toBe(false);
  });
});

describe("events during the call", () => {
  it("agentState follows the agent's lk.agent.state attribute", async () => {
    const { call, log, room } = await started();
    const agent = new FakeRemoteParticipant("agent-1", { "lk.agent.state": "initializing" }, true);
    room.remoteParticipants.set(agent.identity, agent);
    room.emit("participantConnected", agent);
    room.emit("participantAttributesChanged", { "lk.agent.state": "listening" }, agent);
    room.emit("participantAttributesChanged", { "lk.agent.state": "listening" }, agent);
    room.emit("participantAttributesChanged", { "lk.agent.state": "thinking" }, agent);
    room.emit("participantAttributesChanged", { "lk.agent.state": "speaking" }, agent);
    room.emit("participantAttributesChanged", { other: "x" }, agent);
    room.emit("participantAttributesChanged", { "lk.agent.state": "not-a-state" }, agent);
    expect(log).toEqual([
      "connecting",
      "connected",
      "agentState:initializing",
      "agentState:listening",
      "agentState:thinking",
      "agentState:speaking",
    ]);
    expect(call.agentState).toBe("speaking");
  });

  it("reads the state of an agent already in the room when the call joins", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const agent = new FakeRemoteParticipant("agent-1", { "lk.agent.state": "listening" }, true);
    FakeRoom.last.remoteParticipants.set(agent.identity, agent);
    await flush();
    expect(log).toEqual(["connecting", "connected", "agentState:listening"]);
  });

  it("a state that arrives while joining waits for connected", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const room = FakeRoom.last;
    const agent = new FakeRemoteParticipant("agent-1", { "lk.agent.state": "initializing" }, true);
    room.connect.mockImplementationOnce(async () => {
      room.emit("participantConnected", agent);
      room.emit("participantAttributesChanged", { "lk.agent.state": "listening" }, agent);
      room.state = "connected";
    });
    await flush();
    expect(log).toEqual(["connecting", "connected", "agentState:listening"]);
    expect(call.agentState).toBe("listening");
  });

  it("userSpeaking and agentSpeaking follow the active speakers", async () => {
    const { log, room } = await started();
    const me = { identity: room.localParticipant.identity };
    const agent = new FakeRemoteParticipant("agent-1", {}, true);
    room.emit("activeSpeakersChanged", [me]);
    room.emit("activeSpeakersChanged", [me, agent]);
    room.emit("activeSpeakersChanged", [agent]);
    room.emit("activeSpeakersChanged", []);
    expect(log.slice(2)).toEqual([
      "userSpeaking:true",
      "agentSpeaking:true",
      "userSpeaking:false",
      "agentSpeaking:false",
    ]);
  });

  it("audioBlocked asks for a click; startAudio resumes", async () => {
    const { call, log, room } = await started();
    room.canPlaybackAudio = false;
    room.emit("audioPlaybackChanged", false);
    expect(log.at(-1)).toBe("audioBlocked");
    await call.startAudio();
    expect(room.startAudio).toHaveBeenCalled();
  });
});

describe("transcripts", () => {
  it("merges the visitor's updates (a stream each) and the agent's chunks", async () => {
    const { log, room } = await started();
    // The visitor: each update is a new stream with the whole text so far, sent by the agent on
    // the visitor's behalf; the last update says final in its header.
    room.sendText(
      new FakeTextStream("ST_1", { "lk.segment_id": "SG_u1", "lk.transcription_final": "false" }, [
        "Hello",
      ]),
      "visitor-1",
    );
    await flush();
    room.sendText(
      new FakeTextStream("ST_2", { "lk.segment_id": "SG_u1", "lk.transcription_final": "false" }, [
        "Hello, I'd like",
      ]),
      "visitor-1",
    );
    await flush();
    room.sendText(
      new FakeTextStream("ST_3", { "lk.segment_id": "SG_u1", "lk.transcription_final": "true" }, [
        "Hello, I'd like to book.",
      ]),
      "visitor-1",
    );
    await flush();
    // The agent: one stream for the segment, a chunk at a time, final in the closing packet.
    room.sendText(
      new FakeTextStream(
        "ST_4",
        { "lk.segment_id": "SG_a1", "lk.transcription_final": "false" },
        ["Sure", ", which", " day?"],
        { "lk.transcription_final": "true" },
      ),
      "agent-1",
    );
    await flush(6);

    expect(log.filter((l) => l.startsWith("transcript"))).toEqual([
      "transcript:user:partial:Hello",
      "transcript:user:partial:Hello, I'd like",
      "transcript:user:final:Hello, I'd like to book.",
      "transcript:agent:partial:Sure",
      "transcript:agent:partial:Sure, which",
      "transcript:agent:partial:Sure, which day?",
      "transcript:agent:final:Sure, which day?",
    ]);
  });

  it("knows the visitor's transcript by the transcribed track, whoever sent it", async () => {
    const { log, room } = await started();
    room.sendText(
      new FakeTextStream(
        "ST_1",
        {
          "lk.segment_id": "SG_u1",
          "lk.transcription_final": "true",
          "lk.transcribed_track_id": "TR_mic",
        },
        ["It's me."],
      ),
      "agent-1",
    );
    await flush();
    expect(log.at(-1)).toBe("transcript:user:final:It's me.");
  });

  it("gives every update of a segment the same id", async () => {
    const { call, room } = await started();
    const ids = new Set<string>();
    call.on("transcript", (t) => ids.add(t.id));
    room.sendText(
      new FakeTextStream("ST_9", { "lk.segment_id": "SG_x" }, ["a", "b"], {
        "lk.transcription_final": "true",
      }),
      "agent-1",
    );
    await flush(4);
    expect([...ids]).toEqual(["SG_x"]);
  });
});

describe("ending", () => {
  it("the agent deleting the room ends the call: agent_ended", async () => {
    const { call, log, room } = await started();
    let ended: CallEnded | undefined;
    call.on("ended", (e) => (ended = e));
    room.emit("disconnected", 5); // ROOM_DELETED
    expect(log.at(-1)).toBe("ended:agent_ended");
    expect(ended).toEqual({ reason: "agent_ended", error: null });
    expect(call.status).toBe("ended");
    await flush();
    expect(microphone.stop).toHaveBeenCalled();
  });

  it("the agent leaving the room ends the call: agent_ended", async () => {
    const { log, room } = await started();
    const agent = new FakeRemoteParticipant("agent-1", { "lk.agent.state": "listening" }, true);
    room.emit("participantConnected", agent);
    room.emit("participantDisconnected", agent);
    expect(log.at(-1)).toBe("ended:agent_ended");
    expect(room.disconnect).toHaveBeenCalled();
  });

  it("someone else leaving does not end it", async () => {
    const { log, room } = await started();
    room.emit("participantDisconnected", new FakeRemoteParticipant("observer"));
    expect(log).toEqual(["connecting", "connected"]);
  });

  it("end() ends it once, with you_ended, and is safe to call twice", async () => {
    const { call, log, room } = await started();
    await call.end();
    await call.end();
    expect(log.filter((l) => l.startsWith("ended"))).toEqual(["ended:you_ended"]);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
    expect(room.textHandlers.size).toBe(0);
    expect(room.listenerCount("disconnected")).toBe(0);
    // Nothing more after the end.
    await call.mute();
    expect(log.at(-1)).toBe("ended:you_ended");
  });

  it("end() before the call joined: it never connects", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    await call.end();
    await flush();
    expect(log).toEqual(["ended:you_ended"]);
    expect(FakeRoom.last.connect).not.toHaveBeenCalled();
    expect(microphone.stop).toHaveBeenCalled();
  });

  it("end() while connecting cancels the connection quietly", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const room = FakeRoom.last;
    let fail: (error: Error) => void = () => {};
    room.connect.mockImplementationOnce(() => new Promise<void>((_, reject) => (fail = reject)));
    await new Promise((resolve) => setTimeout(resolve, 0)); // joining now
    expect(call.status).toBe("connecting");
    void call.end();
    fail(new Error("cancelled"));
    await flush();
    expect(log).toEqual(["connecting", "ended:you_ended"]);
    expect(room.localParticipant.publishTrack).not.toHaveBeenCalled();
  });

  it("a lost connection ends it: network, with an error", async () => {
    const { log, room } = await started();
    room.emit("disconnected", 9); // SIGNAL_CLOSE
    expect(log.slice(-2)).toEqual(["error:CallConnectionError", "ended:network"]);
  });

  it("a connection that can't be made ends it: network", async () => {
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const errors: NexaVoxaError[] = [];
    call.on("error", (e) => errors.push(e));
    FakeRoom.last.connect.mockRejectedValueOnce(new Error("could not establish signal connection"));
    await flush();
    expect(log).toEqual(["connecting", "error:CallConnectionError", "ended:network"]);
    expect(errors[0]).toBeInstanceOf(CallConnectionError);
    expect((errors[0]!.cause as Error).message).toMatch(/signal connection/);
  });

  it("an expired token ends it: token_expired", async () => {
    const lk = await import("livekit-client");
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const refused = Object.assign(new Error("token is expired (exp)"), {
      name: "ConnectionError",
      reason: lk.ConnectionErrorReason.NotAllowed,
      status: 401,
    });
    const room = FakeRoom.last;
    // As livekit-client does: `disconnected` with JOIN_FAILURE first, then connect() rejects.
    room.connect.mockImplementationOnce(async () => {
      room.emit("disconnected", 7);
      throw refused;
    });
    await flush();
    expect(log).toEqual(["connecting", "error:CallConnectionError", "ended:token_expired"]);
  });

  it("a token the server refuses for another reason ends it: error", async () => {
    const lk = await import("livekit-client");
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const refused = Object.assign(new Error("invalid token"), {
      name: "ConnectionError",
      reason: lk.ConnectionErrorReason.NotAllowed,
      status: 401,
    });
    FakeRoom.last.connect.mockRejectedValueOnce(refused);
    await flush();
    expect(log).toEqual(["connecting", "error:CallConnectionError", "ended:error"]);
  });

  it("a room deleted while joining ends it: agent_ended", async () => {
    const lk = await import("livekit-client");
    const call = await startCall({ publicKey: "pk_abc", fetch: jsonFetch(201, webCallBody()) });
    const log = record(call);
    const leave = Object.assign(new Error("server left"), {
      name: "ConnectionError",
      reason: lk.ConnectionErrorReason.LeaveRequest,
      context: 5, // ROOM_DELETED
    });
    FakeRoom.last.connect.mockRejectedValueOnce(leave);
    await flush();
    expect(log).toEqual(["connecting", "ended:agent_ended"]);
  });

  it("a speaking flag still up is put down before ended", async () => {
    const { log, room } = await started();
    room.emit("activeSpeakersChanged", [new FakeRemoteParticipant("agent-1", {}, true)]);
    room.emit("disconnected", 5);
    expect(log.slice(-2)).toEqual(["agentSpeaking:false", "ended:agent_ended"]);
  });

  it("a listener that throws does not stop the others", async () => {
    const reported: unknown[] = [];
    vi.stubGlobal("reportError", (e: unknown) => reported.push(e));
    const { call, room } = await started();
    const seen: string[] = [];
    call.on("ended", () => {
      throw new Error("listener bug");
    });
    call.on("ended", (e) => seen.push(e.reason));
    room.emit("disconnected", 5);
    expect(seen).toEqual(["agent_ended"]);
    expect(reported).toHaveLength(1);
  });

  it("once() hears one event; the function on() returns removes the listener", async () => {
    const { call } = await started();
    const muted: number[] = [];
    const off = call.on("muted", () => muted.push(1));
    call.once("unmuted", () => muted.push(2));
    await call.mute();
    await call.unmute();
    off();
    await call.mute();
    await call.unmute();
    expect(muted).toEqual([1, 2]);
  });
});
