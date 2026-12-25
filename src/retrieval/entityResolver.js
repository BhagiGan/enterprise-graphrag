import { getLlm, getNeo4jDriver } from "../config/connections.js";
import { parseJsonFromLlm } from "../utils/llmText.js";

const NODE_TYPES = [
  { label: "Movie", property: "title" },
  { label: "Director", property: "name" },
  { label: "Actor", property: "name" },
  { label: "Genre", property: "name" },
  { label: "Theme", property: "name" },
  { label: "Award", property: "name" },
];

export async function extractEntities(query, llmClient = getLlm()) {
  const response = await llmClient.invoke([
    {
      role: "system",
      content: `You extract entity names from movie-related queries.

Extract ALL names, titles, and specific terms from the query.
Do NOT extract generic words like "movies", "recommend", "find", "show".
Do NOT extract adjectives like "good", "best", "latest".
DO extract: person names, movie titles, genre names, theme names, award names.

Respond ONLY with a JSON array of strings. No markdown, no backticks.`,
    },
    { role: "human", content: query },
  ]);

  const parsed = parseJsonFromLlm(response.content, []);
  return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string" && v.trim()) : [];
}

export async function resolveEntity(entityName, driver = getNeo4jDriver()) {
  const session = driver.session({ defaultAccessMode: "READ" });
  const matches = [];

  try {
    for (const { label, property } of NODE_TYPES) {
      const exactResult = await session.run(
        `MATCH (n:${label})
         WHERE toLower(n.${property}) = toLower($name)
         RETURN n.${property} AS nodeName, labels(n)[0] AS label
         LIMIT 5`,
        { name: entityName }
      );

      if (exactResult.records.length > 0) {
        for (const record of exactResult.records) {
          matches.push({
            searchTerm: entityName,
            label: record.get("label"),
            nodeName: record.get("nodeName"),
            matchType: "exact",
          });
        }
        continue;
      }

      const partialResult = await session.run(
        `MATCH (n:${label})
         WHERE toLower(n.${property}) CONTAINS toLower($name)
         RETURN n.${property} AS nodeName, labels(n)[0] AS label
         LIMIT 5`,
        { name: entityName }
      );

      for (const record of partialResult.records) {
        matches.push({
          searchTerm: entityName,
          label: record.get("label"),
          nodeName: record.get("nodeName"),
          matchType: "partial",
        });
      }
    }
  } finally {
    await session.close();
  }

  const exactMatches = matches.filter((m) => m.matchType === "exact");
  return exactMatches.length > 0 ? exactMatches : matches;
}

export async function resolveQueryEntities(query, deps = {}) {
  const llmClient = deps.llm || getLlm();
  const driver = deps.driver || getNeo4jDriver();

  const entityNames = await extractEntities(query, llmClient);
  if (entityNames.length === 0) {
    return { query, entities: [], unresolved: [] };
  }

  const entities = [];
  const unresolved = [];

  for (const name of entityNames) {
    const matches = await resolveEntity(name, driver);
    if (matches.length > 0) {
      entities.push(...matches);
    } else {
      unresolved.push(name);
    }
  }

  return { query, entities, unresolved };
}
