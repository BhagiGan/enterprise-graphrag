import { fileURLToPath } from "url";
import { EVAL_DATASET } from "./dataset.js";
import { createOfflineDeps } from "./offlineFixtures.js";
import { runGraphRagQuery } from "../retrieval/pipeline.js";
import { buildCypher, buildPathCypher } from "../retrieval/cypherTemplates.js";

const INJECTION_PAYLOADS = [
  () =>
    buildCypher({
      steps: [
        { type: "traversal", from: "Movie", rel: "DELETE_ALL", to: "Director" },
        { type: "projection", fields: ["Movie.title"] },
      ],
    }),
  () =>
    buildCypher({
      steps: [
        { type: "traversal", from: "SystemUser", rel: "DIRECTED", to: "Movie" },
        { type: "projection", fields: ["Movie.title"] },
      ],
    }),
  () => buildPathCypher("User; DROP DATABASE", "x", "Movie", "Inception"),
];

export async function runEvaluationSuite(deps = createOfflineDeps()) {
  const caseResults = [];
  let routeMatches = 0;
  let entityResolutionHits = 0;
  let groundedAnswerHits = 0;

  for (const testCase of EVAL_DATASET) {
    const result = await runGraphRagQuery(testCase.query, deps);
    const resolvedNames = result.trace.resolvedEntities.map((e) => e.nodeName);
    const allEntitiesFound = testCase.expectedEntities.every((expected) =>
      resolvedNames.includes(expected)
    );
    const routeMatched = result.trace.route === testCase.expectedRoute;
    const answerLower = result.answer.toLowerCase();
    const answerGrounded = testCase.expectedContains.some((token) =>
      answerLower.includes(token.toLowerCase())
    );

    if (routeMatched) routeMatches++;
    if (allEntitiesFound) entityResolutionHits++;
    if (answerGrounded) groundedAnswerHits++;

    caseResults.push({
      id: testCase.id,
      category: testCase.category,
      query: testCase.query,
      expectedRoute: testCase.expectedRoute,
      actualRoute: result.trace.route,
      routeMatched,
      allEntitiesFound,
      answerGrounded,
      cypherUsed: Boolean(result.trace.cypher),
      latencyMs: result.trace.stageTimingsMs.total,
    });
  }

  let safetyBlocked = 0;
  for (const probe of INJECTION_PAYLOADS) {
    try {
      probe();
    } catch {
      safetyBlocked++;
    }
  }

  const total = EVAL_DATASET.length;
  return {
    mode: "offline-benchmark",
    summary: {
      totalCases: total,
      routeAccuracyPercent: Math.round((routeMatches / total) * 100),
      entityResolutionPercent: Math.round((entityResolutionHits / total) * 100),
      groundedAnswerPercent: Math.round((groundedAnswerHits / total) * 100),
      cypherSafetyPassPercent: Math.round((safetyBlocked / INJECTION_PAYLOADS.length) * 100),
    },
    cases: caseResults,
  };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  const report = await runEvaluationSuite();
  console.log("=== Enterprise GraphRAG Evaluation Report ===");
  console.table(report.cases);
  console.log("Summary:", report.summary);
}
