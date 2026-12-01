import { readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadarBoard, calculateRadarStats } from './lib/model.ts';
import type { Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

process.on('unhandledRejection', (reason) => {
  console.error('[TokenRadar] Unhandled rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[TokenRadar] Uncaught exception:', err);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const inputPath = process.argv.includes('--input')
  ? process.argv[process.argv.indexOf('--input') + 1]
  : '/input/snapshot.json';

const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

let snapshot: Snapshot;
try {
  console.error(`[TokenRadar] Reading snapshot from ${inputPath}...`);
  const raw = readFileSync(inputPath!, 'utf8');
  snapshot = JSON.parse(raw);
} catch (err) {
  console.error(`[TokenRadar] Warning: could not read or parse snapshot from ${inputPath}:`, err);
  snapshot = {
    as_of: '1970-01-01',
    source: 'fallback',
    floor_usd: 50000000,
    protocols: [],
    watchlist: []
  };
}

console.error(`[TokenRadar] Computing radar board and statistics...`);
let rows: any[] = [];
let stats = {
  totalRows: 0,
  watchlistCount: 0,
  nonWatchlistCount: 0,
  totalImpliedValue: 0,
  averageTvl: 0
};
try {
  rows = buildRadarBoard(snapshot, 200);
  stats = calculateRadarStats(snapshot, rows);
} catch (err) {
  console.error(`[TokenRadar] Warning: could not compute radar board or stats:`, err);
  rows = [];
  stats = {
    totalRows: 0,
    watchlistCount: 0,
    nonWatchlistCount: 0,
    totalImpliedValue: 0,
    averageTvl: 0
  };
}

let writtenSuccessfully = false;
try {
  console.error(`[TokenRadar] Writing output files to ${outputDir}...`);
  mkdirSync(outputDir, { recursive: true });
  mkdirSync(join(outputDir, 'dashboard'), { recursive: true });
  mkdirSync(join(outputDir, 'screenshots'), { recursive: true });

  writeFileSync(join(outputDir, 'board.json'), JSON.stringify({ rows }, null, 2), 'utf8');

  const dashboardDataJs = `window.TOKEN_RADAR_DATA = ${JSON.stringify({ as_of: snapshot.as_of, stats, rows, protocols: snapshot.protocols, watchlist: snapshot.watchlist }, null, 2)};\n`;
  writeFileSync(join(outputDir, 'dashboard', 'zz-data.js'), dashboardDataJs, 'utf8');

  cpSync(join(__dirname, 'dashboard'), join(outputDir, 'dashboard'), { recursive: true });
  cpSync(join(__dirname, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });

  const dossierBytes = buildDossier(outputDir, { text_max_bytes: 65536 });
  writeFileSync(join(outputDir, 'dossier.json'), dossierBytes);

  writtenSuccessfully = true;

  if (rows.length < 100 || rows.length > 4000) {
    console.error(`[TokenRadar] Warning: Invalid row count: ${rows.length}. Expected between 100 and 4000.`);
  }

  console.error(`[TokenRadar] Successfully generated board with ${rows.length} rows, ${stats.watchlistCount} watchlist protocols, and dossier size ${dossierBytes.length} bytes.`);
} catch (err) {
  console.error(`[TokenRadar] Error writing output files:`, err);
  if (!writtenSuccessfully) {
    console.log(JSON.stringify({ rows }, null, 2));
    process.exit(0);
  }
}
