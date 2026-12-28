import fs from "fs/promises";
import path from "path";
import { eyeoseeVitePlugin } from "../generator/bundler";
import {
  copyFixtureProject,
  FixtureProject,
  TS_CONFIG_PATH,
} from "./helpers/fixture-project";

const ADDED_FILE = `
  import { registerFunction } from "./container";

  export const added = registerFunction("added", [])<[], string>(() => "added");
`;

// Each generation type-checks the fixture project, which takes seconds.
describe("Bundler plugin", { timeout: 60_000 }, () => {
  let project: FixtureProject;

  // The hooks are called the way Vite calls them.
  function createPlugin(command: "serve" | "build" = "serve") {
    const plugin = eyeoseeVitePlugin({
      includes: project.includes,
      excludes: [],
      tsConfigPath: TS_CONFIG_PATH,
      containerPath: project.containerPath,
    }) as any;

    plugin.configResolved({ command });

    return {
      buildStart: (): Promise<void> => plugin.buildStart.call({}),
      watchChange: (file: string): Promise<void> =>
        plugin.watchChange.call({}, file, { event: "update" }),
      transform: (file: string): { code: string } | undefined =>
        plugin.transform.call({}, "/* code */", file),
    };
  }

  beforeEach(async () => {
    project = await copyFixtureProject();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await project.remove();
  });

  it("should generate the container when the build starts", async () => {
    await createPlugin().buildStart();

    expect(await project.readContainer()).toContain(
      'import("./decorateMessage")',
    );
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining("EyeOSee container generated"),
    );
  });

  it("should fail the build when a name is registered twice", async () => {
    await project.writeFile(
      "duplicate.ts",
      ADDED_FILE.replace('"added"', '"decorateMessage"'),
    );

    await expect(createPlugin().buildStart()).rejects.toThrow(
      "EyeOSee container could not be generated",
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('"decorateMessage" is registered 2 times'),
    );
  });

  describe("when a file changes", () => {
    it("should generate the container again for a source file", async () => {
      const plugin = createPlugin();
      await plugin.buildStart();
      await project.writeFile("added.ts", ADDED_FILE);

      await plugin.watchChange(path.resolve(project.directory, "added.ts"));

      expect(await project.readContainer()).toContain('import("./added")');
    });

    it("should ignore the container and the files that are not included", async () => {
      const plugin = createPlugin();
      await plugin.buildStart();
      const contentBefore = await project.readContainer();
      await project.writeFile("added.ts", ADDED_FILE);

      await plugin.watchChange(project.containerPath);
      await plugin.watchChange(path.resolve(project.directory, "styles.css"));
      await plugin.watchChange(
        path.resolve(project.directory, "nested/other.ts"),
      );

      expect(await project.readContainer()).toEqual(contentBefore);
    });

    it("should not write the container when the items are the same", async () => {
      const plugin = createPlugin();
      await plugin.buildStart();
      const writeFile = vi.spyOn(fs, "writeFile");

      await plugin.watchChange(path.resolve(project.directory, "config.ts"));

      expect(writeFile).not.toHaveBeenCalled();
    });

    it("should keep running when a name is registered twice", async () => {
      const plugin = createPlugin();
      await plugin.buildStart();
      await project.writeFile(
        "duplicate.ts",
        ADDED_FILE.replace('"added"', '"decorateMessage"'),
      );

      await plugin.watchChange(path.resolve(project.directory, "duplicate.ts"));

      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('"decorateMessage" is registered 2 times'),
      );
    });
  });

  describe("hot reload", () => {
    it("should make the container accept the updates of its modules", async () => {
      const plugin = createPlugin();
      await plugin.buildStart();

      const result = plugin.transform(`${project.containerPath}?t=123`);

      expect(result?.code).toContain("/* code */");
      expect(result?.code).toContain(
        'import.meta.hot.accept(["./MessageDecorator","./config","./decorateMessage","./useDecoratedMessage"]',
      );
    });

    it("should make a module of components accept its own updates", async () => {
      const plugin = createPlugin();
      await plugin.buildStart();

      const result = plugin.transform(
        path.resolve(project.directory, "MessageDecorator.tsx"),
      );

      expect(result?.code).toContain("import.meta.hot.accept();");
    });

    it("should leave the other modules untouched", async () => {
      const plugin = createPlugin();
      await plugin.buildStart();

      expect(
        plugin.transform(path.resolve(project.directory, "config.ts")),
      ).toBeUndefined();
      expect(
        plugin.transform(path.resolve(project.directory, "unrelated.ts")),
      ).toBeUndefined();
    });

    it("should do nothing in a production build", async () => {
      const plugin = createPlugin("build");
      await plugin.buildStart();

      expect(plugin.transform(project.containerPath)).toBeUndefined();
    });
  });
});
