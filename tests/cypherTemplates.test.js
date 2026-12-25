import { describe, expect, it } from "vitest";
import {
  buildCypher,
  buildDescribeCypher,
  buildPathCypher,
  validateLabel,
} from "../src/retrieval/cypherTemplates.js";

describe("Cypher template whitelist & injection guardrails", () => {
  it("builds parameterized read-only Cypher from valid plans", () => {
    const { cypher, params } = buildCypher({
      steps: [
        { type: "traversal", from: "Director", rel: "DIRECTED", to: "Movie" },
        { type: "filter", field: "Director.name", op: "=", value: "Christopher Nolan" },
        { type: "projection", fields: ["Movie.title", "Movie.year"], distinct: true },
        { type: "limit", value: 10 },
      ],
    });

    expect(cypher).toContain("MATCH (d:Director)-[:DIRECTED]->(m:Movie)");
    expect(cypher).toContain("WHERE d.name = $p0");
    expect(cypher).toContain("RETURN DISTINCT m.title, m.year");
    expect(cypher).toContain("LIMIT 10");
    expect(params).toEqual({ p0: "Christopher Nolan" });
  });

  it("blocks invalid labels, properties, relationships, and Cypher injection", () => {
    expect(() => validateLabel("AdminUser")).toThrow();

    expect(() =>
      buildCypher({
        steps: [
          { type: "traversal", from: "Movie", rel: "DELETE_NODE", to: "Director" },
          { type: "projection", fields: ["Movie.title"] },
        ],
      })
    ).toThrow(/Invalid relationship/);

    expect(() =>
      buildCypher({
        steps: [
          { type: "traversal", from: "Director", rel: "DIRECTED", to: "Movie" },
          { type: "filter", field: "Director.password", op: "=", value: "x" },
          { type: "projection", fields: ["Movie.title"] },
        ],
      })
    ).toThrow(/Invalid property/);

    expect(() =>
      buildPathCypher("Movie) DETACH DELETE (n", "Inception", "Director", "Nolan")
    ).toThrow(/Invalid node label/);
  });

  it("builds safe describe and shortest-path Cypher queries", () => {
    const desc = buildDescribeCypher("Movie", "Inception");
    expect(desc.cypher).toContain("MATCH (m:Movie {title: $name})");
    expect(desc.params).toEqual({ name: "Inception" });

    const path = buildPathCypher("Actor", "Leonardo DiCaprio", "Director", "Christopher Nolan");
    expect(path.cypher).toContain("shortestPath");
    expect(path.params).toEqual({
      fromName: "Leonardo DiCaprio",
      toName: "Christopher Nolan",
    });
  });
});
