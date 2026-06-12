'use strict';

const { checkNeo4j, closeNeo4j, neo4jConfig } = require('../server');

async function main() {
  try {
    await checkNeo4j();
    console.log(`Neo4j connection OK: ${neo4jConfig.uri}, database "${neo4jConfig.database}"`);
  } catch (error) {
    console.error(`Neo4j connection failed: ${neo4jConfig.uri}, database "${neo4jConfig.database}"`);
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await closeNeo4j();
  }
}

main();
