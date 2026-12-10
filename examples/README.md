# Companion EPUB example

`books/` contains two complete, first-party English EPUB 2 mini-books.
Each has three chapters, title/author/language metadata, an OPF manifest and
spine, and an NCX table of contents. All prose, authors, studies, and identifiers
are invented for this repository and use the root MIT license.

- **Attention and the Measured Mind** examines divided attention, visual
  discrimination, metacognitive confidence, and delayed reports.
- **Confidence and the Reporting Mind** develops the reporting-criterion,
  incentive, and working-memory alternatives to interpreting subjective reports.

Their chapters refer to the companion book by title and chapter. These are
bibliographic references in the source prose. The pipeline computes relationships
from embeddings of the generated syntheses; the EPUBs do not contain graph edges
or precomputed vectors. This is a deliberately related positive example, not a
semantic quality benchmark.

After configuring `.env` for real model endpoints:

```bash
npm run example:books
npm run example:relations
```

This converts both EPUBs, synthesizes the six chapters and two books, embeds
the syntheses, builds reciprocal cosine relationships, and exports Knowledge
cards. Artifacts stay under `output/semantic-books/`, separate from `input/`
and the default local corpus. The relationship threshold remains 0.6.

The exact file digests are:

- `attention-and-the-measured-mind.epub`: `e7cc1c93d87b6975602aacda00166b93716524136d4335d46b22f1ee33235ff5`
- `confidence-and-the-reporting-mind.epub`: `28de3e39664b3b371ac42c72d469da81a549a364745d95b32136d1fca2d6ecbc`

The test in `test/semantic-books.test.js` checks the digests, English metadata,
three converted chapters per book, preservation of companion-book references,
and exact source-unit coverage. It does not call a real model or assert a
predetermined embedding similarity. `npm run example:books` uses the real
configured services. Inspect each unit's `related` entries in the active
`index.json` and `RELATED_CHAPTER_IDS` in the Knowledge cards.

`example:relations` reads the active source catalog and prints cross-book unit
pairs with cosine scores. It makes no model requests. Use `-- --json` for a
machine-readable report. The output depends on the configured model and the
generated syntheses; a rerun with different settings need not reproduce the
same relationship count or scores.

The tiny offline conversion fixture lives under `test/fixtures/epub/`; it is not
a second user-facing book collection. See [test fixtures](../test/fixtures/README.md).
