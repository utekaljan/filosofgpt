# FilosofGPT

FilosofGPT prepares compact, traceable knowledge corpora for MetaGPT and the
FilosofGPT and PolyhistorGPT custom GPTs. It began as a way to discuss a personal
EPUB/PDF reading collection: repeated LLM calls classify relevance, corpus-wide
curation selects useful sources, and the pipeline converts and packages them.
The original project used roughly 150 selected books and about 20 large Markdown
sources; those figures describe that workflow, not fixed limits in this code.

This public version also builds a synthetic corpus through configurable model
APIs: chapter and book syntheses, embeddings, semantic relationships, and final
tagged Knowledge Markdown. Each chapter card points back to an exact converted
source slice. The two example books are entirely invented English mini-books;
private books, generated corpora, credentials, and deployment settings stay out
of the repository.

```mermaid
flowchart LR
    A[EPUB / PDF / Markdown] --> B[Convert and slice source]
    B --> C[Chapter and book syntheses]
    C --> D[Model embeddings]
    D --> E[Reciprocal semantic relationships]
    E --> F[Capacity selection and tagged export]
    F --> G[Knowledge Markdown]
    F --> H[Original text and vector catalog]
    F --> I[File and token audit]
```

## Clone and configure

Use Node.js 24, Git, npm, and the system `unzip` command. The EPUB example needs
no Python, Codex login, cloud account, or vector database. You do need running
generative and embedding models with OpenAI-compatible APIs.

```bash
git clone --branch codex/synthetic-corpus --single-branch https://github.com/utekaljan/filosofgpt.git
cd filosofgpt
npm ci
cp -n .env.example .env
```

Run these commands from the indicated directory. `.env.example` is tracked;
`.env` is local and ignored. `cp -n` preserves an existing configuration.
Use `ls -la .env*` to show these hidden files.

**The copied file is a template. Edit `.env` before running the models.**

| Setting | Value to provide |
| --- | --- |
| `LLM_BASE_URL` | Chat API base URL, including `/v1` |
| `LLM_MODEL` | Exact generative model ID served there |
| `EMBEDDING_BASE_URL` | Embedding API base URL, including `/v1` |
| `EMBEDDING_MODEL` | Exact embedding model ID served there |
| `EMBEDDING_DIMENSIONS` | Number of components returned by that embedding model |
| `MODEL_TIMEOUT_SECONDS` | Per-request timeout; increase for slow CPU embedding |

The endpoints may use different ports on the same machine or run on separate
machines. Leave API keys blank when the servers require no authentication.
Keep both revision fields at `1` initially; change a revision when replacing
weights under the same model ID. Environment variables override `.env`.
The [model guide](docs/synthetic-corpus.md#configure-the-model-apis) explains
optional prefixes and token budgets.

## Run the two-book example

After configuring `.env`:

```bash
npm run models:check
npm run example:books
npm run example:relations
```

The first command sends one short chat request and one embedding request.
`example:books` then converts the two EPUBs in `examples/books/`, creates six
chapter syntheses and two book syntheses, embeds all eight representations,
links related chapters, and exports audited Knowledge files. Progress names
each phase and reports a heartbeat while waiting for a model.

The final `knowledge-export` phase writes `BOOK_CARD` and `CHAPTER_CARD`
sections containing source metadata, syntheses, key concepts, and
`RELATED_CHAPTER_IDS`.

### Find the final files for GPT

After `example:books` finishes successfully, look at the end of the terminal
output for **`Final Markdown files for GPT:`**. Each following line is a full
path to a finished `.md` file. Those are the files to use as your GPT's knowledge
sources. The two-book example produces **`01_FilosofGPT.md`**; a larger corpus
can produce several files, which belong together.

The export is already complete at this point, including relationships computed
after embedding. `example:relations` only displays those relationships.

Use the generation printed by that successful run. Older generation directories
are retained for recovery; `synthetic/FilosofGPT/current.json` identifies the
active one. All final Markdown files are inside that generation's `knowledge/`
folder:

```text
output/semantic-books/
  markdown/                           converted source books
  catalog.json                        source titles and authors
  synthetic/FilosofGPT/
    cache/                            resumable model results
    current.json                      points to the successful generation
    generations/<generation>/
      knowledge/01_FilosofGPT.md       final tagged Markdown for this small example
      index.json                      original slices, syntheses, vectors, links
      audit.json                      actual file hashes, bytes and tokens
```

`example:relations` reads the active catalog and prints cross-book chapter
pairs with cosine scores. It makes no model requests. Relationships depend on
the configured models and syntheses; source references do not hardcode edges.

The Markdown contains syntheses. The adjacent local `index.json` holds original
text; uploading Markdown alone does not give a downstream assistant access to
that catalog. See the [artifact guide](docs/synthetic-corpus.md#artifacts-and-recovery).

## Use your own books

Put `.md`, `.epub`, or `.pdf` files directly inside the prepared `input/` folder.
PDF support additionally needs `npm run setup:converters`.

```bash
npm run corpus:build                  # one-book synthesis pilot
npm run corpus:build -- --max-books=5 # explicit larger pilot
npm run corpus:build -- --all         # synthesize every usable converted book
```

Results use `output/local/`. The command prints each final `.md` path under
`Final Markdown files for GPT:`, just as the example does. Matching reruns reuse
conversion, synthesis, and embedding checkpoints. A failed build keeps the last
successful generation. Source files stay unchanged. These commands create local artifacts.

For recursive inventory, deduplication, Codex-based classification, library-wide
curation, and legacy upload packages, use the separate
[curated library workflow](docs/curated-workflow.md). It feeds the same optional
synthesis stage after conversion.

## Engineering choices and verification

- Exact source slices retain hashes and UTF-16 offsets; coverage checks detect
  dropped or duplicated text.
- Synthesis and embedding caches have separate model identities. Changing the
  embedding model does not repeat completed synthesis work.
- Capacity selection uses actual counts from both configured tokenizers.
  Knowledge cards and the source/vector catalog use the same final book set.
- Knowledge files are written atomically; the active pointer changes only after
  read-back audits. Healthy generations are reused without rewriting their cards.

```bash
npm test                # local integration tests, including a real HTTP stub
npm run demo:corpus      # offline artifact-flow check with a nonsemantic adapter
npm run eval:embeddings  # optional six-passage evaluation using your embedding API
```

[Measured verification](docs/verification.md) records the model configuration,
end-to-end results, semantic controls, and what those checks do not prove.
The original conversion-only fixture lives under `test/fixtures/epub/` and runs
with `npm run demo`; it is separate from the two user-facing example books.

## Limits and further reading

This is an inspectable engineering sample. Synthesis may omit or invent details;
review important claims against the source slices. Reciprocal top-three cosine
neighbors at a fixed threshold of `0.6` are a simple navigation baseline, not a
calibrated measure of agreement. A tiny positive example and easy negative
controls do not establish quality on a real library.

Model calls are sequential, the catalog is held in memory, and exact relationship
construction is quadratic. PDF OCR is disabled. Start with a pilot before a
large collection. Configured model services receive source text and syntheses.

- [Architecture and source map](docs/architecture.md)
- [Model APIs, recovery, capacity and artifact format](docs/synthetic-corpus.md)
- [Example provenance and fixed EPUB hashes](examples/README.md)
- [Privacy boundary](docs/privacy.md), [security reporting](SECURITY.md), and
  [third-party notices](THIRD_PARTY_NOTICES.md)

Original code, documentation, and invented fixtures use the [MIT License](LICENSE).
