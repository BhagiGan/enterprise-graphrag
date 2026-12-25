import { getLlm } from "../config/connections.js";
import { parseJsonFromLlm } from "../utils/llmText.js";

export async function classifyQuery(query, resolvedEntities, llmClient = getLlm()) {
  const entityContext =
    resolvedEntities.entities.length > 0
      ? resolvedEntities.entities
          .map((e) => `"${e.searchTerm}" is a ${e.label} (full name: "${e.nodeName}")`)
          .join("\n")
      : "No entities were found in the database.";

  const unresolvedContext =
    resolvedEntities.unresolved.length > 0
      ? `\nUnresolved terms: ${resolvedEntities.unresolved.join(", ")}`
      : "";

  const prompt = `You are a query classifier for a hybrid GraphRAG system.

RESOLVED ENTITIES:
${entityContext}${unresolvedContext}

CLASSIFY the query as ONE of:
1. "graph" — factual, descriptive, path-finding, aggregation, or filtered lookups answerable directly from the Knowledge Graph.
2. "similarity" — open-ended recommendations or "movies like X" where semantic vector similarity + graph overlap is needed.
3. "hybrid" — similarity/recommendation queries that ALSO include explicit graph constraints (e.g., "Sci-Fi movies similar to Inception", "Christopher Nolan thrillers like Memento").

Respond ONLY with JSON: {"type": "graph" | "similarity" | "hybrid", "reasoning": "one sentence"}`;

  const response = await llmClient.invoke([
    { role: "system", content: prompt },
    { role: "human", content: query },
  ]);

  const parsed = parseJsonFromLlm(response.content);
  if (parsed && ["graph", "similarity", "hybrid"].includes(parsed.type)) {
    return parsed;
  }

  return { type: "graph", reasoning: "Default structured fallback" };
}
