# Portable Stone research node: deployment candidate

Status: locally tested; not deployed or registered as a second real provider node. Eight checks pass: seven service/process tests plus an actual HTTP/restart test. The Render candidate uses its native Node runtime. An optional Dockerfile is provided but its image build is unverified: this workspace cannot access the Docker daemon socket. This is a stateless, authenticated research API, not a full Stone installation, an OS, or a replacement for the original Gold Core.

## What is ready

- `GET /healthz` exposes a small public availability descriptor.
- `POST /v1/run` requires a node-specific Bearer credential and a pinned source ID/SHA256. Inputs use existing 3000-byte source and 1000-byte JSON ceilings.
- Each explicit request runs one isolated QuickJS/WASM guest in a separate Node child process. The child does not inherit the service token or other provider environment secrets. Guest network, host files, process and packages are unavailable.
- One child can run at a time. A busy node returns 429 with no retry queue. The parent kills the child after two seconds, including startup. Interrupt, heap, stack, output and result ceilings remain. This Node variant uses the external process wall timer rather than the existing Cloudflare runner's cooperative 20-ms wall check; the deployed Cloudflare runner is unchanged.
- Successful `{state:JSON}` results can include a host-created checkpoint digest using the existing source ID/hash, empty module provenance and state format. State is at most 600 bytes. Actual HTTP testing matched the existing Cloudflare fixture digest, then restarted the service and resumed the explicitly supplied state.
- A 64-entry local request cache handles identical job replays and conflicting IDs while the process lives. It disappears on restart/eviction. Durable job deduplication, source retrieval and checkpoint storage must be performed by the coordinator. No exactly-once guarantee is provided.
- Child elapsed wall time and end-of-child RSS are measured; peak RSS, CPU time and provider quota remain unknown. A V8 old-space cap is not a process/container RSS cap.

## Deliberate compatibility boundary

The health protocol is `stateless-pinned-guest-v1`, **not** the Cloudflare `guarded-state-v1` saved-record API. Modules/import references are refused for this first adapter. The planner must hold this candidate until an explicit adapter handles source transfer, verified checkpoint extraction, authenticated result acceptance and durable bookkeeping. Matching checksum formats alone do not establish a live cross-provider pool.

Clients must verify the node's authenticated transport and expected source binding. A digest is not an authenticated sensor identity or a proof of arbitrary computation correctness. No host callback executes stored messages or resume recipes.

## Render candidate

The supplied `render.yaml` explicitly requests `plan: free`, turns off automatic deployments and asks Render to generate a dedicated `STONE_POOL_TOKEN`. It uses the native Node 22 runtime, the cloudflare root directory, the pinned dependency lockfile and `node-host/server.mjs`. The original HF/S3/OAuth/private-memory credentials are not needed and must not be copied here.

Before creation, the connected Render workspace and its actual plan, payment-method state, included bandwidth/build usage and spending controls must be inspected. The free compute plan alone does not guarantee all workspace usage is free: Render documents 750 shared instance-hours per workspace/month, idle spin-down after 15 minutes, ephemeral local files, and separate bandwidth/build limits. Without a payment method, exhausted bandwidth suspends free services; payment-enabled workspaces can incur supplemental usage charges. Do not add a card or upgrade automatically.

Do not send artificial traffic to defeat sleep. Start a job explicitly, expect a cold start, keep results outside this node and let it sleep. This is a research/hobby deployment candidate; Render recommends against production use of free instances.

Connection through the discovered Render plugin is pending. No new service, paid plan or account has been created. Account signup/verification may need the owner. Current sources:

- [Render free instances](https://render.com/docs/free)
- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
- [Hugging Face current Spaces eligibility](https://huggingface.co/docs/hub/spaces-overview): new compute-backed Docker/Gradio Spaces generally require a paid plan, even though CPU Basic has no hourly hardware charge; this is not assumed to be a zero-cost second-node option.
- [Netlify free plan credits](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/): a separate alternative requiring its own deployment adapter/account verification.

## Local verification

From the cloudflare directory with the pinned dependencies installed:

```
node node-host/test.mjs
node node-host/http-test.mjs
```

For a local HTTP server, set a fresh dedicated `STONE_POOL_TOKEN` through the environment, then run `node node-host/server.mjs`. Do not put a real token in a public URL, repository, browser bundle or console output. The image listens on the provider's `PORT` (7860 by default). The generated Render token is a deployment credential, not the identity of a model personality.

The deployment archive includes only this adapter, the three public runner/helper modules and the existing dependency manifests. It omits resident memory, private research prototypes, original model internals, storage credentials and the workspace's other backups.

## Live pilot update (2026-11-29)

This candidate is now deployed as `stone-render-01` on Render Free in Singapore. Health endpoint: https://stone-pool-node-01.onrender.com/healthz . Verified live deploy: `dep-dc672t15efls73anrvog`, runtime source commit `79313f18ef548e36adc9a92c3baedfb12f9e3dc6`. Automatic deployments remain off. The earlier candidate status above is historical; the Docker image is still unverified and was not used.

Live acceptance checked 401 without credentials, 400 for an incorrect source pin, an actual guest run and same-job cache replay. A fixed synthetic counter continued by explicit JSON-state handoff: Cloudflare value 1 → Render value 2 → Cloudflare value 3. The saved final Cloudflare run was read back intact. This is manual state transport for a pinned fixture, not automatic migration or live VM/cognitive transfer. The providers expose different APIs; checkpoint formatting compatibility does not replace coordinator adapters or authentication.

Render resource samples are now available through its metrics API; sampled usage is not a peak measurement or a remaining-quota figure. No payment method, paid compute plan, disk, database, schedule or background keepalive was added. Workspace billing/spending details still require separate account-level verification before expanding usage. Keep jobs small and deliberate. Shared registry snapshot `pool-registry-two-nodes-v1` is an immutable pool overlay, not a change to the original Star Map.
