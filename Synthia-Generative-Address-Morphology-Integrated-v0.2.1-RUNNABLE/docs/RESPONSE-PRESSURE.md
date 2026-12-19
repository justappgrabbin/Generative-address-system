# Klein response pressure (local voice integration)

This adds a language-proposal constraint to the existing Synthia Generative Assembly. It creates no parallel swarm, new semantic address authority, fabricated observations, or model weight changes. It is opt-in at the host level; the unconfigured native chat behavior remains intact.

## Actual execution order

1. The existing live Klein runtime jointly probes AutoLing (syntax) and DISEMINER (extracted relations) on the user input.
2. The existing chat/Klein contact loop runs on the same assembly. Its real witness is required before a model can generate.
3. A locally supplied language provider proposes a candidate with the witnessed context. The provider is not granted action tools.
4. The same Klein runtime probes the candidate using AutoLing and DISEMINER, with generated content explicitly tagged as unobserved.
5. Extracted, normalized subject/predicate/object triples become named membership features for the existing `klein-analogy` automaton. Its native XOR ATO solves A:B::empty:D, producing the symmetric difference. No ATO invocation is needed when both feature sets are empty.
6. An experimental response policy penalizes the proportion of newly introduced extracted claims and an exact echo of the user's message. The model receives the previous candidate's measured resistance before its next attempt. The selected candidate has the highest adjusted score (provider score minus pressure where comparable scores were supplied; otherwise structural penalty only).
7. Failed/rejected candidates cannot be released. If none pass, the response is explicitly blocked with no silent native-voice fallback. Both Morph and Klein chat routes share the gate. Morph's outward pass records the selected wording. Actual source and candidate witnesses remain in the existing Klein ledger; candidates are not promoted into factual observations.

Every turn returns `responsePressure` with witness IDs, the actual ATO delta, candidate penalty, selection, and status. The host configuration is fixed across both modes; request data cannot turn off the plug. The host can change the candidate count and penalty strength in the assembly constructor. Both defaults (2, 1) are experimental policy choices.

## Local use

Start the owner's existing CPU llama-server with a valid local GGUF at port 8080; then from the runnable directory:

```sh
SYNTHIA_LOCAL_LLAMA_PORT=8080 npm run start:generative
```

Send messages through the existing `/api/chat` route with mode `morph` or `klein`. The adapter uses only explicit loopback HTTP, disables redirects and rejects empty/failed generations. No remote service, API key or model download is required by this change. The original Communication route remains separately owned and is not made into a gated route.

Use directly with a host-owned provider:

```js
import { SynthiaGenerativeAssembly } from './src/synthia-generative-assembly.mjs';
import { localPressureVoice } from './src/response-pressure.mjs';
const assembly = new SynthiaGenerativeAssembly({
  voiceGenerate: localPressureVoice({ port: 8080 }),
  responsePressure: { candidates: 2, strength: 1 },
});
const result = await assembly.chat('What did the prior encounter establish?');
console.log(result.utterance, result.responsePressure);
```

## Boundaries

- This is real response-level candidate weighting, not a token-logit hook or a change to model parameters. If the host supplies comparable sequence scores, it subtracts the measured penalty from those scores. The provided loopback transport does not fabricate sequence scores.
- Extracted claims are not proof of factual truth. DISEMINER is a limited recognizer and may miss or misparse statements, questions and qualifiers. This initial policy discourages unsupported extracted changes but does not establish semantic correctness or guarantee that responses are factually sound. Novel hypotheses remain possible. The exact encounter-relative semantic address mapping, conditional Bantu/BHANTUGH resolution, and relation-generation rules are not guessed.
- No canonical address is generated from text or hashes. The existing validator checks a caller-supplied canonical address, otherwise it remains unresolved.
- The owner must provide real local weights/server. No live model quality, subjective state, hosted ChatGPT interception or token-level downweighting has been demonstrated. The loopback test runs a controlled HTTP fixture; the Klein tools/assembly are actual code.
- Original direct Communication mode is outside this assembly's two native gated chat routes.

## Verification

Base: `ce1704d5d53d5729b499463f7eeaf5dcd5091550` in justappgrabbin/Generative-address-system.

```sh
node --test tests/response-pressure.test.mjs tests/klein-tools-functional.test.mjs
```

35 passed (28 existing Klein catalog tests + 7 new integration tests). The new tests check ordering, actual native ATO result and penalty, both routes, provider failure handling/no bypass, unconfigured behavior, real loopback transport with fixture provider, concurrency and address validation. The source closure was retrieved from GitHub and executed in Node v24.24.0. This is not a complete fresh clone or a full repository-wide test.
