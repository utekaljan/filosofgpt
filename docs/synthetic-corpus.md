# Synthetic knowledge corpus

The optional synthetic pipeline prepares compact knowledge artifacts from
converted books. It creates exact source units, English unit and book syntheses,
normalized embeddings, semantic relationships, and audited Knowledge Markdown.
A source/vector catalog preserves the connection to the original converted text.
These artifacts are inputs for downstream assistants such as MetaGPT.

## Offline demonstration

```bash
npm ci
npm run demo:corpus
```

The existing first-party English EPUB goes through real conversion, followed by
a clearly labeled deterministic substitute: extractive syntheses and hashed word
vectors. This checks the artifact flow without an account. It does not evaluate
model quality. Demo and real model identities use separate cache fingerprints.
`npm run demo` remains the original conversion-only demonstration.

## Companion EPUB example with real models

After configuring the two endpoints, run:

```bash
npm run example:books
npm run example:relations
```

The command processes the two three-chapter English EPUBs under
`examples/books/`. They contain reciprocal bibliographic references
and complementary arguments about attention, confidence, and visual reports.
All conversion, synthesis, vector, relationship, and audit artifacts are written
to `output/semantic-books/`. Read `synthetic/FilosofGPT/current.json` there to
locate the active generation. `example:relations` prints a readable cross-book
relationship report without model requests.

A cross-book relationship appears in a unit's `related` list and as
`RELATED_CHAPTER_IDS` in its Knowledge card. Scores are computed from real normalized
model embeddings. The rule is reciprocal top-three neighbors with cosine at
least 0.6. Source references do not directly create graph edges. The example is
chosen to exercise related content and is not a general quality evaluation.

The underlying command also accepts explicit input and output locations:

```bash
npm run corpus:build -- --input=examples/books --output=output/semantic-books --max-books=2
```

Custom output locations must be child directories of `output/`. The example
leaves the default `input/` and `output/local/` collection alone.

## Configure the model APIs

From the cloned repository root (where `package.json` lives):

```bash
cp -n .env.example .env
```

This preserves an existing `.env`. The copied file is a template and must be
edited before a real build; placeholder model IDs are rejected before conversion.
Use `ls -la .env*` to show these hidden files.

Set `LLM_BASE_URL`, `LLM_MODEL`, `EMBEDDING_BASE_URL`, `EMBEDDING_MODEL`, and
`EMBEDDING_DIMENSIONS` to the values served by your model servers. Base URLs
include the API path, usually `/v1`. The generative and embedding endpoints can
run on localhost or separate LAN machines. Optional API keys are independent.
Environment variables take precedence over `.env`; `.env` is ignored by Git.

```bash
npm run models:check
```

This sends one short generation request through `POST /chat/completions`, then
one short input through `POST /embeddings`. Progress includes a heartbeat while
waiting for a slow CPU model. It checks usable responses
without depending on a vendor-specific health endpoint or metadata format.
The shared API conventions are the part reused from the separate model-client
workflow; the operations here build a knowledge corpus.

`LLM_REVISION` and `EMBEDDING_REVISION` identify weights served under the same
model name. Increment a revision after replacing weights. Embedding identity
includes the base URL, dimensions, document prefix, and L2 normalization.
Synthesis identity includes the model, endpoint, revision, prompt, source input,
and token budgets. Changing one stage does not invalidate unrelated conversion
or synthesis work. Credentials are excluded from fingerprints and artifacts.

The generative endpoint must support text messages, temperature zero, and an
output limit. The default field is `max_tokens`; set
`LLM_TOKEN_LIMIT_FIELD=max_completion_tokens` for servers requiring that field.
Synthesis requests plain JSON, validated locally as `summary`, `keyConcepts`,
and `caveats`. All synthesis fields are requested in English. Empty, refused,
malformed, or truncated results fail the stage. Requests use a configurable
timeout and no automatic retries. For a slow CPU embedding server, increase
`MODEL_TIMEOUT_SECONDS`; active items report a heartbeat every 30 seconds.

## Build from a small collection

Place `.md`, `.epub`, or `.pdf` files directly inside the prepared `input/`
folder. PDF input requires `npm run setup:converters`. Source files remain
unchanged and ignored by Git.

```bash
# Convert input and synthesize a one-book pilot
npm run corpus:build

# Expand the synthesis scope explicitly
npm run corpus:build -- --max-books=5
npm run corpus:build -- --all
```

This shortcut uses the standalone converter, without semantic classification or
relative corpus curation. It treats the supplied collection as FilosofGPT input.
Use `--corpus=PolyhistorGPT` for the other corpus. Recursive inventory,
deduplication, classification, and corpus-wide selection remain in the canonical
workflow described below and in the [curated library guide](curated-workflow.md).

A matching rerun reuses conversion, synthesis, and embedding results. The new
catalog is derived from the current input list, so removed works leave the next
active generation. Synthesis is sequential. All unit and book syntheses finish
before embeddings start. Book synthesis reduces unit syntheses hierarchically
when they exceed one request's input guard.

## Extend the canonical curated corpus

The original `npm run master` / `npm run ingest` workflow performs LLM
classification and curation through Codex. Its legacy selection and output
remain separate from the synthetic branch:

```bash
npm run master
npm run synthetic -- --canonical --corpus=FilosofGPT --max-books=5
```

`synthetic --canonical` uses successfully converted works from the conversion
frontier, rather than restricting synthesis to the legacy final selection. It
orders books by mandatory status and comparative priority. `--all` explicitly
permits all available candidates. Failed, missing, and very short conversions
are excluded and reported. Whole/part conflicts are resolved before final
capacity selection; conflicting mandatory works cause an error.

To regenerate from an already converted standalone catalog:

```bash
npm run synthetic -- --from=output/local --all --unit-tokens=1200
```

## Artifacts and recovery

```text
output/local/                         standalone conversion and catalog
  synthetic/FilosofGPT/
    cache/                            independently reusable model results
    current.json                      atomic pointer to a successful generation
    generations/<content-hash>/
      index.json                      source slices, syntheses, vectors, relationships
      knowledge/*.md                  tagged English book and chapter cards
      audit.json                      actual bytes, tokens, selection, file hashes
```

Demo artifacts use `output/demo/`. Canonical artifacts use
`output/synthetic/<corpus>/`. These are local files. The active pointer switches
only after the generation passes its audits. A failed build keeps the previous
active generation and completed cache entries.

The final `knowledge-export` phase renders the related chapters as tagged
Markdown, then reads the written files back and audits their IDs, links, bytes,
and actual token counts. `BOOK_CARD` sections contain `BOOK_ID`, `AUTHOR`,
`TITLE`, `CHAPTER_IDS`, `RELATED_BOOK_IDS`, and the book synthesis. `CHAPTER_CARD`
sections contain `CHAPTER_ID`, source metadata, `RELATED_CHAPTER_IDS`, and the
chapter synthesis. `RETRIEVAL_TERMS` currently repeats the extracted key concepts;
it is not a separate inference step. Long source sections can span several cards.

`SOURCE_CATALOG: ../index.json` and `ORIGINAL_TEXT_LOOKUP: units[id=...]` locate
the exact original slice beside the Knowledge folder. The Markdown contains
syntheses; original source slices and vectors stay in the local catalog. Uploading
the Markdown alone does not provide an assistant with that catalog or a retrieval
service. Downstream integration must supply access to original text separately.

Healthy existing generations are reused without rewriting their Knowledge files.
New files are written atomically, and `current.json` changes only after the final
audit succeeds. The console prints the final Knowledge directory and lists a
full path for every finished `.md` file under `Final Markdown files for GPT:`. Use those Markdown
files together as your GPT knowledge sources. For the two-book example, the only
file is `01_FilosofGPT.md`. The listed paths identify the successful active
generation; older retained generations are not additional upload files.
`example:relations` only displays links and is not required to create the export.

Capacity selection runs after synthesis. It measures actual cards with both
`o200k_base` and `cl100k_base`, taking the higher result for each file's limit,
and audits written bytes. Public runs use at most 13 FilosofGPT files or 10
PolyhistorGPT files, without padding small pilots. These allocations are
independent of legacy book packages. Knowledge and the source/vector catalog
contain the same complete selected books and units. Capacity and whole/part
exclusions are recorded under `selection` in `index.json`.

Unit IDs, hashes, and UTF-16 offsets identify exact slices of converted Markdown.
Offsets do not refer to original EPUB bytes or PDF pages. Headings guide the
split; long sections fall back to bounded slices. These are text units, not
guaranteed bibliographic chapters. Coverage checks verify that the slices
concatenate to the full converted text without gaps, overlap, or silent trimming.

Embeddings represent unit and book syntheses. Reciprocal top-three unit
neighbors above cosine similarity 0.6 become navigational relationships within
the corpus. A relationship does not establish agreement, influence, or entailment.
The source/vector catalog contains the corresponding original text for inspection
and downstream use. The CLI ends with artifact creation.

## Practical limits

This is an inspectable engineering sample. Thresholds and unit size are
configurable baselines. Tests verify HTTP contracts, exact source coverage,
cache invalidation, recovery, relationship rules, and capacity accounting using
English synthetic sources. They do not establish synthesis fidelity or semantic
relationship quality for a real library.

Source conversion quality bounds corpus quality. The public PDF converter has
no OCR, and scanned documents may fail or produce incomplete text. Generated
syntheses can omit details or introduce errors; review them against source text.

`MODEL_INPUT_TOKENS` guards serialized text with actual OpenAI tokenizer counts
plus a framing reserve. It is not the local model tokenizer or server chat
template. Leave room for generated output and configure a smaller budget when
needed. Endpoint rejection does not silently truncate the source.

The source/vector catalog is held in memory and relationship construction is
quadratic. Use pilot limits before large runs. Run one builder per output
location. Generations and caches remain ignored; retain or remove old ones as
needed. Configured services receive source slices and derived syntheses, so
choose endpoints with suitable data-handling behavior.

The current lockfile reports moderate advisories in the EPUB converter's
CSS-parser chain, without a compatible fix advertised by `npm audit`. High and
critical audit checks pass; the dependency audit is not empty.


## Optional semantic controls

After configuring `.env`, `npm run eval:embeddings` sends six short English
passages to the embedding endpoint: two paraphrases each about visual attention,
bread baking, and bicycle brakes. For every passage it checks whether the paired
paraphrase ranks strictly above every unrelated topic. It also reports how many
related and unrelated pairs exceed the builder's fixed `0.6` cosine threshold.

The report stays at `output/evaluation/embedding-pairs.json`, with the fixture
hash, embedding identity, pair scores, margins, and elapsed time. The evaluation
does not call the generative model or modify a corpus generation. These easy
controls can catch a broken or nonsemantic embedding setup; they do not measure
synthesis fidelity or difficult in-domain discrimination. See the
[measured verification](verification.md).
