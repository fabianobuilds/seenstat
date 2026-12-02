// Entry point of the seenstat command.

import { main, processIo } from "./main";

const controller = new AbortController();
let interrupted = false;
process.on("SIGINT", () => {
  if (interrupted) process.exit(130);
  interrupted = true;
  process.stderr.write("\nStopping: no new questions are sent. Press Ctrl+C again to quit at once.\n");
  controller.abort();
});

const code = await main(process.argv.slice(2), processIo(controller.signal));
if (code >= 0) process.exitCode = code;
