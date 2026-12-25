# Enterprise Hybrid GraphRAG Platform

A full-stack **Hybrid Knowledge Graph + Vector Retrieval** platform combining **Neo4j**, **Pinecone**, **Google Gemini**, **Express**, and **React + Tailwind CSS**—built with entity resolution, whitelisted read-only Cypher generation, hybrid vector+graph reranking, explainability tracing, and an automated evaluation suite.

## Why Hybrid GraphRAG?

Plain vector search struggles on relational, multi-hop, and aggregation queries (*"How is DiCaprio related to Nolan?"*, *"How many Sci-Fi movies are in the catalog?"*, *"Action movies with Tom Hardy"*). This system solves both retrieval classes:

```
User Query
   │
   ▼
[1] Entity Resolution (Gemini + Neo4j exact/fuzzy node lookup)
   │   "Nolan" ──► Director("Christopher Nolan")
   ▼
[2] Query Classifier (graph | similarity | hybrid)
   │
   ├──► graph ───────► LLM JSON Plan ─► Whitelisted Cypher Builder ─► Neo4j (READ-ONLY)
   │
   └──► similarity ──► Pinecone Top-K ─► Neo4j Constraint Filter & Hybrid Rerank ─► Answer
        / hybrid
```

## Key Engineering Highlights

- **Cypher Injection Defense (`src/retrieval/cypherTemplates.js`)**: The LLM never writes raw Cypher. It outputs a structured JSON plan validated against label, property, relationship, and operator whitelists before compiling parameterized read-only Cypher (`buildCypher`, `buildDescribeCypher`, `buildPathCypher`).
- **Entity Disambiguation (`src/retrieval/entityResolver.js`)**: Resolves partial terms across all 6 Neo4j labels (`Movie`, `Director`, `Actor`, `Genre`, `Theme`, `Award`) before planning or routing.
- **Hybrid Constrained Similarity (`src/retrieval/similarityHandler.js`)**: Combines Pinecone semantic vector scores with Neo4j genre/director/actor/theme constraints and graph-overlap reranking.
- **Full Explainability Trace (`src/retrieval/pipeline.js`)**: Every response includes resolved entities, routing reasoning, executed Cypher + parameters, hybrid scores, and per-stage latency timings.
- **Retrieval & Safety Eval Harness (`src/eval/runEval.js`)**: Benchmarks route accuracy, entity grounding, answer accuracy, and Cypher injection defense.
- **Demo + Live Modes (`src/server/app.js`, `web/src/App.jsx`)**: Runs out-of-the-box in offline demo mode for instant UI/API inspection, or connects to live Neo4j Aura, Pinecone, and Gemini via `.env`.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Run tests & evaluation benchmark (offline, no API keys needed):**
   ```bash
   npm test
   npm run eval
   ```
3. **Start the API + React Console (Demo or Live mode):**
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173`.
4. **(Optional) Configure Live Mode & Ingest PDF:**
   Copy `.env.example` to `.env`, fill in `NEO4J_*`, `PINECONE_*`, and `GEMINI_API_KEY`, then run:
   ```bash
   npm run index -- ./data/movies.pdf
   ```
