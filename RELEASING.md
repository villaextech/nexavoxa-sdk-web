# Releasing

The library publishes to npm as `@nexavoxa/web` from GitHub Actions when a tag `vX.Y.Z` is pushed:
the tag runs `publish.yml`. No token is stored: npm trusts this repository's workflow through
OpenID Connect ("trusted publishing"), and each release carries a provenance record that links it
to the run.

The publish workflow refuses a tag whose commit is not on `main`, and a tag that does not match
the package version. It runs every check, packs once, and publishes exactly that tarball from a
second job that never installs the code's dependencies.

NexaVoxa has three other libraries, each released from its own repository the same way (a
version tag, checks, then an approved publish job):

| Library | Package | Repository |
| --- | --- | --- |
| Node.js | [`nexavoxa` on npm](https://www.npmjs.com/package/nexavoxa) | `villaextech/nexavoxa-sdk-node` |
| Python | [`nexavoxa` on PyPI](https://pypi.org/project/nexavoxa/) | `villaextech/nexavoxa-sdk-python` |
| .NET | [`NexaVoxa` on NuGet](https://www.nuget.org/packages/NexaVoxa) | `villaextech/nexavoxa-sdk-dotnet` |

This one differs from them: it runs in browsers, and it wraps a single API route
(`POST /v1/calls/web/browser`) plus the agent's room protocol, not the whole REST API. It has no
copy of the OpenAPI document.

## One-time setup

### 1. The GitHub repository

- It is public, with `main` as the default branch.
- Protect `main`: pull requests only, with the checks from `ci.yml` required (`Node 20`,
  `Node 22`, `Node 24`, `Package checks` and `Widget in a browser`).
- Settings → Environments: create `npm`. In it:
  - Required reviewers: at least one maintainer, so every publish waits for a click.
  - Deployment branches and tags → Selected: add a tag rule, `v*`.
- Optional: a tag ruleset so only maintainers can create `v*` tags.

### 2. npm (the package must exist before npm can trust a workflow)

The package is scoped, so the npm organisation `nexavoxa` must exist first (npmjs.com → Add
Organization; the free plan allows public packages), with the publishing maintainer as a member.
`publishConfig.access` is `public`, so the scoped package is published public.

npm cannot attach a trusted publisher to a package name that has never been published, so the
first version is published once by hand. Use a pre-release so it never becomes the version
people get by default:

```sh
# On a clean checkout of main, logged in to npm (npm login) with two-factor authentication on.
npm ci --ignore-scripts
npm version 0.0.1-bootstrap.0 --no-git-tag-version
npm run build
npm publish --access public --tag bootstrap
git checkout -- package.json package-lock.json
```

Then, on npmjs.com → the `@nexavoxa/web` package → Settings:

1. Trusted publishing → GitHub Actions:
   - Organisation or user, and repository: the GitHub organisation or user that owns the
     repository, and the repository's name
   - Workflow filename: `publish.yml`
   - Environment name: `npm`
2. **Push the first real tag (`v0.1.0`) within 2 days.** A new trusted-publisher setting that has
   not published within 2 days expires and has to be created again.
3. After that release works: Publishing access → "Require two-factor authentication and disallow
   tokens", and deprecate the bootstrap version:
   `npm deprecate @nexavoxa/web@0.0.1-bootstrap.0 "Bootstrap release; install the latest version."`

## Each release

1. On a branch, set the new version: `npm version X.Y.Z --no-git-tag-version`, and the same
   version in `src/version.ts` (a unit test checks they match).
2. Add the release to `CHANGELOG.md`, with its date.
3. Open a pull request to `main`. Merge it once the checks pass.
4. Make a real call with `examples/basic.html` against staging (a staging `pk_` key whose
   `allowed_origins` include `http://localhost:8080`): the agent answers, both sides'
   transcripts show, mute works, and hanging up from either side ends the call. Do the same with
   `examples/widget.html`.
5. Tag the merge commit on `main` and push the tag:

   ```sh
   git switch main && git pull
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

6. In the Actions tab, open the publish run. The `build` job runs every check. Approve the
   `publish` job when it asks (that is the environment's reviewer step).
7. Check the package page: the new version, and its provenance (npm shows "Provenance").
8. Check that the widget's address serves the new version. Websites use
   `https://cdn.jsdelivr.net/npm/@nexavoxa/web@0/dist/widget.js`, so **every 0.x release reaches them
   without a change on their side**, in about a week at most (jsDelivr and browsers cache a version
   range; to hurry it, purge the address at <https://www.jsdelivr.com/tools/purge>). So no 0.x release may
   rename or drop a `data-*` attribute or a `NexaVoxaWidget` method.

A published version can never be replaced on npm. If a release is wrong, fix it and release the
next patch version.

## When the API or the agent changes

- **The browser call route** (`POST /v1/calls/web/browser`, in the API repository's
  `backend/api/endpoints/public_web_call_endpoints.py`): a new body field, response field or
  refusal code needs a change here, in `src/api.ts` and `src/errors.ts`, with tests. The Node,
  Python and .NET libraries wrap the same route (`calls.createBrowser`, `calls.create_browser`,
  `Calls.CreateBrowserAsync`); keep them in step.
- **The agent's room protocol** (livekit-agents): transcripts on the `lk.transcription` text
  stream topic (`lk.segment_id`, `lk.transcription_final`, `lk.transcribed_track_id`), the agent's
  `lk.agent.state` attribute, and the agent ending a call by deleting the room. After a
  livekit-agents upgrade on the agent, make a real call before the next release.
- **livekit-client**: the dependency range starts at 2.18. A new major version needs a release
  here; the unit tests mock the `Room`, so check a real call too. The widget bundles the version in
  `package-lock.json`, so a security fix in livekit-client needs a release here as well.
