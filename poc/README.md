# Symbiosis Second-Brain POC

Local web POC for a collaborative thinking loop:

1. Scan and index one or more local document vaults.
2. Retrieve relevant context with Jina embeddings stored in Chroma.
3. Route vault, retrieval, and memory operations through local MCP tools.
4. Stream an OpenAI synthesis that asks better questions, maps risks, proposes alternatives, and writes a decision brief.

## Current Slice

The MVP demonstrates a human-machine collaboration layer on top of retrieval:

- source-grounded prompt contract with `[S1]`, `[S2]` citations
- rendered Markdown synthesis with section navigation
- source cards that explain why each retrieved chunk was used
- human follow-up panel for clarifying answers and updated reviews
- saved memory files with synthesis text, follow-up answers, source references, retrieval scores, and source excerpts
- browser speech recognition for a live editable transcript
- OpenAI Realtime WebRTC speech-to-speech foreground loop
- data-channel event handling for transcripts, assistant deltas, and status
- manual interrupt with `response.cancel` plus `output_audio_buffer.clear`
- background context warming through the real MCP `retrieve_context` tool
- compact background context packets injected into the live Realtime session
- local analytics for model usage, OpenAI tokens when available, estimated RAG/Jina tokens, first-token latency, total duration, and recent events
- still-frame screen capture: explicit browser screen share, user-triggered frame capture, OpenAI vision analysis, and optional RAG context

The voice path has two loops: WebRTC Realtime is the foreground interaction model, while
MCP/Jina/Chroma/OpenAI context packets run asynchronously as the background worker. This is still
POC-grade: the context packet is injected through client-side session updates. An enterprise version
should use a server-side sideband controller for private tools, policy checks, audit, and
observability.

## Environment

Copy `poc/.env.example` to your own local env file and fill in private values locally. Do not commit
real secrets or private vault paths.

```bash
export OPENAI_API_KEY=""
export JINA_API_KEY=""
export SYMBIOSIS_VAULT="./input"
export SYMBIOSIS_EXTRA_VAULTS=""
export CHROMA_URL="http://127.0.0.1:8000"
```

Defaults:

- `SYMBIOSIS_VAULT`: `input/`
- `SYMBIOSIS_EXTRA_VAULTS`: optional semicolon-separated extra local vault paths
- `SYMBIOSIS_VAULTS`: optional semicolon-separated override for the full vault list
- `CHROMA_URL`: `http://127.0.0.1:8000`
- `OPENAI_MODEL`: `gpt-4.1-mini`
- `OPENAI_REALTIME_MODEL`: `gpt-realtime-mini`
- `OPENAI_REALTIME_VOICE`: `marin`
- `OPENAI_REALTIME_TRANSCRIPT_MODEL`: `gpt-4o-mini-transcribe`
- `JINA_EMBED_MODEL`: `jina-embeddings-v3`
- `JINA_RERANK_MODEL`: `jina-reranker-v2-base-multilingual`
- `JINA_INDEX_BATCH_SIZE`: `8`
- `JINA_INDEX_BATCH_DELAY_MS`: `1200`

The default OpenAI text and Realtime models are intentionally lower-latency non-reasoning models for
the interactive demo. Override model env vars only when you deliberately want a slower or deeper run.

## Run

```bash
npm install
npm run dev
```

Open:

```text
http://127.0.0.1:8765
```

If you want to run services separately:

```bash
npm run chroma
npm run app
```

## Supported Input Formats

The ingester reads:

- Markdown and text: `.md`, `.txt`
- PDFs with embedded text: `.pdf`
- Word documents: `.docx`
- Spreadsheets: `.xlsx`, `.xls`

This is text extraction only. Image-only or scanned PDFs need OCR or a later vision pipeline.
Temporary Office lock files such as `~$...docx` are skipped.

Privacy note: indexing uses Jina embeddings, so extracted document text is sent to Jina for
embedding. That is acceptable for this local POC only if the indexed folder is intentionally chosen.
An enterprise version needs connector governance, redaction/classification, model-routing policy,
and a deployment option where embeddings stay inside the customer's trust boundary.

## Stage Boundaries

Stage 1 includes text RAG, MCP tools, streaming review output, source cards, and memory writes.
Stage 2 includes speech recognition, browser speech synthesis, OpenAI Realtime over WebRTC,
interruptible foreground interaction, and asynchronous background retrieval/reasoning.
Stage 3 includes explicit screen-share permission, still-frame capture, preview, and a vision + RAG
analysis endpoint. It does not do continuous recording.

## Public Repo Hygiene

This repository is prepared so local secrets and private working data stay out of git:

- `poc/.env*` is ignored except `poc/.env.example`
- `input/` contents are ignored except the neutral README/gitkeep files
- `poc/memory/` contents are ignored except `.gitkeep`
- Chroma data, build output, node modules, screenshots, and generated private artifacts are ignored
