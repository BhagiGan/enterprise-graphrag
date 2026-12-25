import { getLlm, getNeo4jDriver } from "../config/connections.js";
import { extractLlmText, parseJsonFromLlm } from "../utils/llmText.js";
import {
  buildCypher,
  buildDescribeCypher,
  buildPathCypher,
} from "./cypherTemplates.js";

export async function createQueryPlan(query, resolvedEntities, llmClient = getLlm()) {
  const entityContext = resolvedEntities.entities
    .map((e) => `"${e.searchTerm}" = ${e.label} (exact name in DB: "${e.nodeName}")`)
    .join("\n");

  const unresolvedContext =
    resolvedEntities.unresolved.length > 0
      ? `\nNOT FOUND in database: ${resolvedEntities.unresolved.join(", ")}`
      : "";

  const prompt = `You are a query planner for a movie knowledge graph.

RESOLVED ENTITIES (already verified in the database):
${entityContext}${unresolvedContext}

GRAPH SCHEMA:
Nodes: Movie(title,year), Director(name), Actor(name), Genre(name), Theme(name), Award(name,category)
Relationships: Director-[:DIRECTED]->Movie, Actor-[:ACTED_IN]->Movie, Movie-[:BELONGS_TO]->Genre, Movie-[:EXPLORES]->(Theme), Movie-[:WON]->Award

OUTPUT a JSON plan using ONLY these step types:
1. "traversal": {"type":"traversal","from":"Label","rel":"RELATIONSHIP","to":"Label"}
2. "filter": {"type":"filter","field":"Label.property","op":"=","value":"some value"}
3. "projection": {"type":"projection","fields":["Label.property"],"distinct":true/false}
4. "aggregation": {"type":"aggregation","function":"count","field":"Label.property","alias":"name","groupBy":"Label.property"}
5. "sort": {"type":"sort","field":"Label.property","direction":"ASC/DESC"}
6. "limit": {"type":"limit","value":number}
7. "describe": {"type":"describe","label":"Label","name":"exact node name"}
8. "path": {"type":"path","fromLabel":"Label","fromName":"name","toLabel":"Label","toName":"name"}

Respond ONLY with valid JSON: {"steps":[...]}`;

  const response = await llmClient.invoke([
    { role: "system", content: prompt },
    { role: "human", content: query },
  ]);

  const parsed = parseJsonFromLlm(response.content);
  if (!parsed || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error("Query planning failed. Please rephrase your question.");
  }
  return parsed;
}

function normalizeRecords(records) {
  return records.map((record) => {
    const obj = {};
    record.keys.forEach((key) => {
      const value = record.get(key);
      obj[key] = typeof value === "object" && value?.toNumber ? value.toNumber() : value;
    });
    return obj;
  });
}

export async function handleGraphQuery(query, resolvedEntities, deps = {}) {
  const llmClient = deps.llm || getLlm();
  const driver = deps.driver || getNeo4jDriver();

  const plan = await createQueryPlan(query, resolvedEntities, llmClient);
  const firstStep = plan.steps[0];

  let querySpec;
  if (firstStep.type === "describe") {
    querySpec = buildDescribeCypher(firstStep.label, firstStep.name);
  } else if (firstStep.type === "path") {
    querySpec = buildPathCypher(
      firstStep.fromLabel,
      firstStep.fromName,
      firstStep.toLabel,
      firstStep.toName
    );
  } else {
    querySpec = buildCypher(plan);
  }

  const session = driver.session({ defaultAccessMode: "READ" });
  let records;
  try {
    const result = await session.run(querySpec.cypher, querySpec.params);
    records = normalizeRecords(result.records);
  } finally {
    await session.close();
  }

  if (records.length === 0 || records[0]?.error) {
    const errorMsg = records[0]?.error || "No matching records found in the knowledge graph.";
    return {
      answer: `I couldn't find an answer: ${errorMsg}`,
      cypher: querySpec.cypher,
      params: querySpec.params,
      plan,
      records,
    };
  }

  const responsePrompt = `Given the question and database results, provide a clear, accurate natural language answer.
Do NOT mention databases, Cypher, or JSON. Include relevant details directly from the results.

Question: ${query}

Database Results:
${JSON.stringify(records.slice(0, 50), null, 2)}
${records.length > 50 ? `\n... and ${records.length - 50} more results` : ""}`;

  const response = await llmClient.invoke([
    {
      role: "system",
      content: "You are a factual assistant. Answer ONLY from the provided results in plain text.",
    },
    { role: "human", content: responsePrompt },
  ]);

  return {
    answer: extractLlmText(response.content),
    cypher: querySpec.cypher,
    params: querySpec.params,
    plan,
    records,
  };
}
