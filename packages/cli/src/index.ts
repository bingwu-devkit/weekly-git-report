#!/usr/bin/env node

import { createProgram } from "./program.js";
import { handleCliError } from "./utils/error.js";

export { createProgram };

const program = createProgram();

try {
  await program.parseAsync(process.argv);
} catch (error) {
  handleCliError(error);
}
