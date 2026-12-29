import path from "path";
import { Node, Project, SourceFile, SyntaxKind, ts } from "ts-morph";
import {
  copyFixtureProject,
  EYEOSEE_MODULE_NAME,
  FixtureProject,
  TS_CONFIG_PATH,
} from "./helpers/fixture-project";

// These tests generate the container of the fixture application, then ask the
// TypeScript compiler what it infers. They read types the way an editor shows
// them, and compile errors the way `tsc` prints them.
describe("Type inference", { timeout: 60_000 }, () => {
  let fixture: FixtureProject;
  let project: Project;

  const getSourceFile = (name: string) =>
    project.getSourceFileOrThrow(path.resolve(fixture.directory, name));

  // Types from other modules are printed with the path or the namespace of
  // their module: leave it out, like an editor does.
  const withoutModulePaths = (type: string) =>
    type.replace(/import\("[^"]+"\)\.|\bReact\./g, "");

  const printType = (node: Node) =>
    withoutModulePaths(
      node.getType().getText(node, ts.TypeFormatFlags.NoTruncation),
    );

  const printExport = (file: string, name: string) =>
    printType(getSourceFile(file).getExportedDeclarations().get(name)![0]);

  const printErrors = (sourceFile: SourceFile) =>
    sourceFile
      .getPreEmitDiagnostics()
      .map((diagnostic) =>
        ts.flattenDiagnosticMessageText(
          diagnostic.compilerObject.messageText,
          " ",
        ),
      );

  beforeAll(async () => {
    fixture = await copyFixtureProject();
    await fixture.createGenerator().generate(EYEOSEE_MODULE_NAME);

    project = new Project({
      tsConfigFilePath: TS_CONFIG_PATH,
      skipAddingFilesFromTsConfig: true,
    });
    project.addSourceFilesAtPaths(fixture.includes);
  });

  afterAll(async () => {
    await fixture.remove();
  });

  it("should compile the application and its generated container", () => {
    expect(project.getSourceFiles().flatMap(printErrors)).toEqual([]);
  });

  it("should infer each item from its implementation", () => {
    expect(printExport("config.ts", "config")).toEqual(
      'ConfigContainerItem<"CONFIG", { DECORATION: string; }>',
    );
    expect(printExport("decorateMessage.ts", "decorateMessage")).toEqual(
      'ContainerItem<"decorateMessage", ContainerItemType.FUNCTION, Pick<ContainerDependencies, "CONFIG">, (message: string) => string>',
    );
    expect(
      printExport("useDecoratedMessage.ts", "useDecoratedMessage"),
    ).toEqual(
      'ContainerItem<"useDecoratedMessage", ContainerItemType.HOOK, Pick<ContainerDependencies, "decorateMessage">, (message: string) => string>',
    );
    expect(printExport("MessageDecorator.tsx", "default")).toEqual(
      'ContainerItem<"MessageDecorator", ContainerItemType.COMPONENT, Pick<ContainerDependencies, "useDecoratedMessage">, ComponentType<{ message: string; }>>',
    );
  });

  it("should type the container from the items", () => {
    const dependencies = getSourceFile("container.ts").getTypeAliasOrThrow(
      "ContainerDependencies",
    );

    expect(
      Object.fromEntries(
        dependencies
          .getType()
          .getProperties()
          .map((property) => [
            property.getName(),
            withoutModulePaths(
              property
                .getTypeAtLocation(dependencies)
                .getText(dependencies, ts.TypeFormatFlags.NoTruncation),
            ),
          ]),
      ),
    ).toEqual({
      MessageDecorator: "ComponentType<{ message: string; }>",
      CONFIG: "{ DECORATION: string; }",
      decorateMessage: "(message: string) => string",
      useDecoratedMessage: "(message: string) => string",
    });
  });

  it("should type the dependencies that a factory receives", () => {
    const dependencies = (file: string) =>
      Object.fromEntries(
        getSourceFile(file)
          .getDescendantsOfKind(SyntaxKind.BindingElement)
          .map((element) => [element.getName(), printType(element)]),
      );

    expect(dependencies("decorateMessage.ts")).toEqual({
      CONFIG: "{ DECORATION: string; }",
    });
    expect(dependencies("useDecoratedMessage.ts")).toEqual({
      decorateMessage: "(message: string) => string",
    });
    expect(dependencies("MessageDecorator.tsx")).toMatchObject({
      useDecoratedMessage: "(message: string) => string",
    });
  });

  it("should type what is replaced with withDeps", () => {
    const usage = project.createSourceFile(
      path.resolve(fixture.directory, "usage.ts"),
      `
        import { decorateMessage } from "./decorateMessage";
        import { useDecoratedMessage } from "./useDecoratedMessage";

        export const decorate = decorateMessage.withDeps({
          CONFIG: { DECORATION: "--" },
        });
        export const useTestMessage = useDecoratedMessage.withDeps({
          decorateMessage: (message) => message,
        });
        export const decorated = decorateMessage("Hello");
      `,
    );

    expect(printErrors(usage)).toEqual([]);
    expect(printExport("usage.ts", "decorate")).toEqual(
      "(message: string) => string",
    );
    expect(printExport("usage.ts", "useTestMessage")).toEqual(
      "(message: string) => string",
    );
    expect(printExport("usage.ts", "decorated")).toEqual("string");
    // The parameter of the replacement is typed by the dependency.
    expect(
      printType(usage.getDescendantsOfKind(SyntaxKind.Parameter)[0]),
    ).toEqual("string");
  });

  describe("mistakes", () => {
    const errorsOf = (name: string, code: string) =>
      printErrors(
        project.createSourceFile(
          path.resolve(fixture.directory, name),
          `
            import { registerFunction } from "./container";
            import { decorateMessage } from "./decorateMessage";
            import MessageDecorator from "./MessageDecorator";

            ${code}
          `,
        ),
      );

    it("should suggest the right name for a mistyped dependency", () => {
      expect(
        errorsOf(
          "mistyped.ts",
          `export const mistyped = registerFunction(
             "mistyped", ["decorateMesage"], () => () => "");`,
        ),
      ).toEqual([
        expect.stringMatching(
          /^Type '"decorateMesage"' is not assignable to type .*Did you mean '"decorateMessage"'\?$/,
        ),
      ]);
    });

    it("should reject a dependency that the item did not declare", () => {
      expect(
        errorsOf(
          "undeclared.ts",
          `export const undeclared = registerFunction(
             "undeclared", ["CONFIG"], ({ decorateMessage }) => () => "");`,
        ),
      ).toEqual([
        `Property 'decorateMessage' does not exist on type 'Pick<ContainerDependencies, "CONFIG">'.`,
      ]);
    });

    it("should reject an argument of the wrong type", () => {
      expect(errorsOf("argument.ts", `decorateMessage(42);`)).toEqual([
        "Argument of type 'number' is not assignable to parameter of type 'string'.",
      ]);
    });

    it("should reject a replacement of the wrong type", () => {
      expect(
        errorsOf(
          "replacement.ts",
          `decorateMessage.withDeps({ CONFIG: { DECORATION: 42 } });
           MessageDecorator.withDeps({ useDecoratedMessage: () => 42 });`,
        ),
      ).toEqual([
        "Type 'number' is not assignable to type 'string'.",
        "Type '() => number' is not assignable to type '(message: string) => string'.   Type 'number' is not assignable to type 'string'.",
      ]);
    });

    it("should reject a replacement of something that is not a dependency", () => {
      expect(
        errorsOf(
          "unknown.ts",
          `decorateMessage.withDeps({ useDecoratedMessage: () => "" });`,
        ),
      ).toEqual([
        expect.stringContaining(
          `'useDecoratedMessage' does not exist in type 'Partial<Pick<ContainerDependencies, "CONFIG">>'`,
        ),
      ]);
    });
  });
});
