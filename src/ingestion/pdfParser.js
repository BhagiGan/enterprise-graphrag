import fs from "fs";
import pdf from "pdf-parse/lib/pdf-parse.js";

export async function parsePdfFile(pdfPath) {
  const buffer = fs.readFileSync(pdfPath);
  const data = await pdf(buffer);
  return {
    numPages: data.numpages,
    text: data.text,
  };
}

export function chunkMovieText(rawText) {
  const blocks = rawText.split(/\n-{5,}\n/);
  const chunks = [];
  for (const block of blocks) {
    const text = block.trim();
    if (text && text.length >= 20) {
      chunks.push(text);
    }
  }
  return chunks;
}
