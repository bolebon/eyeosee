#!/usr/bin/env node
import { hideBin } from "yargs/helpers";
import { runCli } from "./run-cli";

runCli(hideBin(process.argv)).then((exitCode) => {
  process.exitCode = exitCode;
});
