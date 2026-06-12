'use strict';

const form = document.getElementById('graph-form');
const actorInput = document.getElementById('actor-input');
const degreeInput = document.getElementById('degree-input');
const loadButton = document.getElementById('load-button');
const statusMessage = document.getElementById('status-message');
const nodeCount = document.getElementById('node-count');
const edgeCount = document.getElementById('edge-count');
const layoutButton = document.getElementById('layout-button');
const clusterButton = document.getElementById('cluster-button');
const fitButton = document.getElementById('fit-button');
const clearButton = document.getElementById('clear-button');
const details = document.getElementById('details');
const placementSelect = document.getElementById('placement-select');
const incrementalLayoutCheckbox = document.getElementById('incremental-layout-checkbox');

let cy;
let layoutUtilities;

const graphStyle = [
  {
    selector: 'node',
    style: {
      label: 'data(label)',
      width: 28,
      height: 28,
      'font-size': 7,
      'text-valign': 'center',
      'text-halign': 'center',
      'text-margin-y': 0,
      'text-wrap': 'wrap',
      'text-max-width': 28,
      'background-color': '#2563eb',
      'border-width': 2,
      'border-color': '#ffffff'
    }
  },
  {
    selector: 'node.movie',
    style: {
      shape: 'round-rectangle',
      width: 38,
      height: 26,
      'background-color': '#f59e0b',
      'text-max-width': 36
    }
  },
  {
    selector: 'node.cluster',
    style: {
      label: 'data(label)',
      shape: 'round-rectangle',
      'background-color': '#e8edf5',
      'background-opacity': 0.35,
      'border-width': 2,
      'border-style': 'dashed',
      'border-color': '#667085',
      color: '#475467',
      'font-size': 10,
      'font-weight': 700,
      'text-valign': 'top',
      'text-halign': 'center',
      'text-margin-y': -8,
      'text-max-width': 120,
      padding: 18
    }
  },
  {
    selector: 'edge',
    style: {
      label: 'data(label)',
      width: 2,
      'font-size': 6,
      'text-wrap': 'wrap',
      'text-max-width': 70,
      'curve-style': 'bezier',
      'line-color': '#98a2b3',
      'target-arrow-shape': 'triangle',
      'target-arrow-color': '#98a2b3'
    }
  }
];

// Writes a status message above the graph.
function setStatus(message, type = '') {
  statusMessage.textContent = message;
  statusMessage.className = `status-message ${type}`;
}

// Enables or disables the form while data is loading.
function setLoading(isLoading) {
  actorInput.disabled = isLoading;
  degreeInput.disabled = isLoading;
  loadButton.disabled = isLoading;
}

// Makes the fCoSE layout available as a Cytoscape layout named "fcose".
function registerExtensions() {
  [
    window.cytoscapeFcose,
    window.fcose,
    window.cytoscapeLayoutUtilities,
    window.layoutUtilities
  ].forEach((extension) => {
    if (!extension) return;

    try {
      cytoscape.use(extension);
    } catch (_error) {
      // Browser bundles may auto-register themselves.
    }
  });
}

// Creates an empty Cytoscape graph inside the #cy div.
function createGraph() {
  cy = cytoscape({
    container: document.getElementById('cy'),
    elements: [],
    style: graphStyle
  });
}

// Creates the layout-utilities helper used by one of the placement options.
function createLayoutUtilities() {
  if (typeof cy.layoutUtilities !== 'function') return;

  layoutUtilities = cy.layoutUtilities({
    idealEdgeLength: 90,
    offset: 25,
    desiredAspectRatio: cy.width() / Math.max(cy.height(), 1),
    componentSpacing: 90
  });
}

// Fetches JSON from an API endpoint and throws an error if the request failed.
async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || `Request failed with status ${response.status}.`);
  }

  return data;
}

// Confirms that the backend is connected to Neo4j.
async function checkHealth() {
  try {
    const health = await getJson('/api/health');
    degreeInput.max = health.maxDegree;
    setStatus(`Connected to Neo4j database "${health.database}".`, 'ok');
  } catch (error) {
    setStatus(error.message, 'bad');
  }
}

// Loads a graph from the backend and adds its nodes/edges to Cytoscape.
async function loadGraph() {
  const actor = actorInput.value.trim();
  const degree = degreeInput.value;

  if (!actor) return;

  setLoading(true);
  setStatus(`Loading ${actor}...`);

  try {
    const graph = await getJson(`/api/graph?actor=${encodeURIComponent(actor)}&degree=${encodeURIComponent(degree)}`);
    const elements = graph.nodes.concat(graph.edges);

    cy.elements().remove();
    cy.add(elements);
    runLayout();
    updateCounts();
    showDetails(null);
    setStatus(`Loaded ${graph.actor} with actor number ${graph.degree}.`, 'ok');
  } catch (error) {
    setStatus(error.message, 'bad');
  } finally {
    setLoading(false);
  }
}

// Runs fCoSE so nodes without coordinates receive automatic positions.
function runLayout(randomize = true, fit = true) {
  cy.layout({
    name: 'fcose',
    randomize,
    animate: true,
    fit,
    padding: 50
  }).run();
}

// Updates the node and edge counters in the toolbar.
function updateCounts() {
  nodeCount.textContent = cy.nodes().length;
  edgeCount.textContent = cy.edges().length;
}

// Removes every node and edge from the graph.
function clearGraph() {
  cy.elements().remove();
  updateCounts();
  showDetails(null);
  setStatus('Graph cleared.');
}

// Runs Markov clustering and wraps each cluster in a compound parent node.
function clusterGraph() {
  const nodes = cy.nodes().not('.cluster');

  if (nodes.length === 0) return;

  clearClusters();

  const clusters = cy.elements().markovClustering({
    attributes: [
      () => 1
    ],  
    expandFactor: 2,
    inflateFactor: 2,
    maxIterations: 20
  });

  let clusterNumber = 0;

  clusters.forEach((cluster) => {
    const clusterNodes = cluster.nodes().not('.cluster');

    if (clusterNodes.length < 2) return;

    const clusterId = `cluster:${clusterNumber}`;

    cy.add({
      group: 'nodes',
      data: {
        id: clusterId,
        label: `Cluster ${clusterNumber + 1}`,
        type: 'cluster'
      },
      classes: 'cluster'
    });

    clusterNodes.move({ parent: clusterId });
    clusterNumber += 1;
  });

  runLayout(false, true);
  updateCounts();
  setStatus(`Created ${clusterNumber} clusters.`, 'ok');
}

// Removes compound cluster parents and makes their child nodes normal nodes again.
function clearClusters() {
  cy.nodes(':child').move({ parent: null });
  cy.nodes('.cluster').remove();
}

// Runs fCoSE from the toolbar using the incremental layout option.
function runLayoutFromButton() {
  if (cy.elements().empty()) return;

  const incremental = incrementalLayoutCheckbox.checked;
  runLayout(!incremental, true);
  setStatus(incremental ? 'Ran incremental layout.' : 'Ran fresh layout.', 'ok');
}

function createContextMenus() {
  if (typeof cy.contextMenus !== 'function') {
    setStatus('Context menu extension is not loaded.', 'bad');
    return;
  }

  cy.contextMenus({
    evtType: 'cxttap',
    menuItems: [
      {
        id: 'show-movies',
        content: 'Show movies',
        selector: 'node.actor',
        onClickFunction: function (event) {
          const node = event.target || event.cyTarget;
          showMovies(node);
        }
      },
      {
        id: 'show-actors',
        content: 'Show actors',
        selector: 'node.movie',
        onClickFunction: function (event) {
          const node = event.target || event.cyTarget;
          showActors(node);
        }
      }
    ]
  });
}

// Requests all movies for an actor node selected from the context menu.
async function showMovies(actorNode) {
  const actorId = actorNode.data('neo4jId');
  await expandGraph(`/api/actor/${encodeURIComponent(actorId)}/movies`, actorNode);
}

// Requests all actors for a movie node selected from the context menu.
async function showActors(movieNode) {
  const movieId = movieNode.data('neo4jId');
  await expandGraph(`/api/movie/${encodeURIComponent(movieId)}/actors`, movieNode);
}

// Adds graph elements returned by an expansion endpoint.
async function expandGraph(url, sourceNode) {
  setStatus(`Expanding ${sourceNode.data('label')}...`);

  try {
    const graph = await getJson(url);
    const added = addNewElements(graph.nodes.concat(graph.edges));

    if (added.length === 0) {
      setStatus('Everything from that item is already on the graph.');
      return;
    }

    placeNewNodes(sourceNode, added.nodes());
    runLayout(false, false);
    updateCounts();
    setStatus(`Added ${added.nodes().length} nodes and ${added.edges().length} edges.`, 'ok');
  } catch (error) {
    setStatus(error.message, 'bad');
  }
}

// Adds only elements that are not already in Cytoscape.
function addNewElements(elements) {
  const newElements = elements.filter((element) => {
    return cy.getElementById(element.data.id).empty();
  });

  if (newElements.length === 0) {
    return cy.collection();
  }

  return cy.add(newElements);
}

// Chooses how new nodes receive initial positions before incremental fCoSE runs.
function placeNewNodes(sourceNode, newNodes) {
  if (newNodes.empty()) return;

  if (placementSelect.value === 'origin') {
    placeNewNodesAtOrigin(newNodes);
    return;
  }

  if (placementSelect.value === 'layout-utilities') {
    placeNewNodesWithLayoutUtilities(sourceNode, newNodes);
    return;
  }

  if (placementSelect.value === 'away-from-average') {
    placeNewNodesAwayFromAverage(sourceNode, newNodes);
    return;
  }

  placeNewNodesNear(sourceNode, newNodes);
}

// Places every new node at Cytoscape model coordinate 0,0.
function placeNewNodesAtOrigin(newNodes) {
  newNodes.positions(() => ({ x: 0, y: 0 }));
}

// Uses cytoscape-layout-utilities' placeNewNodes function.
function placeNewNodesWithLayoutUtilities(sourceNode, newNodes) {
  if (!layoutUtilities || typeof layoutUtilities.placeNewNodes !== 'function') {
    setStatus('Layout utilities is not loaded; using near clicked node instead.', 'bad');
    placeNewNodesNear(sourceNode, newNodes);
    return;
  }

  layoutUtilities.placeNewNodes(newNodes);
}

// Places each new node away from the average position of its old neighbors.
function placeNewNodesAwayFromAverage(sourceNode, newNodes) {
  newNodes.positions((node, index) => {
    const oldNeighbors = node.neighborhood('node').filter((neighbor) => !newNodes.contains(neighbor));

    if (oldNeighbors.empty()) {
      return fallbackPositionAroundSource(sourceNode, index);
    }

    const average = averageNodePosition(oldNeighbors);
    const center = sourceNode.position();
    let direction = normalizedVector(center.x - average.x, center.y - average.y);

    if (direction.isZero) {
      const oldGraphCenter = averageNodePosition(cy.nodes().filter((oldNode) => !newNodes.contains(oldNode)));
      direction = normalizedVector(center.x - oldGraphCenter.x, center.y - oldGraphCenter.y);
    }

    if (direction.isZero) {
      const angle = (2 * Math.PI * index) / Math.max(newNodes.length, 1);
      direction = {
        x: Math.cos(angle),
        y: Math.sin(angle),
        isZero: false
      };
    }

    const distance = 130;
    const spread = (index - (newNodes.length - 1) / 2) * 22;
    const perpendicular = {
      x: -direction.y,
      y: direction.x
    };

    return {
      x: center.x + direction.x * distance + perpendicular.x * spread,
      y: center.y + direction.y * distance + perpendicular.y * spread
    };
  });
}

// Places a node around the clicked node when it has no old neighbors.
function fallbackPositionAroundSource(sourceNode, index) {
  const center = sourceNode.position();
  const angle = (2 * Math.PI * index) / 8;
  const radius = 110;

  return {
    x: center.x + Math.cos(angle) * radius,
    y: center.y + Math.sin(angle) * radius
  };
}

// Calculates the average x,y position of a Cytoscape node collection.
function averageNodePosition(nodes) {
  if (nodes.empty()) {
    return { x: 0, y: 0 };
  }

  let totalX = 0;
  let totalY = 0;

  nodes.forEach((node) => {
    const position = node.position();
    totalX += position.x;
    totalY += position.y;
  });

  return {
    x: totalX / nodes.length,
    y: totalY / nodes.length
  };
}

// Converts a vector to length 1 so it can be scaled by any distance.
function normalizedVector(x, y) {
  const length = Math.sqrt(x * x + y * y);

  if (length === 0) {
    return { x: 0, y: 0, isZero: true };
  }

  return {
    x: x / length,
    y: y / length,
    isZero: false
  };
}

// Gives new nodes a simple starting position near the node the user clicked.
function placeNewNodesNear(sourceNode, newNodes) {
  const center = sourceNode.position();

  newNodes.positions((node, index) => {
    const angle = (2 * Math.PI * index) / Math.max(newNodes.length, 1);
    const radius = 90;

    return {
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius
    };
  });
}

// Shows readable information for the selected node or edge.
function showDetails(element) {
  details.replaceChildren();

  if (!element || element.empty()) {
    details.className = 'details-empty';
    details.textContent = 'Nothing selected';
    return;
  }

  details.className = 'detail-list';

  if (element.isNode()) {
    addDetailRow('Type', nodeTypeLabel(element));
    addDetailRow('Name', element.data('label'));

    if (element.data('born')) addDetailRow('Born', element.data('born'));
    if (element.data('released')) addDetailRow('Released', element.data('released'));
    if (element.data('tagline')) addDetailRow('Tagline', element.data('tagline'));
    return;
  }

  addDetailRow('Role', element.data('label'));
  addDetailRow('From', element.source().data('label'));
  addDetailRow('To', element.target().data('label'));
}

// Converts internal node type values into labels for the details panel.
function nodeTypeLabel(node) {
  if (node.data('type') === 'movie') return 'Movie';
  if (node.data('type') === 'cluster') return 'Cluster';
  return 'Actor';
}

// Adds one row to the selection panel.
function addDetailRow(label, value) {
  const row = document.createElement('div');
  const labelElement = document.createElement('span');
  const valueElement = document.createElement('strong');

  row.className = 'detail-row';
  labelElement.textContent = label;
  valueElement.textContent = value || '-';

  row.append(labelElement, valueElement);
  details.appendChild(row);
}

// Attaches browser events to our functions.
function bindEvents() {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    loadGraph();
  });

  layoutButton.addEventListener('click', runLayoutFromButton);
  clusterButton.addEventListener('click', clusterGraph);
  fitButton.addEventListener('click', () => cy.fit(cy.elements(), 45));
  clearButton.addEventListener('click', clearGraph);
  cy.on('tap', 'node, edge', (event) => showDetails(event.target));
  cy.on('tap', (event) => {
    if (event.target === cy) showDetails(null);
  });
}

function start() {
  registerExtensions();
  createGraph();
  createLayoutUtilities();
  createContextMenus();
  bindEvents();
  checkHealth();
  loadGraph();
}

start();
