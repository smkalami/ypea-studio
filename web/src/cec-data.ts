// The official data of the CEC suites (engine/cec.ts and src/cec/NOTICE.md). Each file is its own
// asset, fetched only when a CEC function is opened, run or tested, so none of it is in the first load.

import { loadCec } from "../../engine/cec.ts";

const FILES = import.meta.glob("./cec/*/*.bin", { query: "?url", import: "default", eager: true }) as Record<string, string>;

/** The bytes of a file of src/cec/. */
export async function readCec(file: string): Promise<ArrayBuffer> {
  const url = FILES[`./cec/${file}`];
  if (!url) throw new Error(`No data file ${file}.`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The data file ${file} could not be loaded (${response.status}).`);
  return response.arrayBuffer();
}

export const CEC_FAILED = "The official data of this CEC function could not be loaded. Check the connection and try again.";

/** Loads the data that a project's CEC objective needs, or tells why it could not. */
export const loadCecOf = (project: unknown): Promise<string | undefined> =>
  loadCec(project, readCec).then(() => undefined, () => CEC_FAILED);
