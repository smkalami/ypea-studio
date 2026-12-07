// The run worker: one run per worker. The page cancels a run by terminating it.

import { loadCecOf } from "./cec-data.ts";
import { handleRun, type RunMessage, type RunRequest } from "./protocol.ts";

self.onmessage = async (event: MessageEvent<RunRequest>) => {
  const post = (message: RunMessage) => self.postMessage(message);
  // the data of a CEC objective, which the project only names, before the run
  const failed = await loadCecOf(event.data.project);
  if (failed) return post({ type: "error", message: failed });
  handleRun(event.data, post);
};
