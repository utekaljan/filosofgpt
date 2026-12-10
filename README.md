# FilosofGPT

**FilosofGPT** prepares compact, traceable knowledge corpora for MetaGPT and the
FilosofGPT and PolyhistorGPT custom GPTs. It began as a way to discuss an EPUB/PDF
reading collection: repeated LLM calls classify relevance, corpus-wide curation
selects a useful subset, and a resumable pipeline converts and packages the text.
The original project used roughly 150 selected books and about 20 large Markdown
sources; those figures describe that workflow, not fixed limits in this code.

The public repository demonstrates that corpus engineering workflow and its
newer synthetic corpus branch: exact source units, unit and book syntheses,
model embeddings, semantic relationships, and measured Knowledge exports.
The model calls create the corpus; embeddings connect related source units.
It includes three wholly invented EPUBs, public prompts, and tests. Private books,
Custom GPT instructions, generated corpora, deployment settings, and model caches
are excluded.

```mermaid
flowchart LR
    A[EPUB / PDF / Markdown] --> B[Inventory and curation]
    B --> C[Conversion frontier]
    C --> D[Converted source text]
    D --> E[Legacy Knowledge packages]
    D --> F[Exact source units]
    F --> G[Unit and book syntheses]
    G --> H[Model embeddings]
    H --> I[Semantic relationships]
    G --> J[Measured capacity selection]
    I --> J
    J --> K[Knowledge Markdown]
    J --> L[Source and vector catalog]
    J --> M[Byte and token audit]
```

A small collection can also enter the synthetic branch directly, bypassing
classification and curation. Both paths preserve the input files and keep
generated data under ignored `output/`. This is a runnable architecture sample
with explicit limits and inspectable artifacts.

## Get this version

```bash
git clone --branch codex/synthetic-corpus https://github.com/utekaljan/filosofgpt.git
cd filosofgpt
npm ci
```

Use Node.js 24 and the system `unzip` command. PDF input additionally needs the
pinned converter setup documented below. Model servers run separately; the
repository connects to the endpoints you configure in ignored `.env`.

## New: synthetic corpus generation with model APIs

Generative and embedding models have separate OpenAI-compatible base URLs,
model names, optional keys, and revisions. They can run on localhost or another
machine on your LAN. The shared API conventions make the generation pipeline
independent of a particular model server.

```bash
npm ci
npm run demo:corpus
```

This offline demo uses real EPUB conversion plus an explicitly labeled
deterministic substitute for synthesis and embeddings. It verifies artifact
creation without claiming model quality. All demonstration sources and generated
syntheses are in English. To use real models and your own sources:

```bash
cp .env.example .env
# Set both endpoint URLs, model IDs, dimensions, and revisions in .env.
npm run models:check
# Put .md/.epub/.pdf files directly in input/; PDFs need setup:converters below.
npm run corpus:build
```

`corpus:build` converts the input folder and starts with a one-book synthesis
pilot. Use `--max-books=5` or `--all` to expand it. It creates unit and book
syntheses, normalized embeddings, reciprocal semantic relationships, Knowledge
Markdown, and a source/vector catalog. Matching reruns reuse checkpoints. A
failed build keeps the last successful corpus generation. No upload is performed.

See the [synthetic corpus guide](docs/synthetic-corpus.md) for all settings,
canonical pipeline integration, outputs, recovery, and limitations.
[Changes in 1.1](CHANGELOG.md) distinguish this update from the initial release.

## Process two companion EPUB books

The repository includes two English synthetic mini-books, each with three
chapters and bibliographic references to the other book. They discuss attention,
visual experience, confidence, and reporting criteria from complementary angles.
After setting `.env` as described above, run:

```bash
npm run example:books
npm run example:relations
```

This uses the real generative and embedding endpoints. It converts both books,
creates chapter and book syntheses, computes semantic relationships at the
unchanged cosine threshold of 0.6, and writes artifacts under
`output/semantic-books/synthetic/FilosofGPT/`. The command ends with the active
generation directory. Its `knowledge/` folder contains the Markdown export;
`index.json` records exact source text, vectors, and each unit's `related` links.
`example:relations` prints the cross-book chapter pairs and cosine scores
without calling either model.

The [example inventory](examples/README.md) documents the invented content,
book structure, and file hashes. `npm run demo:corpus` remains the separate
offline demonstration.

## Try a synthetic EPUB fixture

The checked-in demo is a small, first-party EPUB created solely for this
repository. Its title, author label, identifier, headings, and prose are all
invented; it contains no real work, excerpt, private-corpus metadata, or
conversation-derived identifier. Its exact contents and SHA-256 digest are
recorded in [examples/README.md](examples/README.md). The fixture exercises real
EPUB conversion, reporting, and routing without Python, Docling, a Codex login,
an API key, or private data. The demo needs Node.js 22.13 or newer, npm, and the
system `unzip` command:

```bash
npm ci
npm run demo
```

Results are written below ignored `output/demo/`. The checked-in metadata avoids
an LLM call so that anyone can run the same conversion locally. This one-document
demo is not a substitute for the full LLM classification and corpus-wide
curation flow.

## Full workflow requirements

- Node.js 24 recommended (22.13 or newer is supported by PDF.js 6);
- Python 3.10 or newer, preferably Python 3.12;
- Git and npm;
- the system `unzip` command for EPUB inspection;
- a locally installed and logged-in Codex CLI with
  `codex exec --output-schema`.

Install the JavaScript dependencies and the pinned PDF converter:

```bash
npm ci
npm run setup:converters
```

`setup:converters` creates only ignored generated files under
`output/tools/`. It installs the official modular `docling-slim`
distribution from the exact Git commit declared in
`tools/converters/requirements.txt`. To rebuild only that generated
environment:

```bash
npm run setup:converters -- --clean
```

## Run the full workflow

Place current `.md`, `.epub`, and `.pdf` files anywhere under `input/`; the
inventory scans it recursively. Then run:

```bash
npm run master
```

`npm run ingest` is an exact alias. To override the model selected by the local
Codex configuration:

```bash
npm run master -- --model=MODEL_NAME
```

A run inventories sources, extracts bounded classification samples, performs
structured classification and portfolio curation, stages one selected source
per work, converts it, packages the usable results, and audits the result. No
application, upload, or external publication is performed.

If the input collection is unchanged and a complete matching catalog already
exists, the downstream stages can be resumed with:

```bash
npm run master -- --skip-classification
```

This skips the two classification passes. Curation still runs, but reuses its
compatible atlas and per-work decisions when the inputs have not changed. Do
not use this option after adding, removing, or replacing source books.

## Conversion stack

- EPUB is converted with the exact npm dependency `epub2md@1.6.3`.
- PDF is converted with Docling `2.123.1` from its exact release commit.
- `pdfjs-dist@6.2.108` is used only to read short PDF samples during catalog
  classification. It is not a PDF-to-Markdown converter.

Docling runs as one persistent Python worker for the whole corpus. Node sends
JSON Lines requests over stdin and receives JSON Lines responses over stdout;
library logs remain on stderr. OCR, table structure, formula, code, picture,
chart, and image enrichment are deliberately disabled. Page boundaries are
preserved as `## Page N` headings.

Docling uses `AcceleratorOptions()`, so its normal environment controls remain
available:

```bash
DOCLING_DEVICE=auto npm run master
DOCLING_DEVICE=cuda DOCLING_NUM_THREADS=12 npm run master
```

`OMP_NUM_THREADS` can also be used where appropriate. Model and framework
caches stay under `output/tools/cache/`. A compatible external environment can
be selected with `DOCLING_PYTHON`; the setup bootstrap interpreter can be
selected with `CONVERTER_BOOTSTRAP_PYTHON`.

Exact versions, upstream commits, and licenses are recorded in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Upstream converter source
trees are not copied into this repository.

## Failure, source selection, and resume policy

Primary-source selection first prefers English or Czech variants, then variants
with an unknown language, and finally other languages. Within the same language
tier, format priority is Markdown, then EPUB, then PDF. Only the selected source
is attempted; if it fails, the failure is recorded and another edition or
format is not used as a fallback.

A failure limited to one book creates a `failed: true` conversion record,
leaves no Markdown for that book, and allows the remaining books to continue.
Merge and audit omit it with the reason `conversion_failed`. A missing or
incompatible Docling installation, a worker startup/version failure, or an
unexpected worker exit is a global error and stops the pipeline before merge.

The conversion report is written atomically after every completed, failed, or
skipped book. A successful result is reused only when its conversion version and
stack ID, source path/size/mtime, output existence, and recorded output size all
match. This public checkpoint format starts at version 1. Reports written with a
different version are replaced one by one; matching version-1 results are reused
after an interruption or computer restart, while failed sources may be retried
on a later run.

Resume with the same command, without a clean flag:

```bash
npm run master -- --skip-classification
```

Do not use `--clean-conversion` when continuing an interrupted conversion. It
intentionally deletes the conversion outputs and report before starting again.
If an earlier run was started with that flag and interrupted, resume without it.

## Output

```text
output/
  tools/                         Docling environment and local caches
  state/                         inventory, decisions, catalog, and curation
  books/FilosofGPT/              staged current sources and manifest
  books/PolyhistorGPT/           staged current sources and manifest
  markdown/FilosofGPT/           converted Markdown
  markdown/PolyhistorGPT/        converted Markdown
  merged/FilosofGPT/             final upload-ready package
  merged/PolyhistorGPT/          final upload-ready package
  reports/                       conversion, merge, decisions, and audit data
```

Books classified as `null` remain visible in the catalog and decision report
but are not staged. A relevant book whose conversion fails is reported honestly
and cannot enter a merged package.

## Verification and privacy

```bash
npm test
npm run demo
npm audit --audit-level=high
output/tools/docling-2.123.1/bin/python -m pip check
npm run ingest:preflight
```

The `pip check` path above is for macOS/Linux. On Windows use
`output\tools\docling-2.123.1\Scripts\python.exe -m pip check`.

Tests create temporary fixtures and do not ship private books. The three tracked
EPUB exceptions are the explicitly allowlisted synthetic fixtures documented in
[examples/README.md](examples/README.md). `input/`, `output/`, `node_modules/`, all PDFs, and every
other EPUB are ignored. Private books and generated results used for local
review must never be force-added or uploaded.

See [docs/architecture.md](docs/architecture.md) and
[docs/privacy.md](docs/privacy.md).

## Security

Report suspected vulnerabilities through GitHub's private vulnerability
reporting form, not through a public issue or discussion. Do not attach private
books, generated corpora, credentials, or machine-specific configuration. See
[SECURITY.md](SECURITY.md) for the reporting policy.

## License

Copyright (c) 2026 Jan Utěkal.

The original code, documentation, and first-party synthetic fixtures in this
repository are available under the [MIT License](LICENSE). Third-party
dependencies and their notices remain subject to their respective licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
