export function extractLlmText(content) {
  if (typeof content === "string") {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .filter((block) => typeof block === "string" || block?.type === "text")
      .map((block) => (typeof block === "string" ? block : block.text))
      .join("\n")
      .trim();
  }
  return "";
}

export function parseJsonFromLlm(content, fallbackValue = null) {
  const cleaned = extractLlmText(content)
    .replace(/```json\n?/g, "")
    .replace(/```\n?/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    return fallbackValue;
  }
}
