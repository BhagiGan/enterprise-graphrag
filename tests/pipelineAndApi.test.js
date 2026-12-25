import { describe, expect, it } from "vitest";
import { createOfflineDeps } from "../src/eval/offlineFixtures.js";
import { runGraphRagQuery } from "../src/retrieval/pipeline.js";
import { runEvaluationSuite } from "../src/eval/runEval.js";
import { createApp } from "../src/server/app.js";

describe("Hybrid GraphRAG pipeline & evaluation suite", () => {
  it("resolves partial entity names and executes multi-hop graph queries", async () => {
    const deps = createOfflineDeps();
    const res = await runGraphRagQuery("How is DiCaprio related to Nolan?", deps);

    expect(res.trace.route).toBe("graph");
    expect(res.trace.resolvedEntities.map((e) => e.nodeName)).toContain("Leonardo DiCaprio");
    expect(res.trace.resolvedEntities.map((e) => e.nodeName)).toContain("Christopher Nolan");
    expect(res.trace.cypher).toContain("shortestPath");
    expect(res.answer).toContain("Inception");
  });

  it("runs hybrid constrained similarity (Pinecone + Neo4j genre filter)", async () => {
    const deps = createOfflineDeps();
    const res = await runGraphRagQuery("Recommend Sci-Fi movies similar to Inception", deps);

    expect(res.trace.route).toBe("hybrid");
    expect(res.trace.vectorCandidatesCount).toBeGreaterThan(0);
    expect(res.trace.graphMatchedCount).toBeGreaterThan(0);
    expect(res.trace.matchedMovies.every((m) => m.genres.includes("Sci-Fi"))).toBe(true);
  });

  it("passes 100% of offline evaluation & Cypher safety benchmarks", async () => {
    const report = await runEvaluationSuite(createOfflineDeps());
    expect(report.summary.routeAccuracyPercent).toBe(100);
    expect(report.summary.entityResolutionPercent).toBe(100);
    expect(report.summary.groundedAnswerPercent).toBe(100);
    expect(report.summary.cypherSafetyPassPercent).toBe(100);
  });

  it("serves Express /api/query and /api/eval endpoints cleanly", async () => {
    const app = createApp(createOfflineDeps());
    const server = app.listen(0);
    const { port } = server.address();

    try {
      const evalRes = await fetch(`http://127.0.0.1:${port}/api/eval`);
      expect(evalRes.status).toBe(200);
      const evalJson = await evalRes.json();
      expect(evalJson.summary.cypherSafetyPassPercent).toBe(100);

      const badRes = await fetch(`http://127.0.0.1:${port}/api/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "a" }),
      });
      expect(badRes.status).toBe(400);

      const queryRes = await fetch(`http://127.0.0.1:${port}/api/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Action movies with Tom Hardy", mode: "demo" }),
      });
      expect(queryRes.status).toBe(200);
      const queryJson = await queryRes.json();
      expect(queryJson.trace.route).toBe("graph");
      expect(queryJson.trace.resolvedEntities.map((e) => e.nodeName)).toContain("Tom Hardy");
      expect(queryJson.answer).toContain("Inception");
    } finally {
      server.close();
    }
  });
});
