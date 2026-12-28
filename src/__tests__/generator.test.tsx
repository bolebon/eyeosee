import React from "react";
import path from "path";
import fs from "fs/promises";
import { ContainerGenerator } from "../generator/container-generator";
import { Container } from "../core/container";
import { render, screen, waitFor } from "@testing-library/react";

const EYEOSEE_MODULE_PATH = path.resolve(__dirname, "..");
const DUMMY_SRC_DIR = path.resolve(__dirname, "./dummy-src");
const CONTAINER_PATH = path.resolve(DUMMY_SRC_DIR, "./container.ts");
const TS_CONFIG_PATH = path.resolve(__dirname, "../../tsconfig.json");

// Each generation type-checks the fixture project, which takes seconds.
describe("Generator", { timeout: 30_000 }, () => {
  afterAll(async () => {
    await fs.rm(CONTAINER_PATH);
  });

  it("should generare the container file based on the source directory", async () => {
    const generator = new ContainerGenerator(
      [
        path.resolve(DUMMY_SRC_DIR, "./*.ts").split(path.sep).join('/'),
        path.resolve(DUMMY_SRC_DIR, "./*.tsx").split(path.sep).join('/'),
      ],
      [],
      TS_CONFIG_PATH,
      CONTAINER_PATH
    );

    await generator.generate(path.relative(DUMMY_SRC_DIR, EYEOSEE_MODULE_PATH).split(path.sep).join('/'));

    const containerFileContent = (await fs.readFile(CONTAINER_PATH)).toString();

    expect(containerFileContent).toEqual(
      // Check that there is a ContainerDependencies type and that it's exported
      expect.stringMatching(
        /export\s+type\s+ContainerDependencies\s*=\s*{.*};\s*export\s+const\s+container\s*=\s*new\s+Container<\s*ContainerDependencies\s*>\(\s*\);/s
      )
    );

    // Check that there is a useDecoratedMessage dependency
    expect(containerFileContent).toEqual(
      expect.stringMatching(
        /export\s+type\s+ContainerDependencies\s*=\s*{.*useDecoratedMessage:\s*ExtractedContainerItem<\s*typeof\s+useDecoratedMessage_(\d+)\s*>.*}/s
      )
    );

    // Check that there is a MessageDecorator dependency
    expect(containerFileContent).toEqual(
      expect.stringMatching(
        /export\s+type\s+ContainerDependencies\s*=\s*{.*MessageDecorator:\s*ExtractedContainerItem<\s*typeof\s+default_(\d+)\s*>.*}/s
      )
    );

    // Check that there is a decorateMessage dependency
    expect(containerFileContent).toEqual(
      expect.stringMatching(
        /export\s+type\s+ContainerDependencies\s*=\s*{.*decorateMessage:\s*ExtractedContainerItem<\s*typeof\s+decorateMessage_(\d+)\s*>.*}/s
      )
    );

    // Check that there is a CONFIG dependency
    expect(containerFileContent).toEqual(
      expect.stringMatching(
        /export\s+type\s+ContainerDependencies\s*=\s*{.*CONFIG:\s*ExtractedContainerItem<\s*typeof\s+config_(\d+)\s*>.*}/s
      )
    );


    const { container, initContainer, ContainerInitializer } = await import(
      CONTAINER_PATH
    );

    expect(container).toBeInstanceOf(Container);
    expect(initContainer).toBeInstanceOf(Function);

    const { default: MessageDecorator } = await import(
      path.resolve(DUMMY_SRC_DIR, "./MessageDecorator.tsx")
    );

    render(
      <ContainerInitializer fallback={<>Initializing...</>}>
        <MessageDecorator message="Test generator" />
      </ContainerInitializer>
    );

    await waitFor(() => {
      expect(screen.getByText("** Test generator **")).toBeInTheDocument();
    });
  });

  it("should not rewrite the container file when its content is unchanged", async () => {
    const generator = new ContainerGenerator(
      [
        path.resolve(DUMMY_SRC_DIR, "./*.ts").split(path.sep).join('/'),
        path.resolve(DUMMY_SRC_DIR, "./*.tsx").split(path.sep).join('/'),
      ],
      [],
      TS_CONFIG_PATH,
      CONTAINER_PATH
    );
    const eyeoseeModuleName = path
      .relative(DUMMY_SRC_DIR, EYEOSEE_MODULE_PATH)
      .split(path.sep)
      .join('/');

    await generator.generate(eyeoseeModuleName);
    const contentBefore = await fs.readFile(CONTAINER_PATH, "utf8");
    const writeFile = vi.spyOn(fs, "writeFile");

    await generator.generate(eyeoseeModuleName);

    expect(writeFile).not.toHaveBeenCalled();
    expect(await fs.readFile(CONTAINER_PATH, "utf8")).toEqual(contentBefore);
    writeFile.mockRestore();
  });

  it("should rewrite the container file when its content is outdated", async () => {
    const generator = new ContainerGenerator(
      [path.resolve(DUMMY_SRC_DIR, "./*.ts").split(path.sep).join('/')],
      [],
      TS_CONFIG_PATH,
      CONTAINER_PATH
    );
    await fs.writeFile(CONTAINER_PATH, "// outdated\n");

    await generator.generate(
      path.relative(DUMMY_SRC_DIR, EYEOSEE_MODULE_PATH).split(path.sep).join('/')
    );

    expect(await fs.readFile(CONTAINER_PATH, "utf8")).toContain(
      "export type ContainerDependencies"
    );
  });
});
