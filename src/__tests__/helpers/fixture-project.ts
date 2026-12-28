import fs from "fs/promises";
import path from "path";
import { ContainerGenerator } from "../../generator/container-generator";

const toPOSIXPath = (file: string) => file.split(path.sep).join("/");

const TESTS_DIR = path.resolve(__dirname, "..");

/** The fixture application. Its container is committed with it. */
export const FIXTURE_DIR = path.resolve(TESTS_DIR, "dummy-src");
export const FIXTURE_CONTAINER_PATH = path.resolve(FIXTURE_DIR, "container.ts");
export const TS_CONFIG_PATH = path.resolve(TESTS_DIR, "tsconfig.fixtures.json");
/** How the fixture application imports the library: `src/index.ts`. */
export const EYEOSEE_MODULE_NAME = "../..";

export function sourcePatterns(directory: string) {
  return [
    toPOSIXPath(path.resolve(directory, "./*.ts")),
    toPOSIXPath(path.resolve(directory, "./*.tsx")),
  ];
}

let copies = 0;

/**
 * Copies the fixture application, without its container, to a directory that
 * a test can change. The copy sits next to the original, so the relative
 * imports of the original are valid in it.
 */
export async function copyFixtureProject() {
  const directory = path.resolve(
    TESTS_DIR,
    `.tmp-${process.pid}-${Date.now()}-${copies++}`,
  );
  const containerPath = path.resolve(directory, "container.ts");

  await fs.cp(FIXTURE_DIR, directory, { recursive: true });
  await fs.rm(containerPath);

  return {
    directory,
    containerPath,
    includes: sourcePatterns(directory),
    createGenerator: (options?: { importExtension?: string }) =>
      new ContainerGenerator(
        sourcePatterns(directory),
        [],
        TS_CONFIG_PATH,
        containerPath,
        options,
      ),
    writeFile: (name: string, content: string) =>
      fs.writeFile(path.resolve(directory, name), content),
    removeFile: (name: string) => fs.rm(path.resolve(directory, name)),
    readContainer: () => fs.readFile(containerPath, "utf8"),
    remove: () => fs.rm(directory, { recursive: true, force: true }),
  };
}

export type FixtureProject = Awaited<ReturnType<typeof copyFixtureProject>>;
