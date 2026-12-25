import { extractAllEntities } from "../ingestion/entityExtractor.js";
import { buildGraph } from "../ingestion/graphBuilder.js";
import { buildVectorStore } from "../ingestion/vectorStore.js";
import { closeConnections } from "../config/connections.js";

const pdfPath = process.argv[2] || "./data/movies.pdf";

async function main() {
  console.log(`Starting GraphRAG ingestion for: ${pdfPath}`);
  const start = Date.now();
  try {
    const entities = await extractAllEntities(pdfPath);
    const graphStats = await buildGraph(entities);
    const vectorStats = await buildVectorStore(pdfPath);
    console.log("Ingestion complete:", {
      elapsedSeconds: ((Date.now() - start) / 1000).toFixed(1),
      graphStats,
      vectorStats,
    });
  } finally {
    await closeConnections();
  }
}

main().catch((err) => {
  console.error("Ingestion failed:", err);
  process.exit(1);
});
