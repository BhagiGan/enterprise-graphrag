// Deterministic in-memory Neo4j, Pinecone, and Gemini adapters for offline tests & demo mode.

export const SAMPLE_MOVIES = [
  {
    title: "Inception",
    year: 2010,
    director: "Christopher Nolan",
    actors: ["Leonardo DiCaprio", "Joseph Gordon-Levitt", "Tom Hardy"],
    genres: ["Sci-Fi", "Action", "Thriller"],
    themes: ["Dreams", "Subconscious", "Reality"],
    awards: [{ name: "Oscar", category: "Best Cinematography" }],
    summary: "Movie Title: Inception\nDirector: Christopher Nolan\nGenres: Sci-Fi, Action, Thriller\nA thief who steals corporate secrets through dream-sharing technology is tasked with planting an idea.",
  },
  {
    title: "Interstellar",
    year: 2014,
    director: "Christopher Nolan",
    actors: ["Matthew McConaughey", "Anne Hathaway", "Jessica Chastain"],
    genres: ["Sci-Fi", "Drama", "Adventure"],
    themes: ["Time", "Space Exploration", "Survival"],
    awards: [{ name: "Oscar", category: "Best Visual Effects" }],
    summary: "Movie Title: Interstellar\nDirector: Christopher Nolan\nGenres: Sci-Fi, Drama, Adventure\nA team of explorers travels through a wormhole in space in an attempt to ensure humanity's survival.",
  },
  {
    title: "The Dark Knight",
    year: 2008,
    director: "Christopher Nolan",
    actors: ["Christian Bale", "Heath Ledger", "Tom Hardy"],
    genres: ["Action", "Crime", "Drama"],
    themes: ["Chaos", "Justice", "Morality"],
    awards: [{ name: "Oscar", category: "Best Supporting Actor" }],
    summary: "Movie Title: The Dark Knight\nDirector: Christopher Nolan\nGenres: Action, Crime, Drama\nBatman faces the Joker, a criminal mastermind who plunges Gotham into anarchy.",
  },
  {
    title: "Memento",
    year: 2000,
    director: "Christopher Nolan",
    actors: ["Guy Pearce", "Carrie-Anne Moss"],
    genres: ["Mystery", "Thriller"],
    themes: ["Memory", "Identity", "Revenge"],
    awards: [],
    summary: "Movie Title: Memento\nDirector: Christopher Nolan\nGenres: Mystery, Thriller\nA man with short-term memory loss attempts to track down his wife's murderer.",
  },
  {
    title: "The Matrix",
    year: 1999,
    director: "Lana Wachowski",
    actors: ["Keanu Reeves", "Carrie-Anne Moss", "Laurence Fishburne"],
    genres: ["Sci-Fi", "Action"],
    themes: ["Reality", "Simulation", "Freedom"],
    awards: [{ name: "Oscar", category: "Best Visual Effects" }],
    summary: "Movie Title: The Matrix\nDirector: Lana Wachowski\nGenres: Sci-Fi, Action\nA computer hacker learns about the true nature of reality and his role in the war against its controllers.",
  },
  {
    title: "Blade Runner 2049",
    year: 2017,
    director: "Denis Villeneuve",
    actors: ["Ryan Gosling", "Harrison Ford", "Ana de Armas"],
    genres: ["Sci-Fi", "Mystery", "Drama"],
    themes: ["Identity", "Memory", "Humanity"],
    awards: [{ name: "Oscar", category: "Best Cinematography" }],
    summary: "Movie Title: Blade Runner 2049\nDirector: Denis Villeneuve\nGenres: Sci-Fi, Mystery, Drama\nA young blade runner discovers a long-buried secret that leads him to former blade runner Rick Deckard.",
  },
  {
    title: "Shutter Island",
    year: 2010,
    director: "Martin Scorsese",
    actors: ["Leonardo DiCaprio", "Mark Ruffalo"],
    genres: ["Mystery", "Thriller"],
    themes: ["Reality", "Memory", "Sanity"],
    awards: [],
    summary: "Movie Title: Shutter Island\nDirector: Martin Scorsese\nGenres: Mystery, Thriller\nA U.S. Marshal investigates a psychiatric facility after a patient disappears, questioning his own reality.",
  },
  {
    title: "Mad Max: Fury Road",
    year: 2015,
    director: "George Miller",
    actors: ["Tom Hardy", "Charlize Theron"],
    genres: ["Action", "Sci-Fi", "Adventure"],
    themes: ["Survival", "Redemption"],
    awards: [{ name: "Oscar", category: "Best Film Editing" }],
    summary: "Movie Title: Mad Max: Fury Road\nDirector: George Miller\nGenres: Action, Sci-Fi, Adventure\nIn a post-apocalyptic wasteland, Max teams up with Furiosa to escape a tyrannical warlord.",
  },
];

function makeRecord(map) {
  const keys = Object.keys(map);
  return {
    keys,
    get(k) {
      return map[k];
    },
  };
}

export function createOfflineDeps() {
  const allActors = Array.from(new Set(SAMPLE_MOVIES.flatMap((m) => m.actors)));
  const allDirectors = Array.from(new Set(SAMPLE_MOVIES.map((m) => m.director)));
  const allGenres = Array.from(new Set(SAMPLE_MOVIES.flatMap((m) => m.genres)));
  const allThemes = Array.from(new Set(SAMPLE_MOVIES.flatMap((m) => m.themes)));
  const allAwards = ["Oscar"];

  const driver = {
    session() {
      return {
        async run(cypher, params = {}) {
          const normalized = cypher.replace(/\s+/g, " ").trim();

          // Entity resolver exact / partial match queries
          if (normalized.includes("toLower(n.")) {
            const labelMatch = normalized.match(/MATCH \(n:(\w+)\)/);
            const label = labelMatch?.[1];
            const search = String(params.name || "").toLowerCase();
            const isExact = normalized.includes("= toLower($name)");
            const pool =
              label === "Movie"
                ? SAMPLE_MOVIES.map((m) => m.title)
                : label === "Director"
                ? allDirectors
                : label === "Actor"
                ? allActors
                : label === "Genre"
                ? allGenres
                : label === "Theme"
                ? allThemes
                : label === "Award"
                ? allAwards
                : [];

            const hits = pool.filter((item) =>
              isExact ? item.toLowerCase() === search : item.toLowerCase().includes(search)
            );
            return {
              records: hits.slice(0, 5).map((nodeName) => makeRecord({ nodeName, label })),
            };
          }

          // Movie attributes for similarity handler
          if (normalized.includes("MATCH (m:Movie)-[:BELONGS_TO]->(g:Genre) WHERE m.title = $title")) {
            const movie = SAMPLE_MOVIES.find((m) => m.title === params.title);
            return { records: (movie?.genres || []).map((g) => makeRecord({ genre: g, val: g })) };
          }
          if (normalized.includes("MATCH (m:Movie)-[:EXPLORES]->(t:Theme) WHERE m.title = $title")) {
            const movie = SAMPLE_MOVIES.find((m) => m.title === params.title);
            return { records: (movie?.themes || []).map((t) => makeRecord({ theme: t, val: t })) };
          }

          // Hybrid similarity constraint filtering
          if (normalized.includes("WHERE m.title IN $titles")) {
            const titles = params.titles || [];
            const reqGenres = params.requiredGenres || [];
            const reqDirectors = params.requiredDirectors || [];
            const reqActors = params.requiredActors || [];
            const reqThemes = params.requiredThemes || [];

            const matched = SAMPLE_MOVIES.filter((m) => titles.includes(m.title)).filter((m) => {
              const gOk = reqGenres.length === 0 || m.genres.some((g) => reqGenres.includes(g));
              const dOk = reqDirectors.length === 0 || reqDirectors.includes(m.director);
              const aOk = reqActors.length === 0 || m.actors.some((a) => reqActors.includes(a));
              const tOk = reqThemes.length === 0 || m.themes.some((t) => reqThemes.includes(t));
              return gOk && dOk && aOk && tOk;
            });

            return {
              records: matched.map((m) =>
                makeRecord({
                  title: m.title,
                  genres: m.genres,
                  directors: [m.director],
                  themes: m.themes,
                })
              ),
            };
          }

          // Describe queries
          if (normalized.includes("MATCH (m:Movie {title: $name})")) {
            const movie = SAMPLE_MOVIES.find((m) => m.title === params.name);
            if (!movie) return { records: [] };
            return {
              records: [
                makeRecord({
                  title: movie.title,
                  year: movie.year,
                  directors: [movie.director],
                  actors: movie.actors,
                  genres: movie.genres,
                  themes: movie.themes,
                  awards: movie.awards,
                }),
              ],
            };
          }
          if (normalized.includes("MATCH (d:Director {name: $name})-[:DIRECTED]->(m:Movie)")) {
            const movies = SAMPLE_MOVIES.filter((m) => m.director === params.name);
            if (movies.length === 0) return { records: [] };
            return {
              records: [
                makeRecord({
                  name: params.name,
                  movies: movies.map((m) => ({ title: m.title, year: m.year })),
                  genres: Array.from(new Set(movies.flatMap((m) => m.genres))),
                  themes: Array.from(new Set(movies.flatMap((m) => m.themes))),
                  collaborators: Array.from(new Set(movies.flatMap((m) => m.actors))),
                  awards: movies.flatMap((m) => m.awards),
                }),
              ],
            };
          }

          // Path query (Actor -> Movie <- Director)
          if (normalized.includes("shortestPath")) {
            const from = params.fromName;
            const to = params.toName;
            const shared = SAMPLE_MOVIES.find(
              (m) =>
                (m.actors.includes(from) && m.director === to) ||
                (m.director === from && m.actors.includes(to))
            );
            if (!shared) return { records: [] };
            return {
              records: [
                makeRecord({
                  pathNodes: [
                    { labels: ["Actor"], name: from, year: null },
                    { labels: ["Movie"], name: shared.title, year: shared.year },
                    { labels: ["Director"], name: to, year: null },
                  ],
                  pathRels: ["ACTED_IN", "DIRECTED"],
                }),
              ],
            };
          }

          // Aggregation count for genre
          if (normalized.includes("count(") && normalized.includes("BELONGS_TO")) {
            const genre = Object.values(params)[0];
            const count = SAMPLE_MOVIES.filter((m) => m.genres.includes(genre)).length;
            return { records: [makeRecord({ total_count: count })] };
          }

          // Template traversal (Director -> Movie, Actor + Genre -> Movie, etc.)
          let filtered = [...SAMPLE_MOVIES];
          for (const val of Object.values(params)) {
            if (allDirectors.includes(val)) {
              filtered = filtered.filter((m) => m.director === val);
            } else if (allActors.includes(val)) {
              filtered = filtered.filter((m) => m.actors.includes(val));
            } else if (allGenres.includes(val)) {
              filtered = filtered.filter((m) => m.genres.includes(val));
            } else if (allThemes.includes(val)) {
              filtered = filtered.filter((m) => m.themes.includes(val));
            }
          }

          return {
            records: filtered.map((m) => makeRecord({ "m.title": m.title, "m.year": m.year })),
          };
        },
        async close() {},
      };
    },
  };

  const pineconeIndex = {
    async query({ topK = 20 }) {
      return {
        matches: SAMPLE_MOVIES.slice(0, topK).map((m, idx) => ({
          id: `demo-${idx}`,
          score: Number((0.95 - idx * 0.05).toFixed(2)),
          metadata: { text: m.summary },
        })),
      };
    },
    async describeIndexStats() {
      return { totalRecordCount: SAMPLE_MOVIES.length };
    },
  };

  const llm = {
    async invoke(messages) {
      const sys = messages[0]?.content || "";
      const user = messages[1]?.content || "";
      const lower = user.toLowerCase();

      if (sys.includes("You extract entity names")) {
        const candidates = [
          "Christopher Nolan",
          "Nolan",
          "Leonardo DiCaprio",
          "DiCaprio",
          "Tom Hardy",
          "Inception",
          "Interstellar",
          "The Matrix",
          "Memento",
          "Sci-Fi",
          "Action",
          "Thriller",
          "Dreams",
          "Oscar",
        ];
        const found = [];
        for (const term of candidates) {
          if (lower.includes(term.toLowerCase()) && !found.some((f) => f.toLowerCase().includes(term.toLowerCase()))) {
            found.push(term);
          }
        }
        return { content: JSON.stringify(found) };
      }

      if (sys.includes("You are a query classifier")) {
        const isSimilarity =
          lower.includes("like ") || lower.includes("similar") || lower.includes("recommend");
        const hasConstraint =
          lower.includes("sci-fi") ||
          lower.includes("action") ||
          lower.includes("thriller") ||
          lower.includes("nolan") ||
          lower.includes("hardy");
        if (isSimilarity && hasConstraint) {
          return {
            content: JSON.stringify({
              type: "hybrid",
              reasoning: "Combines semantic similarity with explicit graph entity constraints.",
            }),
          };
        }
        if (isSimilarity) {
          return {
            content: JSON.stringify({
              type: "similarity",
              reasoning: "Requests semantically similar movies based on a reference title.",
            }),
          };
        }
        return {
          content: JSON.stringify({
            type: "graph",
            reasoning: "Answerable deterministically through structured knowledge graph traversal.",
          }),
        };
      }

      if (sys.includes("You are a query planner")) {
        if (lower.includes("related") || lower.includes("connection")) {
          return {
            content: JSON.stringify({
              steps: [
                {
                  type: "path",
                  fromLabel: "Actor",
                  fromName: "Leonardo DiCaprio",
                  toLabel: "Director",
                  toName: "Christopher Nolan",
                },
              ],
            }),
          };
        }
        if (lower.includes("tell me about") || lower.includes("who is")) {
          const isInception = lower.includes("inception");
          return {
            content: JSON.stringify({
              steps: [
                isInception
                  ? { type: "describe", label: "Movie", name: "Inception" }
                  : { type: "describe", label: "Director", name: "Christopher Nolan" },
              ],
            }),
          };
        }
        if (lower.includes("how many")) {
          return {
            content: JSON.stringify({
              steps: [
                { type: "traversal", from: "Movie", rel: "BELONGS_TO", to: "Genre" },
                { type: "filter", field: "Genre.name", op: "=", value: "Sci-Fi" },
                { type: "aggregation", function: "count", field: "Movie.title", alias: "total_count" },
              ],
            }),
          };
        }
        if (lower.includes("action") && lower.includes("hardy")) {
          return {
            content: JSON.stringify({
              steps: [
                { type: "traversal", from: "Actor", rel: "ACTED_IN", to: "Movie" },
                { type: "traversal", from: "Movie", rel: "BELONGS_TO", to: "Genre" },
                { type: "filter", field: "Actor.name", op: "=", value: "Tom Hardy" },
                { type: "filter", field: "Genre.name", op: "=", value: "Action" },
                { type: "projection", fields: ["Movie.title", "Movie.year"], distinct: true },
              ],
            }),
          };
        }
        return {
          content: JSON.stringify({
            steps: [
              { type: "traversal", from: "Director", rel: "DIRECTED", to: "Movie" },
              { type: "filter", field: "Director.name", op: "=", value: "Christopher Nolan" },
              { type: "projection", fields: ["Movie.title", "Movie.year"], distinct: true },
            ],
          }),
        };
      }

      // Final natural language formatter for demo/offline mode
      const dbMarker = "Database Results:\n";
      const dbIdx = user.indexOf(dbMarker);
      if (dbIdx !== -1) {
        const jsonPart = user.slice(dbIdx + dbMarker.length).split("\n... and ")[0].trim();
        try {
          const parsed = JSON.parse(jsonPart);
          if (Array.isArray(parsed) && parsed[0]?.pathNodes) {
            const pathText = parsed[0].pathNodes
              .map((n) => `${n.labels?.[0] || "Node"} "${n.name}"`)
              .join(" -> ");
            const rels = (parsed[0].pathRels || []).join(" -> ");
            return {
              content: `Connection path found: ${pathText} (via relationships: ${rels}).`,
            };
          }
          if (Array.isArray(parsed) && parsed[0]?.total_count !== undefined) {
            return {
              content: `There are ${parsed[0].total_count} matching movies in the knowledge graph.`,
            };
          }
          if (Array.isArray(parsed) && parsed[0]?.directors && parsed[0]?.title) {
            const m = parsed[0];
            return {
              content: `${m.title} (${m.year}) was directed by ${m.directors.join(", ")}, starring ${m.actors.join(", ")}. Genres: ${m.genres.join(", ")}.`,
            };
          }
          if (Array.isArray(parsed)) {
            const items = parsed
              .map((r) => (r["m.title"] ? `${r["m.title"]} (${r["m.year"]})` : JSON.stringify(r)))
              .join(", ");
            return { content: `Matching results from the knowledge graph: ${items}.` };
          }
        } catch {
          // fall through
        }
      }

      const candMarker = "Ranked candidates:\n";
      const candIdx = user.indexOf(candMarker);
      if (candIdx !== -1) {
        const lines = user
          .slice(candIdx + candMarker.length)
          .split("\n")
          .filter((l) => l.startsWith("- "))
          .map((l, i) => `${i + 1}. ${l.slice(2)}`);
        if (lines.length > 0) {
          return { content: `Top hybrid GraphRAG recommendations:\n${lines.join("\n")}` };
        }
      }

      return { content: user };
    },
  };

  return {
    driver,
    pineconeIndex,
    llm,
    embedText: async () => Array(8).fill(0.1),
  };
}
