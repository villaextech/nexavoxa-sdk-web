# Changelog

All notable changes to the `@nexavoxa/web` npm package. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package uses
[semantic versioning](https://semver.org).

## 0.1.0 - Unreleased

The first release.

### Added

- `startCall({ publicKey, turnstileToken?, metadata?, baseURL?, audioElement?, fetch? })`: asks for
  the microphone, starts a browser call with a publishable key (`POST /v1/calls/web/browser`, sent
  as `text/plain` JSON so the browser sends no preflight), joins it with livekit-client, publishes
  the microphone and plays the agent.
- `Call`, a typed event emitter: `connecting`, `connected`, `agentState`, `transcript`,
  `userSpeaking`, `agentSpeaking`, `muted`, `unmuted`, `audioBlocked`, `error` and `ended` (with
  the reason: `agent_ended`, `you_ended`, `network`, `token_expired`, `microphone`, `removed`,
  `error`). `mute()` (also before the call connects), `unmute()`, `end()` (safe to call twice),
  `startAudio()`, and `id`, `agentId`, `status`, `agentState`, `muted`, `room`.
- Transcripts of both sides from the agent's `lk.transcription` text streams, merged into one
  update per utterance (`id`, `role`, `text`, `final`).
- `createCall`: the API request only.
- Typed errors: an `APIError` subclass per status (with `CaptchaFailedError` for 403
  `captcha_failed`, and `retryAfter` on 429 and 503), `OriginNotAllowedError` when the browser
  hides a refusal (an origin missing from the key's `allowed_origins`), `MicrophoneError` with a
  `reason`, `CallConnectionError`, and `BrowserRequiredError` under server-side rendering.
- ESM and CommonJS builds with type declarations; `livekit-client` 2.18 or later as a dependency.
- The voice widget, `dist/widget.js`: one script tag with `data-key="pk_..."` puts a call button on any
  website, with a panel for the call's state, the transcript, mute, hang up and a plain sentence for
  each failure. Options as `data-*` attributes or through `window.NexaVoxaWidget`; its own words in
  English, Spanish, Urdu and Arabic; your Turnstile when the key asks for it. livekit-client comes in
  a second file, `dist/widget-call.js`, only when a visitor starts a call.
- `examples/basic.html` and `examples/widget.html`, pages that make a real call.
