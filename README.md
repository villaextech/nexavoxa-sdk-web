# NexaVoxa web SDK

Start a [NexaVoxa](https://nexavoxa.com) voice call from a web page, with your agent's publishable
key (`pk_...`), and follow what happens during it. No backend and no API key: the page asks the API
for a call, joins it over WebRTC with [livekit-client](https://www.npmjs.com/package/livekit-client),
sends the visitor's microphone and plays the agent.

- a ready-made [call button](#voice-widget-one-line-no-code) you paste into any website;
- or one function to start a call, and one object to listen to;
- live transcripts of both sides, one line per utterance, updated as it is heard;
- the agent's state (listening, thinking, speaking) and who is speaking now;
- mute, unmute and hang up;
- how and why the call ended;
- typed errors for every refusal: origin not allowed, Turnstile failed, rate limited, empty balance;
- ESM and CommonJS builds with types.

**Every browser call is real and billed** to the agent's owner: a publishable key has no sandbox
mode. To try the flow without a charge, start the call from your server with a sandbox API key
(`POST /v1/calls/web`, see the [Node.js SDK](https://github.com/villaextech/nexavoxa-sdk-node)).

Documentation: [Calls from a browser](https://nexavoxa.com/help/integrations/platforms/browser-calls)
covers the publishable keys, their limits and the API underneath.

## Voice widget: one line, no code

Paste this before `</body>` on your website, with your agent's publishable key:

```html
<script src="https://cdn.jsdelivr.net/npm/@nexavoxa/web@0/dist/widget.js" data-key="pk_..." async></script>
```

A button appears in the corner. It opens a small panel where the visitor starts the call, sees what
is said, mutes the microphone and hangs up. When a call can't start, the panel says why in a plain
sentence, and the browser's console tells you what to fix. The microphone is only asked for after
the visitor presses Start. The key must list your website (see [Origins and CORS](#origins-and-cors)).

### Options

Add them to the script tag. A value that isn't valid is ignored, with a warning in the console; only
a missing or wrong key, or a wrong API address, leaves the button out.

| Attribute | Value |
| --- | --- |
| `data-key` | The publishable key, `pk_...`. Required. |
| `data-title` | The name at the top of the panel, up to 80 characters. The API doesn't give the agent's name, so put it here. |
| `data-button-label` | The words on the button, up to 40 characters. Empty (`data-button-label=""`) leaves only the icon. |
| `data-greeting` | What the panel says before the call, up to 400 characters. |
| `data-color` | `#rrggbb` or `#rgb`. The text on it turns black or white, whichever reads better. Default `#2563eb`. |
| `data-position` | `right` (default) or `left`. |
| `data-bottom` | Pixels between the button and the bottom of the page, 0 to 400, for a page with something else there. Default 20. |
| `data-theme` | `light`, `dark` or `auto` (default: whichever suits the page's background). |
| `data-lang` | The language of the widget's own words: `en`, `es`, `ur` or `ar`. Default: the page's `lang`, else English. It does not change the language the agent speaks. |
| `data-turnstile-sitekey` | Your Turnstile widget's site key. Required when the key's Turnstile is on; the widget then runs the check for each call. |
| `data-base-url` | Another API address, such as `https://api-staging.nexavoxa.com`. |

### From your page's code

`window.NexaVoxaWidget` is there once the script has loaded:

```js
// Your own button, as well as the widget's. Call start() from a click: without one it only opens
// the panel, and the visitor presses Start there.
myButton.onclick = () => NexaVoxaWidget.start();

NexaVoxaWidget.open(); // also close() (a call goes on), end() (hang up) and destroy() (remove it)
```

Without `data-key` on the tag, nothing shows until your code adds the widget, which suits a tag
manager or a page that decides who sees it. The options have the same names in camelCase:

```js
const widget = NexaVoxaWidget.create({ key: "pk_...", title: "Maya", turnstileSiteKey: "0x4AAA..." });
widget.start(); // and open(), close(), end(), destroy()
```

`create` throws when the key or the API address is wrong. `NexaVoxaWidget.get("pk_...")` finds a
widget again; the methods on `NexaVoxaWidget` itself act on the first one.

- **The same tag twice**, or a script loaded again, is still one button. Tags with different keys are
  one button each, one above the other, and one call at a time.
- **Single-page apps**: the widget stays when you change page, even if the framework replaces the
  page's content, and a call goes on. To show it on some pages only, call `destroy()` when leaving
  them.
- The widget lives in a shadow root: your CSS doesn't change it, and its CSS doesn't change your page.

### What it loads

| File | Size (gzip) | When |
| --- | --- | --- |
| `widget.js` | 14 KB | With the page (`async`: it doesn't hold the page up). |
| `widget-call.js` | 168 KB | When the visitor starts a call. It holds livekit-client. |

The second file always comes at exactly the first one's version, from the same place. `@0` in the
address brings you our fixes as we release them; to choose the moment yourself, name a version
(`@0.1.0`). To host the files yourself, copy `dist/widget.js` and `dist/widget-call.js` from the npm package into one folder (with
`widget-call.LICENSES.txt`, the licences of the code inside). On another domain than the page, the
second one needs an `Access-Control-Allow-Origin` header.

### Content-Security-Policy

A site with a strict policy has to allow:

```text
script-src  https://cdn.jsdelivr.net
connect-src https://api.nexavoxa.com https://*.livekit.cloud wss://*.livekit.cloud
```

and, with Turnstile, `https://challenges.cloudflare.com` in both `script-src` and `frame-src`. No
`style-src` entry is needed. If your site sends a `Permissions-Policy`, it must not switch the
`microphone` off. In an `<iframe>`, the frame needs `allow="microphone"`.

With nonces, add yours to the tag, and still allow `https://cdn.jsdelivr.net` for the second file.

## Install

```sh
npm install @nexavoxa/web
```

## Quick start

```ts
import { startCall } from "@nexavoxa/web";

callButton.onclick = async () => {
  const call = await startCall({ publicKey: "pk_..." });
  call.on("agentState", (state) => (status.textContent = state));
  call.on("transcript", (t) => showLine(t.id, t.role, t.text)); // replace the line with this id
  call.on("ended", ({ reason }) => console.log("call over:", reason));
  hangUpButton.onclick = () => call.end();
};
```

`startCall` asks for the microphone, asks the API to start the call, and returns the `Call`, which
then joins: add your listeners straight away, as above (the first event comes on the next task).
Start calls from a click: browsers only play sound, and some only grant the microphone, after one.

Before your first call, make a publishable key for the agent and list your website in its
`allowed_origins` (see [Origins and CORS](#origins-and-cors)):

```sh
curl -X POST https://api.nexavoxa.com/v1/agents/123/web-keys \
  -H "Authorization: Bearer nxa_..." \
  -H "Content-Type: application/json" \
  -d '{"name": "Website", "allowed_origins": ["https://www.example.com", "http://localhost:5173"]}'
```

The `public_key` it returns is not a secret: it goes in your page.

## Options

```ts
const call = await startCall({
  publicKey: "pk_...",
  turnstileToken: token, // when the key's Turnstile is on, see below
  metadata: { page: location.pathname }, // stored on the call and sent in webhooks, never to the agent
  baseURL: "https://api-staging.nexavoxa.com", // default https://api.nexavoxa.com
  audioElement: document.querySelector("audio")!, // default: a hidden <audio> made for the call
  fetch: myFetch, // default: the page's fetch
});
```

The request body (key, token and metadata) may be at most 4 KB; a bigger one throws a `RangeError`
before anything is sent.

## Events

`call.on(event, listener)` returns a function that removes the listener; `call.once` hears one
event; `call.off(event, listener)` removes one.

| Event | Payload | When |
| --- | --- | --- |
| `connecting` | none | The call starts joining its room. |
| `connected` | none | It has joined: the agent's voice plays, and the microphone is being sent. |
| `agentState` | `"initializing"`, `"idle"`, `"listening"`, `"thinking"` or `"speaking"` | The agent's state changed. |
| `transcript` | `{ id, role, text, final }` | An utterance was heard, or heard better. See [Transcripts](#transcripts). |
| `userSpeaking` | `boolean` | The visitor started or stopped speaking. |
| `agentSpeaking` | `boolean` | The agent started or stopped speaking. |
| `muted`, `unmuted` | none | `call.mute()` or `call.unmute()` changed the microphone. |
| `audioBlocked` | none | The browser won't play the agent until the visitor clicks: show a button that calls `call.startAudio()`. |
| `error` | `NexaVoxaError` | Something went wrong during the call. When the call can't go on, `ended` follows. |
| `ended` | `{ reason, error }` | The call is over. Sent once. |

The call also has `call.id` (`call_...`, which your server can look up with `GET /v1/calls/{id}`),
`call.agentId`, `call.status` (`queued`, `connecting`, `connected`, `ended`), `call.agentState`
(null until the agent says) and `call.muted`.

### Transcripts

The agent transcribes both sides. Each utterance has its own `id`, and arrives several times as it
is heard: each time `text` is the whole utterance so far, and the last time `final` is true. So keep
one line per `id` and replace its text:

```ts
const lines = new Map<string, HTMLElement>();
call.on("transcript", ({ id, role, text, final }) => {
  let line = lines.get(id);
  if (!line) {
    line = document.createElement("p");
    lines.set(id, line);
    transcript.append(line);
  }
  line.textContent = `${role === "user" ? "You" : "Agent"}: ${text}`;
  line.classList.toggle("final", final);
});
```

`role` is `user` (the visitor) or `agent`.

### Mute and hang up

```ts
await call.mute(); // also before `connected`: the call then joins muted
await call.unmute();
await call.end(); // `ended` with the reason `you_ended`; safe to call twice
```

### How a call ends

| `reason` | What happened |
| --- | --- |
| `agent_ended` | The agent hung up (it closes the room), or left the call. |
| `you_ended` | You called `call.end()`, or the page was closed. |
| `network` | The connection was lost and could not be resumed, or could not be made. |
| `token_expired` | The join token expired before the call could join (tokens last five minutes). |
| `microphone` | The microphone could not be sent into the call. |
| `removed` | The server removed this browser from the call. |
| `error` | Anything else. |

For every reason except `agent_ended` and `you_ended`, `error` says what went wrong (and it was also
sent as an `error` event).

### Audio

The agent plays through a hidden `<audio>` element that the call adds to the page and removes when
it ends, or through the `audioElement` you pass. If the browser refuses to play it without a click
(the `audioBlocked` event), call `call.startAudio()` from a click.

`call.room` is the livekit-client `Room` underneath, for what this library does not cover, such as
choosing a microphone (`call.room.switchActiveDevice("audioinput", deviceId)`) or audio levels.
Don't connect, disconnect or publish through it.

## Errors

`startCall` rejects when it could not start a call. A refusal from the API starts nothing and
charges nothing.

| Error | When |
| --- | --- |
| `TypeError`, `RangeError` | Bad options: no `publicKey`, a secret `nxa_` key, `metadata` that isn't an object, a body over 4 KB. Thrown before anything is asked or sent. |
| `BrowserRequiredError` | Not in a browser (server-side rendering). |
| `MicrophoneError` | The microphone could not be opened. `reason`: `denied`, `not_found`, `in_use`, `insecure_context` (not https or localhost) or `unavailable`. It is asked for before the call is started. |
| `OriginNotAllowedError` | The browser blocked the API's answer: most likely this page's origin is not in the key's `allowed_origins`. See [Origins and CORS](#origins-and-cors). |
| `APIConnectionError` | No answer: the visitor is offline, or the connection dropped. |
| `PermissionDeniedError` | 403 `forbidden`: the key is switched off. |
| `CaptchaFailedError` | 403 `captcha_failed`: the Turnstile token is missing, not valid or already used. A subclass of `PermissionDeniedError`. |
| `NotFoundError` | 404 `not_found`: the key's agent is no longer available. |
| `UnprocessableEntityError` | 422 `validation_error`: a field is not allowed or has the wrong type (`errors` lists them). |
| `RateLimitError` | 429 `rate_limited` (too many calls for this key, or today's `daily_call_limit` is used up) or `concurrency_limit` (`max_concurrent` calls are running). `retryAfter` says how many seconds to wait. |
| `InsufficientBalanceError` | 402 `insufficient_balance`: the agent owner's balance is empty. |
| `InternalServerError` | 502 `upstream_error` (the call could not be started; try again) or 503 `unavailable` (busy; `retryAfter`). |
| `APIResponseValidationError` | The API answered with success, but not with a call to join. |

```ts
import {
  APIError,
  CaptchaFailedError,
  MicrophoneError,
  OriginNotAllowedError,
  RateLimitError,
  startCall,
} from "@nexavoxa/web";

try {
  const call = await startCall({ publicKey: "pk_...", turnstileToken });
  // ...
} catch (error) {
  if (error instanceof MicrophoneError) {
    show(error.reason === "denied" ? "Allow the microphone to talk to us." : error.message);
  } else if (error instanceof RateLimitError) {
    show(`We're busy. Try again in ${Math.ceil(error.retryAfter ?? 60)} seconds.`);
  } else if (error instanceof CaptchaFailedError) {
    turnstile.reset(widgetId); // ask for a fresh token
  } else if (error instanceof OriginNotAllowedError) {
    console.error(error.message); // a setup problem: fix the key's allowed_origins
  } else if (error instanceof APIError) {
    show("The call could not be started.");
    console.error(error.status, error.code, error.requestId);
  } else {
    throw error;
  }
}
```

Every `APIError` has `status`, `code`, `apiMessage`, `errors`, `requestId` (quote it when you
contact support), `retryAfter` (seconds, or null), `headers` and the raw `body`.

During a call, problems come as `error` events: a `CallConnectionError` (the connection could not be
made or was lost; livekit-client's error is in `cause`) or a `MicrophoneError`. Every error this
library throws or emits extends `NexaVoxaError`, apart from the `TypeError` and `RangeError` for
bad options.

## Origins and CORS

The page calls the API from your website, so the browser applies CORS:

- The key's `allowed_origins` must list the page's origin exactly: scheme, host and port (when it
  isn't the default one), such as `https://www.example.com` or `http://localhost:5173`.
  `https://example.com` and `https://www.example.com` are different origins. `http` is accepted for
  `localhost` and `127.0.0.1` only.
- The request is a CORS "simple" request: JSON sent as `text/plain`, with no custom headers and no
  cookies. The browser sends it without a preflight.
- When the origin is not allowed, the API answers without CORS headers, so the browser hides the
  answer from the page: `startCall` rejects with an `OriginNotAllowedError`, and the browser's
  console shows a CORS error. Until the API knows the key it can't know which origins to allow, so
  an unknown `public_key`, too many calls from one address and a body over 4 KB look the same to
  the page.
- A page opened from a file (`file://`) has no origin, and is always refused: serve it from a local
  web server instead.

The origin check stops other websites' visitors. It does not stop a script, which can send any
`Origin`: the key's `daily_call_limit` and `max_concurrent` (your spending limits) and, if you
switch it on, your own Turnstile do that.

## Turnstile

You can make every call through a key pass your own
[Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) check (`captcha_enabled` on the
key, with your widget's site and secret keys). The page then passes the visitor's token:

```ts
let token: string | null = null;
const widgetId = turnstile.render("#turnstile", {
  sitekey: "0x4AAAAAAA...",
  callback: (t: string) => (token = t),
  "expired-callback": () => (token = null),
});

callButton.onclick = async () => {
  try {
    const call = await startCall({ publicKey: "pk_...", turnstileToken: token ?? undefined });
    // ...
  } finally {
    turnstile.reset(widgetId); // a token works once
    token = null;
  }
};
```

A missing or refused token is a `CaptchaFailedError`, and no call starts. The step-by-step guide is
[Protect your call button with Turnstile](https://nexavoxa.com/help/integrations/platforms/turnstile).

## Server-side rendering and frameworks

The package can be imported on the server (Next.js, Nuxt, SvelteKit): only `startCall` needs a
browser, and it rejects with a `BrowserRequiredError` without one. Call it from an event handler.
In React, keep the call in a ref and end it when the component unmounts:

```tsx
import { startCall, type Call } from "@nexavoxa/web";

const callRef = useRef<Call | null>(null);
useEffect(() => () => void callRef.current?.end(), []);

async function onClick() {
  const call = await startCall({ publicKey: "pk_..." });
  callRef.current = call;
  call.on("ended", () => (callRef.current = null));
}
```

## Without the call: `createCall`

`createCall` only asks the API for the call and returns its room (`url`, `token`, `expires_at`,
`id`, ...), for when you want to join with livekit-client yourself. It takes the same options as
`startCall` (without `audioElement`) and throws the same errors. The call starts, and is billed, as
soon as it returns, whether or not anybody joins; the token lets one browser join within five
minutes.

```ts
import { createCall } from "@nexavoxa/web";

const { url, token } = await createCall({ publicKey: "pk_..." });
await room.connect(url, token);
```

## Try it

[`examples/basic.html`](./examples/basic.html) makes a real call: run `npm run build`, serve the
repository (`python3 -m http.server 8080`), open `http://localhost:8080/examples/basic.html`, and
type a publishable key whose `allowed_origins` include `http://localhost:8080`.
[`examples/widget.html`](./examples/widget.html) shows the widget the same way.

## Browsers

Current Chrome, Edge, Firefox and Safari, on desktop and mobile: the browsers livekit-client
supports. The page needs a secure context (https, or localhost) for the microphone. The build
targets ES2022; `livekit-client` (2.18 or later) is a dependency, so your bundler resolves it.

## Versioning

This is version 0.1.0, the first release. It follows [semantic versioning](https://semver.org):
while the version is 0.x, a minor release (0.2.0) may change the SDK's interface, and patch
releases (0.1.1) only fix things. Changes are listed in [CHANGELOG.md](./CHANGELOG.md).

## License

MIT
