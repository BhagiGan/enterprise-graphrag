import {
  embedText,
  getLlm,
  getNeo4jDriver,
  getPineconeIndex,
} from "../config/connections.js";
import { extractLlmText } from "../utils/llmText.js";

function extractTitleFromChunk(chunkText = "") {
  const match = chunkText.match(/Movie Title:\s*(.+)/i);
  return match ? match[1].trim() : null;
}

async function fetchMovieAttributes(movieTitle, driver) {
  const session = driver.session({ defaultAccessMode: "READ" });
  try {
    const genreRes = await session.run(
      `MATCH (m:Movie)-[:BELONGS_TO]->(g:Genre) WHERE m.title = $title RETURN g.name AS val`,
      { title: movieTitle }
    );
    const themeRes = await session.run(
      `MATCH (m:Movie)-[:EXPLORES]->(t:Theme) WHERE m.title = $title RETURN t.name AS val`,
      { title: movieTitle }
    );
    return {
      genres: genreRes.records.map((r) => r.get("val")),
      themes: themeRes.records.map((r) => r.get("val")),
    };
  } finally {
    await session.close();
  }
}

async function filterCandidatesByGraphConstraints(candidateTitles, constraints, driver) {
  if (candidateTitles.length === 0) return [];
  const session = driver.session({ defaultAccessMode: "READ" });

  try {
    const result = await session.run(
      `MATCH (m:Movie)
       WHERE m.title IN $titles
       OPTIONAL MATCH (m)-[:BELONGS_TO]->(g:Genre)
       OPTIONAL MATCH (d:Director)-[:DIRECTED]->(m)
       OPTIONAL MATCH (a:Actor)-[:ACTED_IN]->(m)
       OPTIONAL MATCH (m)-[:EXPLORES]->(t:Theme)
       WITH m,
            collect(DISTINCT g.name) AS genres,
            collect(DISTINCT d.name) AS directors,
            collect(DISTINCT a.name) AS actors,
            collect(DISTINCT t.name) AS themes
       WHERE (size($requiredGenres) = 0 OR any(x IN genres WHERE x IN $requiredGenres))
         AND (size($requiredDirectors) = 0 OR any(x IN directors WHERE x IN $requiredDirectors))
         AND (size($requiredActors) = 0 OR any(x IN actors WHERE x IN $requiredActors))
         AND (size($requiredThemes) = 0 OR any(x IN themes WHERE x IN $requiredThemes))
       RETURN m.title AS title, genres, directors, themes`,
      {
        titles: candidateTitles,
        requiredGenres: constraints.genres,
        requiredDirectors: constraints.directors,
        requiredActors: constraints.actors,
        requiredThemes: constraints.themes,
      }
    );

    return result.records.map((r) => ({
      title: r.get("title"),
      genres: r.get("genres") || [],
      directors: r.get("directors") || [],
      themes: r.get("themes") || [],
    }));
  } finally {
    await session.close();
  }
}

export async function handleSimilarityQuery(query, resolvedEntities, deps = {}) {
  const llmClient = deps.llm || getLlm();
  const driver = deps.driver || getNeo4jDriver();
  const index = deps.pineconeIndex || getPineconeIndex();
  const embedFn = deps.embedText || ((t) => embedText(t));

  const movieEntity = resolvedEntities.entities.find((e) => e.label === "Movie");
  const explicitGenres = resolvedEntities.entities
    .filter((e) => e.label === "Genre")
    .map((e) => e.nodeName);
  const explicitDirectors = resolvedEntities.entities
    .filter((e) => e.label === "Director")
    .map((e) => e.nodeName);
  const explicitActors = resolvedEntities.entities
    .filter((e) => e.label === "Actor")
    .map((e) => e.nodeName);
  const explicitThemes = resolvedEntities.entities
    .filter((e) => e.label === "Theme")
    .map((e) => e.nodeName);

  const searchSeed = movieEntity ? movieEntity.nodeName : query;
  const queryVector = await embedFn(searchSeed);
  const searchResults = await index.query({
    vector: queryVector,
    topK: movieEntity ? 50 : 25,
    includeMetadata: true,
  });

  const matches = searchResults.matches || [];
  if (matches.length === 0) {
    return {
      answer: "I couldn't find any matching movies in the vector store.",
      vectorCandidatesCount: 0,
      graphMatchedCount: 0,
      matchedMovies: [],
      sourceGenres: explicitGenres,
      sourceThemes: explicitThemes,
    };
  }

  let sourceGenres = [...explicitGenres];
  let sourceThemes = [...explicitThemes];
  if (movieEntity) {
    const attrs = await fetchMovieAttributes(movieEntity.nodeName, driver);
    if (sourceGenres.length === 0) sourceGenres = attrs.genres;
    if (sourceThemes.length === 0) sourceThemes = attrs.themes;
  }

  const candidateTitles = [];
  const scoreMap = {};
  const chunkMap = {};

  for (const match of matches) {
    const text = match.metadata?.text || "";
    const title = extractTitleFromChunk(text);
    if (title && (!movieEntity || title.toLowerCase() !== movieEntity.nodeName.toLowerCase())) {
      candidateTitles.push(title);
      chunkMap[title] = text;
      scoreMap[title] = match.score ?? 0;
    }
  }

  const hasGraphConstraints =
    sourceGenres.length > 0 ||
    explicitDirectors.length > 0 ||
    explicitActors.length > 0 ||
    explicitThemes.length > 0;

  let matchedMovies = [];
  if (hasGraphConstraints && candidateTitles.length > 0) {
    matchedMovies = await filterCandidatesByGraphConstraints(
      candidateTitles,
      {
        genres: sourceGenres,
        directors: explicitDirectors,
        actors: explicitActors,
        themes: explicitThemes,
      },
      driver
    );

    // Compute hybrid score combining vector similarity + genre/theme overlap
    matchedMovies = matchedMovies
      .map((m) => {
        const genreOverlap = m.genres.filter((g) => sourceGenres.includes(g)).length;
        const themeOverlap = m.themes.filter((t) => sourceThemes.includes(t)).length;
        const vectorScore = scoreMap[m.title] || 0;
        const hybridScore = Number((vectorScore + genreOverlap * 0.15 + themeOverlap * 0.1).toFixed(4));
        return { ...m, vectorScore, hybridScore };
      })
      .sort((a, b) => b.hybridScore - a.hybridScore);
  }

  const contextItems =
    matchedMovies.length > 0
      ? matchedMovies.slice(0, 15).map((m) => ({
          title: m.title,
          genres: m.genres.join(", "),
          hybridScore: m.hybridScore,
          chunkText: chunkMap[m.title] || "",
        }))
      : matches.slice(0, 15).map((m, idx) => ({
          title: extractTitleFromChunk(m.metadata?.text || "") || `Candidate ${idx + 1}`,
          genres: "",
          hybridScore: m.score ?? 0,
          chunkText: m.metadata?.text || "",
        }));

  const prompt = `The user asked: "${query}"
${movieEntity ? `Reference movie: "${movieEntity.nodeName}"` : ""}
${sourceGenres.length > 0 ? `Target genres: ${sourceGenres.join(", ")}` : ""}
${explicitDirectors.length > 0 ? `Required directors: ${explicitDirectors.join(", ")}` : ""}
${explicitActors.length > 0 ? `Required actors: ${explicitActors.join(", ")}` : ""}

Ranked candidates:
${contextItems.map((c) => `- ${c.title}${c.genres ? ` [Genres: ${c.genres}]` : ""}\n  Details: ${c.chunkText}`).join("\n\n")}

Recommend the best matches as a concise numbered list with 1-2 sentence explanations per title. Do not mention vector scores or databases.`;

  const response = await llmClient.invoke([
    {
      role: "system",
      content: "You are a movie recommendation expert. Respond ONLY with a numbered list in plain text.",
    },
    { role: "human", content: prompt },
  ]);

  return {
    answer: extractLlmText(response.content),
    vectorCandidatesCount: matches.length,
    graphMatchedCount: matchedMovies.length,
    matchedMovies: matchedMovies.slice(0, 10).map((m) => ({
      title: m.title,
      genres: m.genres,
      hybridScore: m.hybridScore,
    })),
    sourceGenres,
    sourceThemes,
  };
}
