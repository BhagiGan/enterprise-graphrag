import readline from "readline";
import { closeConnections, isLiveConfigured } from "../config/connections.js";
import { runGraphRagQuery } from "../retrieval/pipeline.js";
import { createOfflineDeps } from "../eval/offlineFixtures.js";

const useLive = isLiveConfigured();
const deps = useLive ? {} : createOfflineDeps();

console.log(`Enterprise GraphRAG CLI (${useLive ? "LIVE" : "DEMO OFFLINE"} mode)`);
console.log('Type your question or "exit" to quit.\n');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask() {
  rl.question("Query> ", async (input) => {
    const query = input.trim();
    if (query.toLowerCase() === "exit") {
      rl.close();
      await closeConnections();
      process.exit(0);
    }
    if (!query) {
      ask();
      return;
    }

    try {
      const result = await runGraphRagQuery(query, deps);
      console.log("\nRoute:", result.trace.route, "| Reason:", result.trace.reasoning);
      console.log("Resolved Entities:", result.trace.resolvedEntities);
      if (result.trace.cypher) console.log("Cypher:\n" + result.trace.cypher);
      console.log("\nAnswer:\n" + result.answer + "\n");
    } catch (err) {
      console.error("Error:", err.message);
    }
    ask();
  });
}

ask();
