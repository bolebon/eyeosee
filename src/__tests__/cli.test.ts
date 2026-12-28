import fs from "fs/promises";
import { runCli } from "../generator/run-cli";
import {
  copyFixtureProject,
  FixtureProject,
  TS_CONFIG_PATH,
} from "./helpers/fixture-project";

const ADDED_FILE = `
  import { registerFunction } from "./container";

  export const added = registerFunction("added", [])<[], string>(() => "added");
`;

function createOutput() {
  const lines: string[] = [];
  const errors: string[] = [];

  return {
    lines,
    errors,
    output: {
      log: (message: string) => void lines.push(message),
      error: (message: string) => void errors.push(message),
    },
  };
}

// Each generation type-checks the fixture project, which takes seconds.
describe("Command line", { timeout: 60_000 }, () => {
  let project: FixtureProject;

  const generateArgs = (...extraArgs: string[]) => [
    "generate",
    "--includedFiles",
    ...project.includes,
    "--excludedFiles",
    "--containerPath",
    project.containerPath,
    "--tsConfigPath",
    TS_CONFIG_PATH,
    ...extraArgs,
  ];

  beforeEach(async () => {
    project = await copyFixtureProject();
  });

  afterEach(async () => {
    await project.remove();
  });

  it("should print the help when called without a command", async () => {
    const { lines, output } = createOutput();

    expect(await runCli([], { output })).toEqual(0);
    expect(lines.join("\n")).toContain("eyeosee-generator generate");
    expect(lines.join("\n")).toContain("Generates the container file");
  });

  it("should fail on an unknown command or option", async () => {
    const { errors, output } = createOutput();

    expect(await runCli(["unknown"], { output })).toEqual(1);
    expect(await runCli(generateArgs("--unknownOption"), { output })).toEqual(
      1,
    );
    expect(errors.join("\n")).toContain("Unknown argument");
  });

  describe("generate", () => {
    it("should write the container", async () => {
      const { lines, output } = createOutput();

      expect(await runCli(generateArgs(), { output })).toEqual(0);
      expect(await project.readContainer()).toContain(
        'import("./decorateMessage")',
      );
      expect(lines.join("\n")).toContain("EyeOSee container generated");

      expect(await runCli(generateArgs(), { output })).toEqual(0);
      expect(lines.join("\n")).toContain("EyeOSee container is up to date");
    });

    it("should fail when a name is registered twice", async () => {
      const { errors, output } = createOutput();
      await project.writeFile(
        "duplicate.ts",
        ADDED_FILE.replace('"added"', '"decorateMessage"'),
      );

      expect(await runCli(generateArgs(), { output })).toEqual(1);
      expect(errors.join("\n")).toContain(
        '"decorateMessage" is registered 2 times',
      );
      expect(errors.join("\n")).toContain("was not generated");
    });
  });

  describe("generate --check", () => {
    it("should succeed when the container is up to date", async () => {
      const { lines, output } = createOutput();
      await runCli(generateArgs(), { output: createOutput().output });

      expect(await runCli(generateArgs("--check"), { output })).toEqual(0);
      expect(lines.join("\n")).toContain("EyeOSee container is up to date");
    });

    it("should fail without writing when the container is out of date", async () => {
      const { errors, output } = createOutput();
      await runCli(generateArgs(), { output: createOutput().output });
      const contentBefore = await project.readContainer();
      await project.writeFile("added.ts", ADDED_FILE);

      expect(await runCli(generateArgs("--check"), { output })).toEqual(1);
      expect(errors.join("\n")).toContain("EyeOSee container is out of date");
      expect(await project.readContainer()).toEqual(contentBefore);
    });

    it("should fail when the container does not exist", async () => {
      const { output } = createOutput();

      expect(await runCli(generateArgs("--check"), { output })).toEqual(1);
      await expect(fs.access(project.containerPath)).rejects.toThrow();
    });
  });

  describe("generate --watch", () => {
    it("should generate again when a source file changes", async () => {
      const { lines, output } = createOutput();
      let stop = () => {};

      try {
        expect(
          await runCli(generateArgs("--watch"), {
            output,
            onWatch: (stopWatching) => (stop = stopWatching),
          }),
        ).toEqual(0);
        expect(lines.join("\n")).toContain("Watching the source files");
        expect(await project.readContainer()).not.toContain("added");

        await project.writeFile("added.ts", ADDED_FILE);

        await vi.waitFor(
          async () =>
            expect(await project.readContainer()).toContain(
              'import("./added")',
            ),
          { timeout: 30_000, interval: 100 },
        );
      } finally {
        stop();
      }
    });
  });
});
