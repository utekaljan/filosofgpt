# Local model synthesis and RAG

The optional synthetic pipeline turns converted books into an inspectable source
guide and a local retrieval index. It uses two independently configured
OpenAI-compatible APIs: `POST /chat/completions` and `POST /embeddings`.
The server URLs can point to localhost, a LAN machine, or an authenticated hosted
service. No model weights, server implementation, or account are bundled.

## Start with the offline fixture

```bash
npm ci
npm run demo:rag
npm run ask -- --demo "What does the synthetic fixture demonstrate?"
```

This runs the existing real EPUB conversion, then a clearly labeled deterministic
adapter: extractive summaries, hashed word vectors, and returned source excerpts.
It checks the artifact flow without an account. It is not an embedding benchmark
or an example of a real model-generated answer. Demo and real model identities
are incompatible; querying a demo index with a real model is rejected.

## Connect your models

```bash
cp .env.example .env
```

Set `LLM_BASE_URL`, `LLM_MODEL`, `EMBEDDING_BASE_URL`, `EMBEDDING_MODEL`, and
`EMBEDDING_DIMENSIONS` to the values served by your model servers. Base URLs must
include the API path, usually `/v1`. The embedding model and the generative model
can run on different machines. API keys are optional and separate for each server.
Environment variables take precedence over `.env`; `.env` is ignored by Git.

```bash
npm run models:check
```

The check sends one short embedding input and one short chat message. It checks
usable responses through the same endpoints used by the pipeline; it does not
require a vendor-specific `/health` endpoint or metadata format.

`LLM_REVISION` and `EMBEDDING_REVISION` identify weights served under the same
model name. Increment the corresponding revision after replacing weights.
Embedding identity also includes the base URL, dimensions, normalization, and
optional document/query prefixes. Use the prefix format recommended by your
embedding model. Vectors are validated and L2-normalized locally. Incompatible
query settings require a rebuild, even if the dimension count happens to match.

The chat API must return text and support temperature zero plus a token limit.
The default limit field is `max_tokens`, commonly supported by local servers;
set `LLM_TOKEN_LIMIT_FIELD=max_completion_tokens` for servers requiring that
field. Parameter support varies by model. Synthesis asks for plain JSON and
validates the result locally, avoiding a dependency on vendor-specific schema
extensions. Truncated, malformed, refused, or empty synthesis results fail the
stage. Requests have a configurable timeout and no implicit retries.

## Build from your own books

Put `.md`, `.epub`, or `.pdf` files directly inside the prepared `input/` folder.
PDF input additionally requires `npm run setup:converters`. Nothing in `input/`
is committed. The source documents are never edited.

```bash
# Convert the folder, then synthesize a one-book pilot using the configured models
npm run rag:build
npm run ask -- "What arguments do these sources make?"

# Opt into a larger build after checking the pilot
npm run rag:build -- --max-books=5
npm run rag:build -- --all
```

This shortcut uses the standalone converter, without semantic classification or
relative corpus curation. It treats the supplied collection as FilosofGPT input.
Use `--corpus=PolyhistorGPT` on both build and ask for the other corpus. It is a
small collection workflow; the canonical pipeline below remains the route for
recursive inventory, deduplication, classification, and corpus-wide selection.

A successful rerun reuses matching conversion, synthesis, and embedding results.
It rebuilds from the current input list, so removed works cannot remain in the
new retrieval index. Synthesis is sequential to make model load and failure
handling easy to follow. All unit and book summaries finish before embeddings
start. Book synthesis reduces summaries hierarchically when they exceed one
request's input guard.

## Use the canonical curated corpus

The original `npm run master` / `npm run ingest` workflow still performs LLM
classification and curation through Codex. Its output and selection are separate
from the optional synthetic output:

```bash
npm run master
npm run synthetic -- --canonical --corpus=FilosofGPT --max-books=5
npm run ask -- --from=output --corpus=FilosofGPT "What do the sources say about consciousness?"
```

`synthetic --canonical` uses successfully converted works from the conversion
frontier, not the legacy 18-file final selection. It orders books by mandatory
status and existing comparative priority. `--all` explicitly permits processing
all available candidates. Failed, missing, and very short conversions are
excluded and reported. Whole/part conflicts are resolved before the final
capacity selection; conflicting mandatory works cause an error.

To resynthesize already converted standalone input without rerunning conversion:

```bash
npm run synthetic -- --from=output/local --all --unit-tokens=1200
```

## Outputs and publication

```text
output/local/                         standalone conversion and catalog
  synthetic/FilosofGPT/
    cache/                            independently reusable model responses
    current.json                      atomic pointer to a successful generation
    generations/<content-hash>/
      index.json                      books, exact source slices, vectors, relationships
      knowledge/*.md                  book and unit retrieval cards
      audit.json                      actual bytes, tokens, selection, file hashes
```

Demo artifacts use `output/demo/`. Canonical artifacts use
`output/synthetic/<corpus>/`. These are local files; “publication” here means
switching `current.json`, not uploading to a service. A failed build leaves the
previous active generation available and keeps completed cache entries.

The final selection is decided after synthesis by measuring real cards with both
`o200k_base` and `cl100k_base`. The higher result controls each file's token limit;
actual written bytes and token counts are audited. Public runs use at most 13
FilosofGPT files or 10 PolyhistorGPT files, without padding small pilots. Unused
slots remain unused. These are separate allocations from legacy book packages.
Each whole selected book enters both Knowledge and retrieval, with all its units.
Capacity exclusions are recorded in `index.json` under `selection`.

Knowledge cards identify exact source slices but contain generated summaries.
Uploading the cards alone does not give a Custom GPT access to `index.json`.
This public version provides a local CLI demonstration; a hosted retrieval
adapter would be a separate integration.

## Retrieval and evidence

```bash
npm run ask -- --limit=3 --min-similarity=0.25 "Your question"
npm run ask -- --json "Your question"
```

The question is embedded with the configured query prefix. An exact linear cosine
search ranks normalized unit vectors. Reciprocal top-three neighbors above 0.6
are exported as navigational relationships; they do not prove agreement, influence,
or entailment, and are not used to expand a query automatically. Book vectors are
included for inspection and future routing; current question retrieval uses unit
vectors only.

The model receives the retrieved **original converted text**, its author/title,
and stable source IDs. Summaries are retrieval representations, not answer
evidence. The CLI reports source offsets and cosine scores, and `--json` includes
the exact excerpts. Offsets are UTF-16 string offsets in the converted Markdown,
not PDF page or original EPUB byte offsets. Headings guide the split; long sections
fall back to bounded slices. These are text units, not guaranteed bibliographic
chapters. A coverage check ensures the slices concatenate to the complete
converted text without gaps, overlap, or silent trimming.

If no source passes the threshold and input guard, no answer-generation call is
made. The prompt requires source citations and acknowledging missing evidence;
unrecognized source IDs are rejected and missing IDs produce a warning. A valid
citation ID does not establish that the cited text supports the claim.

## Limits and evaluation

This is an inspectable engineering demonstration, not a production service.
Thresholds and unit size are configurable baselines, not tuned quality claims.
The repository has no relevance benchmark for real books. Offline tests verify
HTTP contracts, evidence inputs, cache invalidation, recovery, capacity accounting,
and citation IDs; they do not establish answer accuracy for your chosen models.

- Source conversion quality bounds retrieval quality. Scanned PDFs have no OCR
  in the public converter, so they may fail or produce incomplete text.
- Embedding generated summaries may lose detail or preserve a model error.
  Compare against raw-text embeddings on a held-out question set before making
  quality claims. Review claims and citations against the original evidence.
- `MODEL_INPUT_TOKENS` guards serialized text with actual OpenAI tokenizer counts
  plus a small framing reserve. It is not the exact local model tokenizer or
  server chat template. Leave room for generated output and configure a smaller
  budget for models with different tokenization. No source is silently truncated
  after an endpoint rejects it.
- Index loading and search are in memory; relationship construction is quadratic.
  Use the explicit pilot controls before larger runs. A vector database and
  approximate search are future scaling choices, not prerequisites for this demo.
- There is no multi-writer locking. Run one builder per output location. Keep
  generations and caches ignored; remove obsolete ones manually when unneeded.
- Configured endpoints receive source slices, derived summaries, and questions.
  Data stays on your machines only when the endpoints you configure do so.


The current lockfile still reports moderate advisories in the EPUB converter's
CSS-parser dependency chain. There is no compatible fix advertised by `npm audit`
for the pinned stack. High/critical audit checks pass; this does not mean the
dependency audit is empty. Follow upstream fixes before exposing conversion to
untrusted uploads in a service.
