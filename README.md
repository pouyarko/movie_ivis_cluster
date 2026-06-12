# Movie Graph Explorer

A small full-stack web application for the i-Vis movie graph exercise. It reads the Neo4j Movie Dataset from an Express backend and visualizes actors, movies, and `ACTED_IN` relationships with Cytoscape.js.

## Features

- Search an actor by name and actor number.
- Draw the resulting actor/movie neighborhood with Cytoscape.js.
- Run fCoSE layout on the graph.
- Right-click an actor and choose `Show movies`.
- Right-click a movie and choose `Show actors`.
- Add new nodes incrementally without replacing the current graph.
- Choose how newly added nodes are initially placed:
  - near the clicked node
  - at Cytoscape coordinate `0,0`
  - with `cytoscape-layout-utilities`
  - away from the average position of incoming neighbors
- Re-run layout manually with the `Layout` button.
- Toggle incremental layout.
- Cluster the graph with Cytoscape Markov clustering and display clusters as compound nodes.

## Tech Stack

- Node.js
- Express
- Neo4j JavaScript Driver
- Cytoscape.js
- cytoscape-fcose
- cytoscape-context-menus
- cytoscape-layout-utilities

Frontend Cytoscape libraries are loaded from jsDelivr CDN in `public/index.html`.

## Requirements

- Node.js 18 or newer
- npm
- A running Neo4j database
- Neo4j Movie Dataset loaded into the configured database

## Neo4j Setup

Create or open a Neo4j DBMS and load the Movie Dataset. In Neo4j Browser, you can use:

```cypher
:guide movies
```

Follow the guide and run the dataset creation query.

Verify that the data exists:

```cypher
MATCH (p:Person {name: "Tom Hanks"})-[:ACTED_IN]->(m:Movie)
RETURN p.name, m.title
LIMIT 10;
```

## Environment

Copy `.env.example` to `.env` and update values if needed:

```powershell
Copy-Item .env.example .env
```

Example:

```env
PORT=3000
NEO4J_URI=neo4j://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=password
NEO4J_DATABASE=movie
MAX_DEGREE=4
```

If your Movie Dataset is in the default `neo4j` database, use:

```env
NEO4J_DATABASE=neo4j
```

## Install

```powershell
npm.cmd install
```

## Run

```powershell
npm.cmd start
```

Open:

```text
http://localhost:3000
```

Try:

```text
Actor: Tom Hanks
Actor number: 1
```

## Development

Run with auto-restart:

```powershell
npm.cmd run dev
```

Run syntax checks:

```powershell
npm.cmd run check
```

Check Neo4j connection:

```powershell
npm.cmd run check:connection
```

## API Endpoints

Health check:

```text
GET /api/health
```

Actor suggestions:

```text
GET /api/actors?q=Tom
```

Initial graph:

```text
GET /api/graph?actor=Tom%20Hanks&degree=1
```

Expand actor to movies:

```text
GET /api/actor/:id/movies
```

Expand movie to actors:

```text
GET /api/movie/:id/actors
```

## Notes

- Actor number `N` is queried as `N * 2` Neo4j relationship hops because the Movie Dataset is bipartite: `Person -> Movie -> Person`.
- The backend converts Neo4j nodes and relationships into Cytoscape elements.
- The app uses Neo4j `elementId(...)`, which is supported by Neo4j 5.
- Keep `MAX_DEGREE` small. Large actor numbers can produce very large graphs.
