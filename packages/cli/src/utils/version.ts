import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function readPackageVersion(fromUrl: string, expectedName?: string): string {
  let dir = path.dirname(fileURLToPath(fromUrl));
  for (let depth = 0; depth < 4; depth += 1) {
    try {
      const parsed = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
        name?: unknown;
        version?: unknown;
      };
      if (typeof parsed.version === "string" && (!expectedName || parsed.name === expectedName)) {
        return parsed.version;
      }
    } catch {
      // keep walking upward
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return "0.0.0";
}
