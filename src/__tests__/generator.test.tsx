import React from "react";
import fs from "fs/promises";
import path from "path";
import { render, screen, waitFor } from "@testing-library/react";
import { Container } from "../core/container";
import { ContainerGenerator } from "../generator/container-generator";
import {
  copyFixtureProject,
  EYEOSEE_MODULE_NAME,
  FIXTURE_CONTAINER_PATH,
  FIXTURE_DIR,
  FixtureProject,
  sourcePatterns,
  TS_CONFIG_PATH,
} from "./helpers/fixture-project";

const REGISTER_FUNCTION = (name: string, dependencies: string[] = []) => `
  import { registerFunction } from "./container";

  export const ${name} = registerFunction(
    ${JSON.stringify(name)},
    ${JSON.stringify(dependencies)},
    () => () => ${JSON.stringify(name)}
  );
`;

// Each generation type-checks the fixture project, which takes seconds.
describe("Generator", { timeout: 60_000 }, () => {
  let project: FixtureProject;

  beforeEach(async () => {
    project = await copyFixtureProject();
  });

  afterEach(async () => {
    await project.remove();
  });

  it("should keep the committed container of the fixtures up to date", async () => {
    const generator = new ContainerGenerator(
      sourcePatterns(FIXTURE_DIR),
      [],
      TS_CONFIG_PATH,
      FIXTURE_CONTAINER_PATH,
    );

    const result = await generator.generate(EYEOSEE_MODULE_NAME, {
      write: false,
    });

    // If this fails, generate the container again and commit it.
    expect(result.content).toEqual(
      await fs.readFile(FIXTURE_CONTAINER_PATH, "utf8"),
    );
    expect(result.changed).toBe(false);
    expect(result.diagnostics).toEqual([]);
  });

  it("should generate a container that loads and injects the items", async () => {
    const result = await project
      .createGenerator()
      .generate(EYEOSEE_MODULE_NAME);

    expect(result.written).toBe(true);
    expect(await project.readContainer()).toEqual(
      await fs.readFile(FIXTURE_CONTAINER_PATH, "utf8"),
    );

    const { container, initContainer, ContainerInitializer } = await import(
      project.containerPath
    );
    expect(container).toBeInstanceOf(Container);
    expect(initContainer).toBeInstanceOf(Function);

    const { default: MessageDecorator } = await import(
      path.resolve(project.directory, "./MessageDecorator.tsx")
    );
    render(
      <ContainerInitializer fallback={<>Initializing...</>}>
        <MessageDecorator message="Test generator" />
      </ContainerInitializer>,
    );

    await waitFor(() => {
      expect(screen.getByText("** Test generator **")).toBeInTheDocument();
    });
  });

  it("should describe the registered items and their modules", async () => {
    await project.writeFile(
      "mixed.ts",
      `${REGISTER_FUNCTION("mixed")}\nexport const SOMETHING_ELSE = 1;`,
    );

    const result = await project
      .createGenerator()
      .generate(EYEOSEE_MODULE_NAME);
    const names = (file: string) => path.basename(file);

    expect(
      result.items.map((item) => [
        names(item.file),
        item.exportName,
        item.dependencyName,
        item.kind,
        item.dependencies,
      ]),
    ).toEqual([
      [
        "MessageDecorator",
        "default",
        "MessageDecorator",
        "component",
        ["useDecoratedMessage"],
      ],
      ["config", "config", "CONFIG", "config", undefined],
      [
        "decorateMessage",
        "decorateMessage",
        "decorateMessage",
        "function",
        ["CONFIG"],
      ],
      ["mixed", "mixed", "mixed", "function", []],
      [
        "useDecoratedMessage",
        "useDecoratedMessage",
        "useDecoratedMessage",
        "hook",
        ["decorateMessage"],
      ],
    ]);
    expect(
      result.modules.map((module) => [
        names(module.file),
        module.componentsOnly,
      ]),
    ).toEqual([
      ["MessageDecorator", true],
      ["config", false],
      ["decorateMessage", false],
      ["mixed", false],
      ["useDecoratedMessage", false],
    ]);
  });

  it("should find the items that are not registered with a plain call", async () => {
    // The registration functions are renamed, so only the types of the
    // exports tell that they are registered items.
    await project.writeFile(
      "renamed.tsx",
      `
        import React from "react";
        import * as registry from "./container";

        export const viaNamespace = registry.registerHook(
          "useRenamed", [], () => () => "renamed"
        );
        const register = registry.registerComponent;
        export const Renamed = register("Renamed", [], () => () => <p />);
      `,
    );

    const result = await project
      .createGenerator()
      .generate(EYEOSEE_MODULE_NAME);

    expect(
      result.items
        .filter((item) => item.file.endsWith("/renamed"))
        .map((item) => [item.exportName, item.dependencyName, item.kind]),
    ).toEqual([
      ["Renamed", "Renamed", "component"],
      ["viaNamespace", "useRenamed", "hook"],
    ]);
  });

  it("should not rewrite the container file when its content is unchanged", async () => {
    const generator = project.createGenerator();
    await generator.generate(EYEOSEE_MODULE_NAME);
    const contentBefore = await project.readContainer();
    const writeFile = vi.spyOn(fs, "writeFile");

    const result = await generator.generate(EYEOSEE_MODULE_NAME);

    expect(result.changed).toBe(false);
    expect(result.written).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
    expect(await project.readContainer()).toEqual(contentBefore);
    writeFile.mockRestore();
  });

  it("should not write the container file when asked not to", async () => {
    const generator = project.createGenerator();
    await generator.generate(EYEOSEE_MODULE_NAME);
    const contentBefore = await project.readContainer();
    await project.writeFile("added.ts", REGISTER_FUNCTION("added"));

    const result = await generator.generate(EYEOSEE_MODULE_NAME, {
      write: false,
    });

    expect(result.changed).toBe(true);
    expect(result.written).toBe(false);
    expect(result.content).toContain('"added"');
    expect(await project.readContainer()).toEqual(contentBefore);
  });

  it("should restore a container file that lost its content", async () => {
    await fs.writeFile(project.containerPath, "// outdated\n");

    await project.createGenerator().generate(EYEOSEE_MODULE_NAME);

    expect(await project.readContainer()).toEqual(
      await fs.readFile(FIXTURE_CONTAINER_PATH, "utf8"),
    );
  });

  it("should follow the files that are added, changed and removed", async () => {
    const generator = project.createGenerator();
    await generator.generate(EYEOSEE_MODULE_NAME);
    const names = async () =>
      (await generator.generate(EYEOSEE_MODULE_NAME)).items.map(
        (item) => item.dependencyName,
      );

    await project.writeFile("added.ts", REGISTER_FUNCTION("added"));
    expect(await names()).toContain("added");
    expect(await project.readContainer()).toContain('import("./added")');

    await project.writeFile(
      "added.ts",
      REGISTER_FUNCTION("added").replace('"added",', '"renamed",'),
    );
    expect(await names()).toContain("renamed");
    expect(await names()).not.toContain("added");

    await project.removeFile("added.ts");
    expect(await names()).toEqual([
      "MessageDecorator",
      "CONFIG",
      "decorateMessage",
      "useDecoratedMessage",
    ]);
    expect(await project.readContainer()).toEqual(
      await fs.readFile(FIXTURE_CONTAINER_PATH, "utf8"),
    );
  });

  it("should add the given extension to the imports", async () => {
    await project
      .createGenerator({ importExtension: ".js" })
      .generate(EYEOSEE_MODULE_NAME);
    const content = await project.readContainer();

    expect(content).toContain('import("./decorateMessage.js")');
    expect(content).toContain('from "./decorateMessage.js";');
    expect(content).not.toMatch(/import\("\.\/[a-zA-Z]+"\)/);
  });

  describe("when a name is registered more than once", () => {
    it("should report an error and keep the previous container", async () => {
      const generator = project.createGenerator();
      await generator.generate(EYEOSEE_MODULE_NAME);
      const contentBefore = await project.readContainer();
      await project.writeFile(
        "duplicate.ts",
        REGISTER_FUNCTION("decorateMessage").replace(
          "export const decorateMessage",
          "export const duplicate",
        ),
      );

      const result = await generator.generate(EYEOSEE_MODULE_NAME);

      expect(result.diagnostics).toEqual([
        {
          severity: "error",
          message:
            '"decorateMessage" is registered 2 times: ' +
            './decorateMessage (export "decorateMessage"), ./duplicate (export "duplicate"). ' +
            "Each item needs its own name in the container.",
        },
      ]);
      expect(result.written).toBe(false);
      expect(await project.readContainer()).toEqual(contentBefore);
    });
  });

  describe("when items depend on each other", () => {
    it("should warn about the cycle and still list the items", async () => {
      await project.writeFile(
        "first.ts",
        REGISTER_FUNCTION("first", ["second"]),
      );
      await project.writeFile(
        "second.ts",
        REGISTER_FUNCTION("second", ["first"]),
      );

      const result = await project
        .createGenerator()
        .generate(EYEOSEE_MODULE_NAME);

      expect(result.diagnostics).toHaveLength(1);
      expect(result.diagnostics[0].severity).toEqual("warning");
      expect(result.diagnostics[0].message).toContain(
        "Circular dependency: first -> second -> first",
      );
      expect(result.diagnostics[0].message).toContain("./first");
      expect(result.written).toBe(true);
      expect(result.items.map((item) => item.dependencyName)).toEqual(
        expect.arrayContaining(["first", "second"]),
      );
    });
  });
});
