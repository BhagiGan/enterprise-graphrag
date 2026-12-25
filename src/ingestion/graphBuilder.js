import { getNeo4jDriver } from "../config/connections.js";

export async function insertMovieGraph(entity, driver = getNeo4jDriver()) {
  const session = driver.session();
  try {
    await session.executeWrite(async (tx) => {
      await tx.run(
        `MERGE (m:Movie {title: $title})
         SET m.year = $year`,
        { title: entity.movie.title, year: entity.movie.year }
      );

      if (entity.director?.name) {
        await tx.run(
          `MERGE (d:Director {name: $name})
           MERGE (m:Movie {title: $title})
           MERGE (d)-[:DIRECTED]->(m)`,
          { name: entity.director.name, title: entity.movie.title }
        );
      }

      for (const actorName of entity.actors || []) {
        await tx.run(
          `MERGE (a:Actor {name: $name})
           MERGE (m:Movie {title: $title})
           MERGE (a)-[:ACTED_IN]->(m)`,
          { name: actorName, title: entity.movie.title }
        );
      }

      for (const genreName of entity.genres || []) {
        await tx.run(
          `MERGE (g:Genre {name: $name})
           MERGE (m:Movie {title: $title})
           MERGE (m)-[:BELONGS_TO]->(g)`,
          { name: genreName, title: entity.movie.title }
        );
      }

      for (const themeName of entity.themes || []) {
        await tx.run(
          `MERGE (t:Theme {name: $name})
           MERGE (m:Movie {title: $title})
           MERGE (m)-[:EXPLORES]->(t)`,
          { name: themeName, title: entity.movie.title }
        );
      }

      for (const awardName of entity.awards || []) {
        const match = awardName.match(/^(.+?)\s*\((.+)\)$/);
        if (match) {
          await tx.run(
            `MERGE (aw:Award {name: $awardType, category: $category})
             MERGE (m:Movie {title: $title})
             MERGE (m)-[:WON]->(aw)`,
            {
              awardType: match[1].trim(),
              category: match[2].trim(),
              title: entity.movie.title,
            }
          );
        }
      }
    });
  } finally {
    await session.close();
  }
}

export async function buildGraph(entities, driver = getNeo4jDriver()) {
  const indexSession = driver.session();
  try {
    await indexSession.run("CREATE INDEX IF NOT EXISTS FOR (m:Movie) ON (m.title)");
    await indexSession.run("CREATE INDEX IF NOT EXISTS FOR (d:Director) ON (d.name)");
    await indexSession.run("CREATE INDEX IF NOT EXISTS FOR (a:Actor) ON (a.name)");
    await indexSession.run("CREATE INDEX IF NOT EXISTS FOR (g:Genre) ON (g.name)");
    await indexSession.run("CREATE INDEX IF NOT EXISTS FOR (t:Theme) ON (t.name)");
    await indexSession.run("CREATE INDEX IF NOT EXISTS FOR (aw:Award) ON (aw.name, aw.category)");
  } finally {
    await indexSession.close();
  }

  for (const entity of entities) {
    await insertMovieGraph(entity, driver);
  }

  const statsSession = driver.session({ defaultAccessMode: "READ" });
  try {
    const nodeCount = await statsSession.run("MATCH (n) RETURN count(n) AS count");
    const relCount = await statsSession.run("MATCH ()-[r]->() RETURN count(r) AS count");
    return {
      moviesInserted: entities.length,
      nodes: toNum(nodeCount.records[0]?.get("count")),
      relationships: toNum(relCount.records[0]?.get("count")),
    };
  } finally {
    await statsSession.close();
  }
}

function toNum(val) {
  return typeof val === "object" && val?.toNumber ? val.toNumber() : Number(val || 0);
}
