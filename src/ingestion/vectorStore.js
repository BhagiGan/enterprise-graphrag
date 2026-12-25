import { embedText, getPineconeIndex } from "../config/connections.js";
import { chunkMovieText, parsePdfFile } from "./pdfParser.js";

const EMBED_CONCURRENCY = 5;
const EMBED_DELAY_MS = 500;
const UPSERT_BATCH_SIZE = 100;

async function embedWithRetry(text, embedFn, maxRetries = 3) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await embedFn(text);
    } catch (err) {
      const is429 = err.message?.includes("429");
      const waitMs = (is429 ? attempt * 20 : attempt * 5) * 1000;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, waitMs));
      } else {
        return null;
      }
    }
  }
  return null;
}

export async function buildVectorStore(pdfPath, deps = {}) {
  const index = deps.pineconeIndex || getPineconeIndex();
  const embedFn = deps.embedText || ((t) => embedText(t));

  const { text: rawText, numPages } = await parsePdfFile(pdfPath);
  const chunks = chunkMovieText(rawText);

  if (chunks.length === 0) {
    throw new Error("No chunks created from PDF");
  }

  const vectors = [];
  let failed = 0;

  for (let i = 0; i < chunks.length; i += EMBED_CONCURRENCY) {
    const batch = chunks.slice(i, i + EMBED_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (chunk, j) => {
        const values = await embedWithRetry(chunk, embedFn);
        if (!values) return null;
        return {
          id: `chunk-${i + j}`,
          values,
          metadata: { text: chunk },
        };
      })
    );

    for (const r of results) {
      if (r) vectors.push(r);
      else failed++;
    }

    if (i + EMBED_CONCURRENCY < chunks.length) {
      await new Promise((r) => setTimeout(r, EMBED_DELAY_MS));
    }
  }

  for (let i = 0; i < vectors.length; i += UPSERT_BATCH_SIZE) {
    await index.upsert(vectors.slice(i, i + UPSERT_BATCH_SIZE));
  }

  const stats = await index.describeIndexStats();
  return {
    numPages,
    totalChunks: chunks.length,
    embeddedCount: vectors.length,
    failedCount: failed,
    totalRecordCount: stats.totalRecordCount ?? vectors.length,
  };
}
