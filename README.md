# Symbiosis POC

Symbiosis is a local-first prototype for collaborative AI: a human enters a product or engineering
problem, local tools retrieve relevant context, and a low-latency model loop turns that context into
better questions, risks, alternatives, and a decision brief.

The implementation lives in `poc/` and includes:

- Node/TypeScript web server and browser UI
- local MCP server for vault scan, indexing, retrieval, and memory writes
- Jina embeddings/reranking with Chroma vector storage
- OpenAI streaming, Realtime voice, and still-frame screen analysis
- local analytics for latency, tokens, and tool events

Start with [poc/README.md](poc/README.md), then open the neutral architecture tracker at
[output/symbiosis-poc-tracker.html](output/symbiosis-poc-tracker.html). For a compact codebase
walkthrough, open [output/symbiosis-codebase-guide.html](output/symbiosis-codebase-guide.html).

Private source documents, local env files, Chroma data, generated memory, node modules, and private
screenshots are intentionally ignored by git.
