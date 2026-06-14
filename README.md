# Movie Graph Explorer

Interactive Cytoscape.js visualization for the Neo4j Movie Dataset. Search an actor, load their actor-number neighborhood, expand actors or movies from the context menu, and group the graph with Markov clustering.

## Features

- Actor search with configurable actor number.
- fCoSE graph layout with incremental layout support.
- Right-click expansion for actor movies and movie casts.
- Markov clustering shown as compound cluster nodes.
- Context-menu actions for deleting actors, movies, clusters, and isolated neighbors.

## Stack

- Node.js, Express
- Neo4j JavaScript Driver
- Cytoscape.js, fCoSE, context menus, layout utilities

## Setup

Load the Neo4j Movie Dataset first:

```cypher
:guide movies
```

Install dependencies and configure the app:

```powershell
npm.cmd install
Copy-Item .env.example .env
```

Update `.env` if your Neo4j credentials or database name differ.

## Run

```powershell
npm.cmd start
```

Open `http://localhost:3000` and try:

```text
Actor: Tom Hanks
Actor number: 1
```

## Development

```powershell
npm.cmd run dev
npm.cmd run check
npm.cmd run check:connection
```

Actor number `N` uses `N * 2` relationship hops because the dataset is bipartite: `Person -> Movie -> Person`.
