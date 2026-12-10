# Curated library workflow

This is the original Codex-driven inventory, classification, curation, and
legacy packaging path. For a small collection using configured chat and
embedding APIs, start with the [repository quickstart](../README.md).

Run the commands below from the repository root.

## Requirements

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
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md). Upstream converter source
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


For the optional synthesis stage after conversion, see the
[synthetic corpus guide](synthetic-corpus.md#extend-the-canonical-curated-corpus).
