# Changes

## 1.1.0 — 2026-12-10

The book-to-Knowledge workflow now has an optional, inspectable local-model path.

- Independently configurable OpenAI-compatible chat and embedding endpoints,
  optional per-endpoint authentication, explicit model revisions, and health checks.
- Exact source slices with stable IDs, offsets, coverage checks, chapter/unit
  syntheses, hierarchical book summaries, and normalized book/unit embeddings.
- Resumable per-result caches; endpoint/model changes invalidate the appropriate
  stage. Failed builds leave the previous corpus generation available.
- Reciprocal cosine relationships, measured Knowledge capacity selection, and a
  local source/vector catalog using the same final book selection as the exported guides.
- Two complete three-chapter English EPUB examples with reciprocal source
  references, processed through real model APIs by `npm run example:books`.
- An offline corpus-generation demo using the existing invented EPUB and an
  explicitly labeled deterministic model substitute. HTTP integration tests
  use a localhost stub. New synthetic sources and syntheses are English.

Compatible transitive dependency updates also resolve the inherited high-severity
`ws` advisory and XML-parser advisories without changing the pinned converters.

The canonical corpus workflow, original synthetic EPUB digest, conversion stack,
legacy selection, and package limits are preserved. No private books, source
inventories, instructions, service deployments, or generated corpora are included.

## 1.0.0

Initial public release: recursive inventory, conservative deduplication,
structured LLM classification, corpus-wide curation, pinned EPUB/PDF conversion,
resumable checkpoints, size-aware packaging, token audits, and a synthetic demo.
