// The helper worker: it checks a project, tests a candidate or draws a random one, and
// answers once. The page ends it after the answer, or when it takes too long.

import { loadCecOf } from "./cec-data.ts";
import { handleHelp, type HelpRequest } from "./protocol.ts";

self.onmessage = async (event: MessageEvent<HelpRequest>) => {
  // a test evaluates the objective, so a CEC objective needs its data first, before the time limit of the code starts
  const failed = event.data.type === "test" ? await loadCecOf(event.data.project) : undefined;
  // the script has loaded and the request is here: the page starts the code's time limit now
  self.postMessage({ type: "started" });
  self.postMessage(failed ? { type: "error", message: failed } : handleHelp(event.data));
};
