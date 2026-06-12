'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const neo4j = require('neo4j-driver');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const MAX_DEGREE = Number(process.env.MAX_DEGREE || 4);

const neo4jConfig = {
  uri: process.env.NEO4J_URI || 'neo4j://localhost:7687',
  user: process.env.NEO4J_USER || 'neo4j',
  password: process.env.NEO4J_PASSWORD || 'password',
  database: process.env.NEO4J_DATABASE || 'movie'
};

const driver = neo4j.driver(
  neo4jConfig.uri,
  neo4j.auth.basic(neo4jConfig.user, neo4jConfig.password),
  { disableLosslessIntegers: true }
);

function readSession() {
  return driver.session({
    database: neo4jConfig.database,
    defaultAccessMode: neo4j.session.READ
  });
}

async function checkNeo4j() {
  const session = readSession();

  try {
    const result = await session.executeRead((tx) => tx.run('RETURN 1 AS ok'));
    return result.records[0].get('ok') === 1;
  } finally {
    await session.close();
  }
}

async function closeNeo4j() {
  await driver.close();
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function parseDegree(value) {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 0) {
    throw badRequest('Actor number must be a non-negative integer.');
  }

  if (parsed > MAX_DEGREE) {
    throw badRequest(`Actor number can be at most ${MAX_DEGREE}.`);
  }

  return parsed;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

function nodeType(labels) {
  if (labels.includes('Person')) return 'actor';
  if (labels.includes('Movie')) return 'movie';
  return 'unknown';
}

function serializeNode(rawNode) {
  const labels = asArray(rawNode.labels);
  const type = nodeType(labels);

  return {
    group: 'nodes',
    data: {
      id: `${type}:${rawNode.neo4jId}`,
      neo4jId: rawNode.neo4jId,
      type,
      label: type === 'movie' ? rawNode.title : rawNode.name,
      name: rawNode.name || null,
      title: rawNode.title || null,
      born: rawNode.born || null,
      released: rawNode.released || null,
      tagline: rawNode.tagline || null
    },
    classes: type
  };
}

function serializeGraph(record) {
  const rawNodes = asArray(record.get('nodes')).filter(Boolean);
  const rawEdges = asArray(record.get('edges')).filter(Boolean);
  const seenNodes = new Set();

  const nodes = rawNodes
    .map(serializeNode)
    .filter((node) => {
      if (seenNodes.has(node.data.id)) return false;
      seenNodes.add(node.data.id);
      return true;
    });

  const nodeIdByNeo4jId = new Map(nodes.map((node) => [node.data.neo4jId, node.data.id]));
  const seenEdges = new Set();

  const edges = rawEdges
    .filter((edge) => nodeIdByNeo4jId.has(edge.source) && nodeIdByNeo4jId.has(edge.target))
    .map((edge) => {
      const roles = asArray(edge.roles).filter(Boolean);

      return {
        group: 'edges',
        data: {
          id: `acted:${edge.neo4jId}`,
          neo4jId: edge.neo4jId,
          source: nodeIdByNeo4jId.get(edge.source),
          target: nodeIdByNeo4jId.get(edge.target),
          type: edge.type,
          roles,
          label: roles.length > 0 ? roles.join(', ') : edge.type
        },
        classes: 'acted-in'
      };
    })
    .filter((edge) => {
      if (seenEdges.has(edge.data.id)) return false;
      seenEdges.add(edge.data.id);
      return true;
    });

  return {
    nodes,
    edges,
    counts: {
      nodes: nodes.length,
      edges: edges.length
    }
  };
}

async function runGraphQuery(cypher, params) {
  const session = readSession();

  try {
    const result = await session.executeRead((tx) => tx.run(cypher, params));
    if (result.records.length === 0) return null;
    return serializeGraph(result.records[0]);
  } finally {
    await session.close();
  }
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', async (_req, res, next) => {
  try {
    await checkNeo4j();
    res.json({
      ok: true,
      neo4j: 'connected',
      database: neo4jConfig.database,
      maxDegree: MAX_DEGREE
    });
  } catch (error) {
    error.status = 503;
    next(error);
  }
});

app.get('/api/actors', async (req, res, next) => {
  const q = normalizeText(req.query.q);

  if (q.length < 2) {
    res.json({ actors: [] });
    return;
  }

  const session = readSession();

  try {
    const result = await session.executeRead((tx) =>
      tx.run(
        `
        MATCH (person:Person)
        WHERE toLower(person.name) CONTAINS toLower($q)
        RETURN person.name AS name
        ORDER BY person.name
        LIMIT 12
        `,
        { q }
      )
    );

    res.json({
      actors: result.records.map((record) => record.get('name'))
    });
  } catch (error) {
    next(error);
  } finally {
    await session.close();
  }
});

app.get('/api/graph', async (req, res, next) => {
  try {
    const actor = normalizeText(req.query.actor);
    const degree = parseDegree(req.query.degree ?? 1);

    if (!actor) {
      throw badRequest('Actor name is required.');
    }

    const graphCypher = degree === 0
      ? `
        MATCH (start:Person)
        WHERE toLower(trim(start.name)) = toLower(trim($actor))
        RETURN
          [{
            neo4jId: elementId(start),
            labels: labels(start),
            name: start.name,
            title: start.title,
            born: start.born,
            released: start.released,
            tagline: start.tagline
          }] AS nodes,
          [] AS edges
        `
      : `
        MATCH (start:Person)
        WHERE toLower(trim(start.name)) = toLower(trim($actor))

        OPTIONAL MATCH path = (start)-[:ACTED_IN*1..${degree * 2}]-(reachable)

        WITH start, collect(DISTINCT path) AS paths
        WITH
          [start] + reduce(
            allNodes = [],
            path IN paths |
            allNodes + CASE WHEN path IS NULL THEN [] ELSE nodes(path) END
          ) AS nodeList,
          reduce(
            allRels = [],
            path IN paths |
            allRels + CASE WHEN path IS NULL THEN [] ELSE relationships(path) END
          ) AS relList

        UNWIND nodeList AS node
        WITH collect(DISTINCT node) AS nodes, relList

        UNWIND CASE WHEN size(relList) = 0 THEN [null] ELSE relList END AS rel
        WITH nodes, collect(DISTINCT rel) AS rels

        RETURN
          [node IN nodes | {
            neo4jId: elementId(node),
            labels: labels(node),
            name: node.name,
            title: node.title,
            born: node.born,
            released: node.released,
            tagline: node.tagline
          }] AS nodes,
          [rel IN rels WHERE rel IS NOT NULL | {
            neo4jId: elementId(rel),
            source: elementId(startNode(rel)),
            target: elementId(endNode(rel)),
            type: type(rel),
            roles: rel.roles
          }] AS edges
        `;

    const graph = await runGraphQuery(graphCypher, { actor });

    if (!graph || graph.nodes.length === 0) {
      res.status(404).json({
        ok: false,
        message: `Actor "${actor}" was not found.`
      });
      return;
    }

    res.json({
      ok: true,
      actor,
      degree,
      ...graph
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/actor/:id/movies', async (req, res, next) => {
  try {
    const id = normalizeText(req.params.id);

    if (!id) {
      throw badRequest('Actor id is required.');
    }

    const graph = await runGraphQuery(
      `
      MATCH (actor:Person)-[rel:ACTED_IN]->(movie:Movie)
      WHERE elementId(actor) = $id
      WITH collect(DISTINCT actor) + collect(DISTINCT movie) AS nodes, collect(DISTINCT rel) AS rels
      RETURN
        [node IN nodes | {
          neo4jId: elementId(node),
          labels: labels(node),
          name: node.name,
          title: node.title,
          born: node.born,
          released: node.released,
          tagline: node.tagline
        }] AS nodes,
        [rel IN rels | {
          neo4jId: elementId(rel),
          source: elementId(startNode(rel)),
          target: elementId(endNode(rel)),
          type: type(rel),
          roles: rel.roles
        }] AS edges
      `,
      { id }
    );

    if (!graph) {
      res.status(404).json({ ok: false, message: 'Actor was not found.' });
      return;
    }

    res.json({ ok: true, ...graph });
  } catch (error) {
    next(error);
  }
});

app.get('/api/movie/:id/actors', async (req, res, next) => {
  try {
    const id = normalizeText(req.params.id);

    if (!id) {
      throw badRequest('Movie id is required.');
    }

    const graph = await runGraphQuery(
      `
      MATCH (actor:Person)-[rel:ACTED_IN]->(movie:Movie)
      WHERE elementId(movie) = $id
      WITH collect(DISTINCT movie) + collect(DISTINCT actor) AS nodes, collect(DISTINCT rel) AS rels
      RETURN
        [node IN nodes | {
          neo4jId: elementId(node),
          labels: labels(node),
          name: node.name,
          title: node.title,
          born: node.born,
          released: node.released,
          tagline: node.tagline
        }] AS nodes,
        [rel IN rels | {
          neo4jId: elementId(rel),
          source: elementId(startNode(rel)),
          target: elementId(endNode(rel)),
          type: type(rel),
          roles: rel.roles
        }] AS edges
      `,
      { id }
    );

    if (!graph) {
      res.status(404).json({ ok: false, message: 'Movie was not found.' });
      return;
    }

    res.json({ ok: true, ...graph });
  } catch (error) {
    next(error);
  }
});

app.use((req, res) => {
  res.status(404).json({
    ok: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`
  });
});

app.use((error, _req, res, _next) => {
  const status = error.status || 500;

  if (status >= 500) {
    console.error(error);
  }

  res.status(status).json({
    ok: false,
    message: status >= 500 ? `Server error: ${error.message}` : error.message
  });
});

function startServer() {
  const server = app.listen(PORT, async () => {
    console.log(`Movie Graph Rewritten running at http://localhost:${PORT}`);
    console.log(`Neo4j URI: ${neo4jConfig.uri}`);
    console.log(`Neo4j database: ${neo4jConfig.database}`);

    try {
      await checkNeo4j();
      console.log('Neo4j connection OK.');
    } catch (error) {
      console.error(`Neo4j connection failed: ${error.message}`);
    }
  });

  async function shutdown() {
    await closeNeo4j();
    server.close(() => process.exit(0));
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = {
  app,
  checkNeo4j,
  closeNeo4j,
  neo4jConfig,
  startServer
};
