import { createPartFromUri } from "@google/genai";
import { getGenAI } from "../config/connections.js";

const EXTRACTION_PROMPT = `You are a precise entity extractor for a movie knowledge graph.

From the attached PDF, extract movies {START} through {END} (by their order in the document).

For EACH movie, output this EXACT JSON structure:
{
  "movie": {"title": "string", "year": number},
  "director": {"name": "string"},
  "actors": ["string"],
  "genres": ["string"],
  "themes": ["string"],
  "awards": ["string"]
}

Rules:
- If awards say "None", return awards as empty array []
- Keep exact names as written in the PDF
- Year must be a number, not string
- Return a JSON ARRAY of objects: [{...}, {...}, ...]
- Return ONLY valid JSON. No markdown, no backticks, no explanation.`;

export async function uploadPdfToGemini(pdfPath, genaiClient = getGenAI()) {
  const file = await genaiClient.files.upload({
    file: pdfPath,
    config: { mimeType: "application/pdf" },
  });

  let fileInfo = await genaiClient.files.get({ name: file.name });
  while (fileInfo.state === "PROCESSING") {
    await new Promise((r) => setTimeout(r, 3000));
    fileInfo = await genaiClient.files.get({ name: file.name });
  }

  if (fileInfo.state === "FAILED") {
    throw new Error("PDF upload processing failed");
  }
  return fileInfo;
}

async function extractBatch(fileInfo, start, end, genaiClient, attempt = 1) {
  const maxRetries = 3;
  const prompt = EXTRACTION_PROMPT.replace("{START}", String(start)).replace("{END}", String(end));

  try {
    const response = await genaiClient.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [createPartFromUri(fileInfo.uri, fileInfo.mimeType), { text: prompt }],
        },
      ],
    });

    const raw = response.text.trim().replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (err) {
    if (attempt < maxRetries) {
      const is429 = err.message?.includes("429");
      const waitMs = (is429 ? attempt * 30 : attempt * 10) * 1000;
      await new Promise((r) => setTimeout(r, waitMs));
      return extractBatch(fileInfo, start, end, genaiClient, attempt + 1);
    }
    return [];
  }
}

export async function extractAllEntities(pdfPath, totalMovies = 1000, batchSize = 50, genaiClient = getGenAI()) {
  const fileInfo = await uploadPdfToGemini(pdfPath, genaiClient);
  const totalBatches = Math.ceil(totalMovies / batchSize);
  const allBatches = Array.from({ length: totalBatches }, (_, i) => ({
    start: i * batchSize + 1,
    end: Math.min((i + 1) * batchSize, totalMovies),
  }));

  const CONCURRENCY = 5;
  const results = [];
  const failedBatches = [];

  for (let i = 0; i < allBatches.length; i += CONCURRENCY) {
    const chunk = allBatches.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(
      chunk.map((batch) =>
        extractBatch(fileInfo, batch.start, batch.end, genaiClient).then((res) => ({ batch, res }))
      )
    );
    for (const { batch, res } of batchResults) {
      if (res.length > 0) results.push(...res);
      else failedBatches.push(batch);
    }
    if (i + CONCURRENCY < allBatches.length) {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  for (const batch of failedBatches) {
    const retryRes = await extractBatch(fileInfo, batch.start, batch.end, genaiClient);
    if (retryRes.length > 0) results.push(...retryRes);
  }

  try {
    await genaiClient.files.delete({ name: fileInfo.name });
  } catch {
    // Gemini auto-deletes temporary uploads after 48 hours
  }

  return results;
}
