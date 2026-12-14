// Compiled by `npm run typecheck` (tests/tsconfig.json), never run: the event types hold.
import { startCall } from "../../src/index";
import type { AgentState, CallEnded, EndReason, NexaVoxaError, Transcript } from "../../src/index";

export async function typed(): Promise<void> {
  const call = await startCall({
    publicKey: "pk_abc",
    baseURL: "https://api-staging.nexavoxa.com",
  });
  call.on("transcript", (t: Transcript) => {
    const role: "user" | "agent" = t.role;
    const final: boolean = t.final;
    void role;
    void final;
  });
  call.on("agentState", (state: AgentState) => void state);
  call.on("ended", ({ reason, error }: CallEnded) => {
    const r: EndReason = reason;
    const e: NexaVoxaError | null = error;
    void r;
    void e;
  });
  call.on("userSpeaking", (speaking: boolean) => void speaking);
  call.on("connected", () => undefined);
  // @ts-expect-error not an event
  call.on("hangup", () => undefined);
  // @ts-expect-error `muted` has no payload
  call.on("muted", (x: string) => void x);
  const off: () => void = call.on("error", (e: NexaVoxaError) => void e);
  off();
  const status: "queued" | "connecting" | "connected" | "ended" = call.status;
  void status;
  await call.mute();
  await call.end();
}
