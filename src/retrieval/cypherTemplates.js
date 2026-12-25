export const ALLOWED_LABELS = new Set([
  "Movie",
  "Director",
  "Actor",
  "Genre",
  "Theme",
  "Award",
]);

export const ALLOWED_RELATIONSHIPS = new Set([
  "DIRECTED",
  "ACTED_IN",
  "BELONGS_TO",
  "EXPLORES",
  "WON",
]);

export const ALLOWED_PROPERTIES = {
  Movie: ["title", "year"],
  Director: ["name"],
  Actor: ["name"],
  Genre: ["name"],
  Theme: ["name"],
  Award: ["name", "category"],
};

export const ALLOWED_OPERATORS = new Set([
  "=",
  "<>",
  ">",
  "<",
  ">=",
  "<=",
  "CONTAINS",
  "STARTS WITH",
]);

const LABEL_VAR_MAP = {
  Movie: "m",
  Director: "d",
  Actor: "a",
  Genre: "g",
  Theme: "t",
  Award: "aw",
};

const MUTATION_KEYWORDS = /\b(CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP|CALL\s+dbms)\b/i;

export function validateLabel(label) {
  if (!ALLOWED_LABELS.has(label)) {
    throw new Error(`Invalid node label: ${label}`);
  }
  return label;
}

export function validateStep(step) {
  if (!step || typeof step !== "object") {
    throw new Error("Plan step must be an object");
  }

  switch (step.type) {
    case "traversal":
      validateLabel(step.from);
      validateLabel(step.to);
      if (!ALLOWED_RELATIONSHIPS.has(step.rel)) {
        throw new Error(`Invalid relationship: ${step.rel}`);
      }
      break;

    case "filter": {
      if (typeof step.field !== "string" || !step.field.includes(".")) {
        throw new Error(`Invalid filter field: ${step.field}`);
      }
      const [label, prop] = step.field.split(".");
      validateLabel(label);
      if (!ALLOWED_PROPERTIES[label]?.includes(prop)) {
        throw new Error(`Invalid property: ${step.field}`);
      }
      if (!ALLOWED_OPERATORS.has(step.op)) {
        throw new Error(`Invalid operator: ${step.op}`);
      }
      break;
    }

    case "projection":
      if (!Array.isArray(step.fields) || step.fields.length === 0) {
        throw new Error("Projection must include at least one field");
      }
      for (const field of step.fields) {
        const [lbl, prp] = String(field).split(".");
        validateLabel(lbl);
        if (!ALLOWED_PROPERTIES[lbl]?.includes(prp)) {
          throw new Error(`Invalid property: ${field}`);
        }
      }
      break;

    case "aggregation": {
      const validAggs = ["count", "collect", "sum", "avg", "min", "max"];
      if (!validAggs.includes(step.function)) {
        throw new Error(`Invalid aggregation: ${step.function}`);
      }
      if (step.groupBy) {
        const [grpLabel, grpProp] = String(step.groupBy).split(".");
        validateLabel(grpLabel);
        if (!ALLOWED_PROPERTIES[grpLabel]?.includes(grpProp)) {
          throw new Error(`Invalid groupBy property: ${step.groupBy}`);
        }
      }
      break;
    }

    case "sort": {
      const [sLabel, sProp] = String(step.field || "").split(".");
      validateLabel(sLabel);
      if (!ALLOWED_PROPERTIES[sLabel]?.includes(sProp)) {
        throw new Error(`Invalid sort property: ${step.field}`);
      }
      if (!["ASC", "DESC"].includes(step.direction?.toUpperCase())) {
        throw new Error(`Invalid sort direction: ${step.direction}`);
      }
      break;
    }

    case "limit":
      if (typeof step.value !== "number" || step.value < 1 || step.value > 100) {
        throw new Error(`Invalid limit: ${step.value}`);
      }
      break;

    case "describe":
      validateLabel(step.label);
      if (typeof step.name !== "string" || !step.name.trim()) {
        throw new Error("Describe step requires a non-empty name");
      }
      break;

    case "path":
      validateLabel(step.fromLabel);
      validateLabel(step.toLabel);
      if (!step.fromName || !step.toName) {
        throw new Error("Path step requires fromName and toName");
      }
      break;

    default:
      throw new Error(`Unknown step type: ${step.type}`);
  }
}

export function buildCypher(plan) {
  if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
    throw new Error("Query plan must contain a non-empty steps array");
  }

  plan.steps.forEach(validateStep);

  const matchClauses = [];
  const whereClauses = [];
  let returnClause = "";
  let orderClause = "";
  let limitClause = "";
  const params = {};
  let paramCounter = 0;

  for (const step of plan.steps) {
    switch (step.type) {
      case "traversal": {
        const fromVar = LABEL_VAR_MAP[step.from];
        const toVar = LABEL_VAR_MAP[step.to];
        matchClauses.push(`MATCH (${fromVar}:${step.from})-[:${step.rel}]->(${toVar}:${step.to})`);
        break;
      }

      case "filter": {
        const [label, prop] = step.field.split(".");
        const varName = LABEL_VAR_MAP[label];
        const paramName = `p${paramCounter++}`;
        params[paramName] = step.value;
        whereClauses.push(`${varName}.${prop} ${step.op} $${paramName}`);
        break;
      }

      case "projection": {
        const fields = step.fields.map((f) => {
          const [lbl, prp] = f.split(".");
          return `${LABEL_VAR_MAP[lbl]}.${prp}`;
        });
        const distinct = step.distinct ? "DISTINCT " : "";
        returnClause = `RETURN ${distinct}${fields.join(", ")}`;
        break;
      }

      case "aggregation": {
        const alias = (step.alias || `${step.function}_result`).replace(/[^a-zA-Z0-9_]/g, "");
        const [aggLabel] = (step.field || "").split(".");
        const aggTarget = LABEL_VAR_MAP[aggLabel] || "*";
        if (step.groupBy) {
          const [grpLabel, grpProp] = step.groupBy.split(".");
          const grpVar = LABEL_VAR_MAP[grpLabel];
          returnClause = `RETURN ${grpVar}.${grpProp}, ${step.function}(${aggTarget}) AS ${alias}`;
        } else {
          returnClause = `RETURN ${step.function}(${aggTarget}) AS ${alias}`;
        }
        break;
      }

      case "sort": {
        const [sLabel, sProp] = step.field.split(".");
        const sVar = LABEL_VAR_MAP[sLabel];
        orderClause = returnClause.includes(` AS ${sProp}`)
          ? `ORDER BY ${sProp} ${step.direction.toUpperCase()}`
          : `ORDER BY ${sVar}.${sProp} ${step.direction.toUpperCase()}`;
        break;
      }

      case "limit":
        limitClause = `LIMIT ${step.value}`;
        break;
    }
  }

  if (!returnClause) {
    throw new Error("Template Cypher plan must include a projection or aggregation step");
  }

  const cypher = [
    ...matchClauses,
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "",
    returnClause,
    orderClause,
    limitClause,
  ]
    .filter((p) => p.length > 0)
    .join("\n");

  if (MUTATION_KEYWORDS.test(cypher)) {
    throw new Error("Read-only Cypher violation detected");
  }

  return { cypher, params };
}

export function buildDescribeCypher(label, name) {
  validateLabel(label);
  const params = { name };
  let cypher;

  switch (label) {
    case "Movie":
      cypher = `
        MATCH (m:Movie {title: $name})
        OPTIONAL MATCH (d:Director)-[:DIRECTED]->(m)
        OPTIONAL MATCH (a:Actor)-[:ACTED_IN]->(m)
        OPTIONAL MATCH (m)-[:BELONGS_TO]->(g:Genre)
        OPTIONAL MATCH (m)-[:EXPLORES]->(t:Theme)
        OPTIONAL MATCH (m)-[:WON]->(aw:Award)
        RETURN m.title AS title, m.year AS year,
               collect(DISTINCT d.name) AS directors,
               collect(DISTINCT a.name) AS actors,
               collect(DISTINCT g.name) AS genres,
               collect(DISTINCT t.name) AS themes,
               collect(DISTINCT {name: aw.name, category: aw.category}) AS awards`;
      break;
    case "Director":
      cypher = `
        MATCH (d:Director {name: $name})-[:DIRECTED]->(m:Movie)
        OPTIONAL MATCH (m)-[:BELONGS_TO]->(g:Genre)
        OPTIONAL MATCH (m)-[:EXPLORES]->(t:Theme)
        OPTIONAL MATCH (m)-[:WON]->(aw:Award)
        OPTIONAL MATCH (a:Actor)-[:ACTED_IN]->(m)
        RETURN d.name AS name,
               collect(DISTINCT {title: m.title, year: m.year}) AS movies,
               collect(DISTINCT g.name) AS genres,
               collect(DISTINCT t.name) AS themes,
               collect(DISTINCT a.name) AS collaborators,
               collect(DISTINCT {name: aw.name, category: aw.category}) AS awards`;
      break;
    case "Actor":
      cypher = `
        MATCH (a:Actor {name: $name})-[:ACTED_IN]->(m:Movie)
        OPTIONAL MATCH (d:Director)-[:DIRECTED]->(m)
        OPTIONAL MATCH (m)-[:BELONGS_TO]->(g:Genre)
        OPTIONAL MATCH (m)-[:EXPLORES]->(t:Theme)
        OPTIONAL MATCH (m)-[:WON]->(aw:Award)
        RETURN a.name AS name,
               collect(DISTINCT {title: m.title, year: m.year}) AS movies,
               collect(DISTINCT d.name) AS directors,
               collect(DISTINCT g.name) AS genres,
               collect(DISTINCT t.name) AS themes,
               collect(DISTINCT {name: aw.name, category: aw.category}) AS awards`;
      break;
    case "Genre":
      cypher = `
        MATCH (m:Movie)-[:BELONGS_TO]->(g:Genre {name: $name})
        OPTIONAL MATCH (d:Director)-[:DIRECTED]->(m)
        RETURN g.name AS name,
               collect(DISTINCT {title: m.title, year: m.year}) AS movies,
               collect(DISTINCT d.name) AS directors`;
      break;
    case "Theme":
      cypher = `
        MATCH (m:Movie)-[:EXPLORES]->(t:Theme {name: $name})
        OPTIONAL MATCH (d:Director)-[:DIRECTED]->(m)
        RETURN t.name AS name,
               collect(DISTINCT {title: m.title, year: m.year}) AS movies,
               collect(DISTINCT d.name) AS directors`;
      break;
    case "Award":
      cypher = `
        MATCH (m:Movie)-[:WON]->(aw:Award {name: $name})
        OPTIONAL MATCH (d:Director)-[:DIRECTED]->(m)
        RETURN aw.name AS name,
               collect(DISTINCT {title: m.title, year: m.year, category: aw.category}) AS movies,
               collect(DISTINCT d.name) AS directors`;
      break;
  }

  return { cypher: cypher.replace(/\s+/g, " ").trim(), params };
}

export function buildPathCypher(fromLabel, fromName, toLabel, toName) {
  validateLabel(fromLabel);
  validateLabel(toLabel);
  const fromProp = fromLabel === "Movie" ? "title" : "name";
  const toProp = toLabel === "Movie" ? "title" : "name";

  const cypher = `
    MATCH (a:${fromLabel} {${fromProp}: $fromName}),
          (b:${toLabel} {${toProp}: $toName}),
          path = shortestPath((a)-[*..6]-(b))
    RETURN [node IN nodes(path) | {
      labels: labels(node),
      name: coalesce(node.name, node.title),
      year: node.year
    }] AS pathNodes,
    [rel IN relationships(path) | type(rel)] AS pathRels`;

  return {
    cypher: cypher.replace(/\s+/g, " ").trim(),
    params: { fromName, toName },
  };
}
