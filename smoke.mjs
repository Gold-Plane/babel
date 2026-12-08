// Smoke driver: spawn the Babel CLI, feed commands with pacing, capture output.
import { spawn } from "node:child_process";

const commands = [
  "new demo 42",
  "map",
  "legend",
  "status",
  "step 5",
  "status",
  "run 120",
  "status",
  "news 6",
  "inspect Markmál",
  "whydrift Markmál",
  "whyover Markmál",
  "upgrade sound",
  "observe 7 20",
  "quit",
];

const child = spawn(process.execPath, ["dist/cli/main.js"], {
  cwd: new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  stdio: ["pipe", "pipe", "pipe"],
});

let out = "";
child.stdout.on("data", (d) => {
  out += d.toString();
  process.stdout.write(d);
});
child.stderr.on("data", (d) => process.stderr.write(d));

let i = 0;
const sendNext = () => {
  if (i >= commands.length) {
    child.stdin.end();
    return;
  }
  child.stdin.write(commands[i] + "\n");
  i++;
  setTimeout(sendNext, 120);
};
sendNext();

child.on("close", (code) => {
  process.exitCode = code ?? 0;
});
