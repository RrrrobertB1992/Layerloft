/**
 * Writes the data for the static demo. Run with the sample folder and the
 * demo's output folder: `npm run export-demo-data -w server -- <samples> <out>`.
 */
import path from 'node:path';
import { exportDemoData } from '../src/library/demoData.js';

const [samplesDir, outDir] = process.argv.slice(2);
if (samplesDir === undefined || outDir === undefined) {
  console.error('Usage: export-demo-data <samples folder> <output folder>');
  process.exit(1);
}

const count = await exportDemoData(path.resolve(samplesDir), path.resolve(outDir));
console.log(`Demo data written to ${path.resolve(outDir)} (${count} samples).`);
