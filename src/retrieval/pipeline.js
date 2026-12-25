import { resolveQueryEntities } from "./entityResolver.js";
import { classifyQuery } from "./queryClassifier.js";
import { handleGraphQuery } from "./graphHandler.js";
import { handleSimilarityQuery } from "./similarityHandler.js";

export async function runGraphRagQuery(query, deps = {}) {
  const overallStart = Date.now();

  const resolveStart = Date.now();
  const resolved = await resolveQueryEntities(query, deps);
  const resolveMs = Date.now() - resolveStart;

  const classifyStart = Date.now();
  const classification = await classifyQuery(query, resolved, deps.llm);
  const classifyMs = Date.now() - classifyStart;

  const executeStart = Date.now();
  let answer;
  let cypher = null;
  let cypherParams = null;
  let vectorCandidatesCount = 0;
  let graphMatchedCount = 0;
  let matchedMovies = [];

  if (classification.type === "similarity" || classification.type === "hybrid") {
    const simResult = await handleSimilarityQuery(query, resolved, deps);
    answer = simResult.answer;
    vectorCandidatesCount = simResult.vectorCandidatesCount;
    graphMatchedCount = simResult.graphMatchedCount;
    matchedMovies = simResult.matchedMovies;
  } else {
    const graphResult = await handleGraphQuery(query, resolved, deps);
    answer = graphResult.answer;
    cypher = graphResult.cypher;
    cypherParams = graphResult.params;
    graphMatchedCount = graphResult.records?.length ?? 0;
  }

  const executeMs = Date.now() - executeStart;
  const totalMs = Date.now() - overallStart;

  return {
    query,
    answer,
    trace: {
      route: classification.type,
      reasoning: classification.reasoning,
      resolvedEntities: resolved.entities,
      unresolvedEntities: resolved.unresolved,
      cypher,
      cypherParams,
      vectorCandidatesCount,
      graphMatchedCount,
      matchedMovies,
      stageTimingsMs: {
        entityResolution: resolveMs,
        classification: classifyMs,
        execution: executeMs,
        total: totalMs,
      },
    },
  };
}
