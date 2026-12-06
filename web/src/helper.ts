// The helper worker: it checks a project, tests a candidate or draws a random one, and
// answers once. The page ends it after the answer, or when it takes too long.

import { handleHelp, type HelpRequest } from "./protocol.ts";

self.onmessage = (event: MessageEvent<HelpRequest>) => {
  // the script has loaded and the request is here: the page starts the code's time limit now
  self.postMessage({ type: "started" });
  self.postMessage(handleHelp(event.data));
};
