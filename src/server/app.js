import express from "express";
import cors from "cors";
import { z } from "zod";
import {
  checkConnectionsHealth,
  getNeo4jDriver,
  isLiveConfigured,
} from "../config/connections.js";
import { runGraphRagQuery } from "../retrieval/pipeline.js";
import { buildDescribeCypher } from "../retrieval/cypherTemplates.js";
import { createOfflineDeps, SAMPLE_MOVIES } from "../eval/offlineFixtures.js";
import { runEvaluationSuite } from "../eval/runEval.js";

const queryRequestSchema = z.object({
  query: z.string().trim().min(2, "Query must be at least 2 characters").max(500),
  mode: z.enum(["auto", "live", "demo"]).optional().default("auto"),
});

const entityQuerySchema = z.object({
  label: z.enum(["Movie", "Director", "Actor", "Genre", "Theme", "Award"]),
  name: z.string().trim().min(1).max(200),
  mode: z.enum(["auto", "live", "demo"]).optional().default("auto"),
});

export function createApp(customDeps = null) {
  const app = express();
  const offlineDeps = createOfflineDeps();

  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || "*",
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", async (_req, res) => {
    const connections = await checkConnectionsHealth();
    res.json({
      status: "ok",
      liveConfigured: isLiveConfigured(),
      connections,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/graph/stats", async (req, res, next) => {
    try {
      const mode = req.query.mode === "demo" || !isLiveConfigured() ? "demo" : "live";
      if (mode === "demo" && !customDeps) {
        return res.json({
          mode: "demo",
          movies: SAMPLE_MOVIES.length,
          directors: new Set(SAMPLE_MOVIES.map((m) => m.director)).size,
          actors: new Set(SAMPLE_MOVIES.flatMap((m) => m.actors)).size,
          genres: new Set(SAMPLE_MOVIES.flatMap((m) => m.genres)).size,
          sampleTitles: SAMPLE_MOVIES.map((m) => m.title),
        });
      }

      const driver = customDeps?.driver || getNeo4jDriver();
      const session = driver.session({ defaultAccessMode: "READ" });
      try {
        const result = await session.run(`
          MATCH (n)
          WITH labels(n)[0] AS label, count(n) AS cnt
          RETURN label, cnt
        `);
        const counts = {};
        for (const record of result.records) {
          const val = record.get("cnt");
          counts[record.get("label")] = typeof val === "object" && val?.toNumber ? val.toNumber() : Number(val);
        }
        res.json({ mode: "live", counts });
      } finally {
        await session.close();
      }
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/graph/entity", async (req, res, next) => {
    const parsed = entityQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid parameters" });
    }

    try {
      const { label, name, mode } = parsed.data;
      const useDemo = mode === "demo" || (mode === "auto" && !isLiveConfigured() && !customDeps);
      const driver = useDemo ? offlineDeps.driver : customDeps?.driver || getNeo4jDriver();
      const { cypher, params } = buildDescribeCypher(label, name);

      const session = driver.session({ defaultAccessMode: "READ" });
      try {
        const result = await session.run(cypher, params);
        const records = result.records.map((record) => {
          const obj = {};
          record.keys.forEach((k) => {
            const v = record.get(k);
            obj[k] = typeof v === "object" && v?.toNumber ? v.toNumber() : v;
          });
          return obj;
        });
        res.json({
          mode: useDemo ? "demo" : "live",
          cypher,
          records,
        });
      } finally {
        await session.close();
      }
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/query", async (req, res, next) => {
    const parsed = queryRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid query payload" });
    }

    try {
      const { query, mode } = parsed.data;
      if (mode === "live" && !isLiveConfigured() && !customDeps) {
        return res.status(400).json({
          error: "Live mode requires NEO4J_*, PINECONE_*, and GEMINI_API_KEY in .env. Switch to demo mode or configure .env.",
        });
      }

      const useDemo = mode === "demo" || (mode === "auto" && !isLiveConfigured() && !customDeps);
      const deps = useDemo ? offlineDeps : customDeps || {};
      const result = await runGraphRagQuery(query, deps);

      res.json({
        mode: useDemo ? "demo" : "live",
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/eval", async (_req, res, next) => {
    try {
      const report = await runEvaluationSuite(offlineDeps);
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  app.use((err, _req, res, _next) => {
    console.error("API error:", err);
    res.status(500).json({ error: err.message || "Internal server error" });
  });

  return app;
}
