import { useEffect, useState } from "react";

const SAMPLE_QUERIES = [
  "Which movies were directed by Nolan?",
  "Action movies with Tom Hardy",
  "How is DiCaprio related to Nolan?",
  "Tell me about Inception",
  "How many Sci-Fi movies are in the database?",
  "Recommend Sci-Fi movies similar to Inception",
];

const ROUTE_COLORS = {
  graph: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  similarity: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  hybrid: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
};

export default function App() {
  const [activeTab, setActiveTab] = useState("console");
  const [mode, setMode] = useState("auto");
  const [health, setHealth] = useState(null);

  const [query, setQuery] = useState(SAMPLE_QUERIES[0]);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryResult, setQueryResult] = useState(null);
  const [queryError, setQueryError] = useState(null);

  const [evalReport, setEvalReport] = useState(null);
  const [evalLoading, setEvalLoading] = useState(false);

  const [entityLabel, setEntityLabel] = useState("Movie");
  const [entityName, setEntityName] = useState("Inception");
  const [entityData, setEntityData] = useState(null);
  const [entityLoading, setEntityLoading] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth({ status: "unreachable", liveConfigured: false }));
  }, []);

  async function runQuery(targetQuery = query) {
    setQueryLoading(true);
    setQueryError(null);
    try {
      const res = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: targetQuery, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Query failed");
      setQueryResult(data);
    } catch (err) {
      setQueryError(err.message);
    } finally {
      setQueryLoading(false);
    }
  }

  async function loadEval() {
    setEvalLoading(true);
    try {
      const res = await fetch("/api/eval");
      const data = await res.json();
      setEvalReport(data);
    } finally {
      setEvalLoading(false);
    }
  }

  async function inspectEntity(e) {
    e?.preventDefault();
    setEntityLoading(true);
    try {
      const params = new URLSearchParams({ label: entityLabel, name: entityName, mode });
      const res = await fetch(`/api/graph/entity?${params}`);
      const data = await res.json();
      setEntityData(data);
    } finally {
      setEntityLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              Enterprise Hybrid GraphRAG Console
            </h1>
            <p className="text-xs text-slate-400">
              Entity Resolution • Whitelisted Read-Only Cypher • Neo4j + Pinecone Hybrid Reranking • Evals
            </p>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200"
            >
              <option value="auto">Mode: Auto ({health?.liveConfigured ? "Live" : "Demo"})</option>
              <option value="demo">Mode: Offline Demo</option>
              <option value="live">Mode: Live (Neo4j + Pinecone + Gemini)</option>
            </select>

            <span
              className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                health?.status === "ok"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-300"
              }`}
            >
              {health?.status === "ok"
                ? health.liveConfigured
                  ? "Live DBs Ready"
                  : "Demo Mode Active"
                : "API Offline"}
            </span>
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl gap-2 px-6 pb-3">
          {[
            { id: "console", label: "Query & Trace Console" },
            { id: "eval", label: "Retrieval Evaluation" },
            { id: "explorer", label: "Graph Entity Explorer" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === "eval" && !evalReport) loadEval();
                if (tab.id === "explorer" && !entityData) inspectEntity();
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? "bg-sky-600 text-white"
                  : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-6">
        {activeTab === "console" && (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runQuery();
                }}
                className="flex flex-col gap-3 sm:flex-row"
              >
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ask a multi-hop graph or hybrid recommendation question..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={queryLoading}
                  className="rounded-lg bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {queryLoading ? "Running Pipeline..." : "Execute Query"}
                </button>
              </form>

              <div className="mt-3 flex flex-wrap gap-2">
                {SAMPLE_QUERIES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setQuery(sample);
                      runQuery(sample);
                    }}
                    className="rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs text-slate-300 hover:border-sky-500/50 hover:text-white"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            {queryError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
                {queryError}
              </div>
            )}

            {queryResult && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="rounded-xl border border-slate-800 bg-slate-900 p-6 lg:col-span-6">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                      Grounded Response
                    </h2>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                      {queryResult.mode} mode
                    </span>
                  </div>
                  <div className="whitespace-pre-line text-sm leading-relaxed text-slate-100">
                    {queryResult.answer}
                  </div>
                </section>

                <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6 lg:col-span-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                      Execution & Explainability Trace
                    </h2>
                    <span
                      className={`rounded-full border px-3 py-0.5 text-xs font-semibold uppercase ${
                        ROUTE_COLORS[queryResult.trace.route] || ROUTE_COLORS.graph
                      }`}
                    >
                      {queryResult.trace.route}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300">{queryResult.trace.reasoning}</p>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-slate-400">
                      Resolved Neo4j Entities
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {queryResult.trace.resolvedEntities.length === 0 ? (
                        <span className="text-xs text-slate-500">None</span>
                      ) : (
                        queryResult.trace.resolvedEntities.map((ent, i) => (
                          <span
                            key={i}
                            className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs"
                          >
                            <span className="text-slate-400">{ent.searchTerm}</span>{" "}
                            <span className="text-sky-400">→ {ent.label}</span>{" "}
                            <span className="font-semibold text-white">"{ent.nodeName}"</span>{" "}
                            <span className="text-emerald-400">[{ent.matchType}]</span>
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  {queryResult.trace.cypher && (
                    <div>
                      <div className="mb-1.5 text-xs font-semibold text-slate-400">
                        Validated Read-Only Cypher
                      </div>
                      <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-emerald-300">
                        {queryResult.trace.cypher}
                      </pre>
                      {queryResult.trace.cypherParams && (
                        <div className="mt-1 text-xs text-slate-400">
                          Params: <code>{JSON.stringify(queryResult.trace.cypherParams)}</code>
                        </div>
                      )}
                    </div>
                  )}

                  {queryResult.trace.matchedMovies?.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-xs font-semibold text-slate-400">
                        Hybrid Vector + Graph Reranked Matches ({queryResult.trace.vectorCandidatesCount} vector → {queryResult.trace.graphMatchedCount} graph-filtered)
                      </div>
                      <div className="space-y-1.5">
                        {queryResult.trace.matchedMovies.slice(0, 5).map((m) => (
                          <div
                            key={m.title}
                            className="flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs"
                          >
                            <span className="font-medium text-white">{m.title}</span>
                            <span className="text-slate-400">{m.genres.join(", ")}</span>
                            <span className="font-mono text-emerald-400">{m.hybridScore}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-2 border-t border-slate-800 pt-3 text-center text-xs">
                    <div className="rounded bg-slate-950 p-2">
                      <div className="text-slate-400">Resolve</div>
                      <div className="font-mono font-semibold text-white">
                        {queryResult.trace.stageTimingsMs.entityResolution}ms
                      </div>
                    </div>
                    <div className="rounded bg-slate-950 p-2">
                      <div className="text-slate-400">Classify</div>
                      <div className="font-mono font-semibold text-white">
                        {queryResult.trace.stageTimingsMs.classification}ms
                      </div>
                    </div>
                    <div className="rounded bg-slate-950 p-2">
                      <div className="text-slate-400">Execute</div>
                      <div className="font-mono font-semibold text-white">
                        {queryResult.trace.stageTimingsMs.execution}ms
                      </div>
                    </div>
                    <div className="rounded bg-slate-950 p-2">
                      <div className="text-slate-400">Total</div>
                      <div className="font-mono font-semibold text-sky-400">
                        {queryResult.trace.stageTimingsMs.total}ms
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}
          </div>
        )}

        {activeTab === "eval" && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">Retrieval & Safety Evaluation Suite</h2>
                <p className="text-xs text-slate-400">
                  Deterministic benchmark covering routing accuracy, entity grounding, and Cypher injection defense.
                </p>
              </div>
              <button
                onClick={loadEval}
                disabled={evalLoading}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
              >
                {evalLoading ? "Running..." : "Re-run Evals"}
              </button>
            </div>

            {evalReport && (
              <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <MetricCard label="Route Accuracy" value={`${evalReport.summary.routeAccuracyPercent}%`} />
                  <MetricCard label="Entity Resolution" value={`${evalReport.summary.entityResolutionPercent}%`} />
                  <MetricCard label="Grounded Answers" value={`${evalReport.summary.groundedAnswerPercent}%`} />
                  <MetricCard label="Cypher Injection Blocked" value={`${evalReport.summary.cypherSafetyPassPercent}%`} />
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-slate-950 text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3">Query</th>
                        <th className="px-4 py-3">Route</th>
                        <th className="px-4 py-3">Entities</th>
                        <th className="px-4 py-3">Grounded</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {evalReport.cases.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-medium text-slate-300">{c.category}</td>
                          <td className="px-4 py-3 text-white">{c.query}</td>
                          <td className="px-4 py-3">
                            <span className={c.routeMatched ? "text-emerald-400" : "text-red-400"}>
                              {c.actualRoute}
                            </span>
                          </td>
                          <td className="px-4 py-3">{c.allEntitiesFound ? "PASS" : "FAIL"}</td>
                          <td className="px-4 py-3">{c.answerGrounded ? "PASS" : "FAIL"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "explorer" && (
          <div className="space-y-6">
            <form
              onSubmit={inspectEntity}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5"
            >
              <select
                value={entityLabel}
                onChange={(e) => setEntityLabel(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {["Movie", "Director", "Actor", "Genre", "Theme", "Award"].map((lbl) => (
                  <option key={lbl} value={lbl}>
                    {lbl}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={entityName}
                onChange={(e) => setEntityName(e.target.value)}
                placeholder="Exact node name (e.g. Inception, Christopher Nolan)"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-4 py-2 text-sm text-white"
              />
              <button
                type="submit"
                disabled={entityLoading}
                className="rounded-lg bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-500"
              >
                {entityLoading ? "Loading..." : "Inspect Neighborhood"}
              </button>
            </form>

            {entityData && (
              <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6">
                <div>
                  <div className="mb-1 text-xs font-semibold text-slate-400">Executed Cypher</div>
                  <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-emerald-300">
                    {entityData.cypher}
                  </pre>
                </div>
                <div>
                  <div className="mb-1 text-xs font-semibold text-slate-400">1-Hop Graph Subgraph</div>
                  <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-slate-200">
                    {JSON.stringify(entityData.records, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function MetricCard({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <div className="text-xs text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-bold text-emerald-400">{value}</div>
    </div>
  );
}
