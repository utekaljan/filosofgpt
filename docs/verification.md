# Verification evidence

These measurements describe a local run on 2026-12-10. They are a reproducible
example of the public workflow, not a production benchmark. Model IDs are
server-provided labels; the revision fields identify the configured weights.
Endpoint addresses, credentials, generated syntheses, vectors, and local paths
are not published.

## Two-book end-to-end run

Command: `npm run example:books` with the exact English EPUBs documented in
[the example inventory](../examples/README.md).

| Setting | Value |
| --- | --- |
| Generative model ID | `qwen3.6-35b-a3b`, revision `1` |
| Embedding model ID | `qwen3-embedding-8b-q6_k`, revision `1` |
| Embedding dimensions / normalization | 4,096 / L2 |
| Text input / output budgets | 8,192 / 2,048 tokens |
| Unit budget / request timeout | 1,200 tokens / 1,800 seconds |
| Relationship rule | Reciprocal top three, cosine at least `0.6` |

Both EPUB conversions, all eight model syntheses, and all eight embeddings ran;
this was not a replay of cached synthesis or embedding results. The embedding
server ran on CPU. Elapsed time includes conversion through final export.

| Observed result | Value |
| --- | --- |
| Elapsed time | 87.902 seconds |
| Converted books / exact source units | 2 / 6 |
| Chapter / book syntheses and vectors | 6 / 2 |
| Reciprocal chapter pairs / cross-book pairs | 7 / 4 |
| Knowledge files | 1 |
| `BOOK_CARD` / `CHAPTER_CARD` sections | 2 / 6 |
| Written bytes | 16,246 |
| `o200k_base` / `cl100k_base` tokens | 3,733 / 3,711 |

The cross-book pairs included the two chapters about delayed reports and memory
(cosine `0.800`), the first chapters about visual attention and reporting
(`0.751`), and the second chapters about confidence and calibration (`0.740`).
A further link connected reporting criteria with metacognitive confidence
(`0.814`). These are observed navigation links, not human labels of agreement.

The active index hash, source-slice hashes, vector dimensions, reciprocal links,
written Knowledge file hash, and byte count were checked after completion.
The final Markdown contains syntheses plus IDs and source lookup fields; exact
original text stays in the adjacent local `index.json`.

## Embedding controls

Command: `npm run eval:embeddings`, using the same embedding configuration.
The [fixture](../test/fixtures/embedding-pairs.json) contains six invented
English passages: one paraphrase pair each about visual attention, bread
baking, and bicycle brakes. There are three related pairs and twelve unrelated
pairs. No generative calls are used for this check.

| Observed result | Value |
| --- | --- |
| Paired passage ranked above every unrelated passage | 6 of 6 queries |
| Related pairs at cosine at least `0.6` | 3 of 3 |
| Unrelated pairs at cosine at least `0.6` | 0 of 12 |
| Related-pair cosine range | 0.686–0.769 |
| Largest unrelated-pair cosine | 0.275 |
| Minimum positive-versus-control margin | 0.412 |
| Embedding loop elapsed time | 8.328 seconds |

The local report contains every pair score, the fixture hash, embedding
identity, and elapsed time. The evaluation does not change the corpus builder.
These are deliberately easy contrasts: they can reveal a broken setup but do
not calibrate the relationship threshold or measure difficult in-domain cases.

## Automated checks

`npm test` exercises the real OpenAI-compatible client against a local HTTP stub,
without model weights or credentials. Coverage includes:

- exact source coverage and token-bounded slices, including Unicode and fences;
- model configuration, malformed/truncated responses, and vector validation;
- separate synthesis/embedding cache invalidation and cached rebuilds;
- failure recovery without changing the last successful generation;
- injected Knowledge write failure, atomic recovery, and healthy file reuse;
- complete-book capacity selection and matching Knowledge/catalog selections;
- source metadata and headings from the fixed English EPUBs;
- paired-ranking scores, negative controls, and tied vectors in the evaluator.

CI installs dependencies from the lockfile, runs the tests and offline corpus
demo, checks Python syntax, and audits high/critical npm advisories. It does not
contact the local model servers or download model weights. The local dependency
audit has five moderate findings in the pinned EPUB converter's CSS-parser
chain, with no compatible fix advertised; no high or critical findings remain.

## What remains unmeasured

The example does not establish summary faithfulness across a real library,
resistance to adversarial source instructions, a good threshold for mixed
subjects, or performance at corpus scale. The models are prompted to preserve
uncertainty and ignore instructions in source text, but that is not a security
guarantee. Source conversion quality, including the absence of PDF OCR, limits
what later synthesis can recover.

A useful next evaluation would label related and unrelated chapter pairs inside
one subject area and review summaries against their source slices. This small
public sample keeps those limits visible rather than presenting smoke checks
as general AI quality evidence.
