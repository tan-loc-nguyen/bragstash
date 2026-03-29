import { dataPath } from './paths.mjs';
import { writeJsonAtomic } from './fsx.mjs';
import { evidenceFile } from './ids.mjs';

// The only writer of data/evidence/**. Only ingest-core imports this.
export function writeRecord(record) {
  return writeJsonAtomic(dataPath(evidenceFile(record)), record);
}
