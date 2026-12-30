import fs from "fs/promises";
import path from "path";

import { glob } from "glob";
import prettier from "prettier";
import { Node, Project, SourceFile } from "ts-morph";
import { toPOSIXPath } from "./helpers";

export type RegisteredItemKind = "component" | "hook" | "function" | "config";

export interface RegisteredItem {
  /** Absolute path of the module, with forward slashes and no extension. */
  file: string;
  /** Name of the export in its module (`default` for a default export). */
  exportName: string;
  /** Name the item is registered under in the container. */
  dependencyName: string;
  kind?: RegisteredItemKind;
  /** Names of the item's dependencies, when they can be read from its code. */
  dependencies?: string[];
}

export interface RegisteredModule {
  /** Absolute path of the module, with forward slashes and no extension. */
  file: string;
  /** True when every value the module exports is a registered component. */
  componentsOnly: boolean;
}

export interface GeneratorDiagnostic {
  severity: "error" | "warning";
  message: string;
}

export interface GenerateOptions {
  /** Set to false to compute the container without writing it. */
  write?: boolean;
}

export interface GenerateResult {
  /** Content the container file should have. */
  content: string;
  /** True when that content differs from the file on disk. */
  changed: boolean;
  /** True when the file was written by this call. */
  written: boolean;
  diagnostics: GeneratorDiagnostic[];
  items: RegisteredItem[];
  modules: RegisteredModule[];
}

export interface ContainerGeneratorOptions {
  /**
   * Extension added to the relative imports of the container, such as ".js"
   * for projects that use `moduleResolution: node16`.
   */
  importExtension?: string;
}

interface FileAnalysis {
  signature: string;
  items: RegisteredItem[];
  hasOtherValueExports: boolean;
}

const REGISTRATION_KINDS: { [callee: string]: RegisteredItemKind | undefined } =
  {
    registerComponent: "component",
    registerHook: "hook",
    registerFunction: "function",
    registerConfig: "config",
  };

const ITEM_TYPE_KINDS: { [type: string]: RegisteredItemKind | undefined } = {
  COMPONENT: "component",
  HOOK: "hook",
  FUNCTION: "function",
  CONFIG: "config",
};

function compareStrings(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Reads `registerX("name", ["dependency"])(...)` from the code of an export.
 * This works without type information, so it also works for items whose type
 * TypeScript cannot infer.
 */
function readRegistrationCall(declaration: Node) {
  if (!Node.isVariableDeclaration(declaration)) {
    return undefined;
  }

  let expression = declaration.getInitializer();
  while (
    expression !== undefined &&
    (Node.isAsExpression(expression) ||
      Node.isParenthesizedExpression(expression) ||
      Node.isSatisfiesExpression(expression))
  ) {
    expression = expression.getExpression();
  }
  if (expression === undefined || !Node.isCallExpression(expression)) {
    return undefined;
  }

  // registerConfig("name", value) is a single call, the others are curried:
  // registerFunction("name", [...])(implementation).
  const callee = expression.getExpression();
  const registration = Node.isCallExpression(callee) ? callee : expression;
  const kind = REGISTRATION_KINDS[registration.getExpression().getText()];
  const [nameNode, dependenciesNode] = registration.getArguments();

  if (kind === undefined || !Node.isStringLiteral(nameNode)) {
    return undefined;
  }

  let dependencies: string[] | undefined;
  let list = kind === "config" ? undefined : dependenciesNode;
  if (list !== undefined && Node.isAsExpression(list)) {
    list = list.getExpression();
  }
  if (list !== undefined && Node.isArrayLiteralExpression(list)) {
    const elements = list.getElements();
    if (elements.every(Node.isStringLiteral)) {
      dependencies = elements.map((element) => element.getLiteralValue());
    }
  }

  return { name: nameNode.getLiteralValue(), kind, dependencies };
}

function findDependencyCycles(items: RegisteredItem[]) {
  const graph = new Map<string, string[]>();
  for (const item of items) {
    graph.set(item.dependencyName, item.dependencies ?? []);
  }

  const cycles = new Map<string, string[]>();
  const done = new Set<string>();

  const visit = (name: string, trail: string[]) => {
    const start = trail.indexOf(name);
    if (start !== -1) {
      const cycle = trail.slice(start);
      // Report each cycle once, whichever of its items is reached first.
      const first = cycle.indexOf([...cycle].sort(compareStrings)[0]);
      const normalized = [...cycle.slice(first), ...cycle.slice(0, first)];
      cycles.set(normalized.join(" -> "), normalized);
      return;
    }
    if (done.has(name)) {
      return;
    }
    for (const dependency of graph.get(name) ?? []) {
      if (graph.has(dependency)) {
        visit(dependency, [...trail, name]);
      }
    }
    done.add(name);
  };

  [...graph.keys()].sort(compareStrings).forEach((name) => visit(name, []));

  return [...cycles.values()];
}

export class ContainerGenerator {
  private project: Project | undefined;
  private analyses = new Map<string, FileAnalysis>();
  private containerSignature: string | undefined;

  constructor(
    private includedFiles: string[],
    private excludedFiles: string[],
    private tsConfigFilePath: string,
    private containerPath: string,
    private options: ContainerGeneratorOptions = {},
  ) {}

  /**
   * Computes the container from the source files and writes it when its
   * content changed.
   *
   * The TypeScript project is kept between calls: a later call only reads the
   * files that changed since the previous one.
   */
  async generate(
    eyeoseeModuleName = "eyeosee",
    { write = true }: GenerateOptions = {},
  ): Promise<GenerateResult> {
    const basePath = path.dirname(this.containerPath);
    let currentContent = await this.readContainer();

    // The source files import their registration functions from the
    // container, so an empty one is needed to read their types.
    if (currentContent === undefined && write) {
      currentContent = await this.formatContainer(
        eyeoseeModuleName,
        basePath,
        [],
      );
      await fs.writeFile(this.containerPath, currentContent);
    }

    const containerFile = toPOSIXPath(path.resolve(this.containerPath));
    const files = (
      await glob(this.includedFiles, {
        ignore: this.excludedFiles,
        absolute: true,
      })
    )
      .map(toPOSIXPath)
      .filter((file) => file !== containerFile)
      .sort(compareStrings);

    const analyses = await this.analyzeFiles(
      files,
      currentContent !== undefined,
    );
    const items = analyses.flatMap(([, analysis]) => analysis.items);
    const modules = analyses
      .filter(([, analysis]) => analysis.items.length > 0)
      .map(([file, analysis]) => ({
        file: file.slice(0, file.length - path.extname(file).length),
        componentsOnly:
          !analysis.hasOtherValueExports &&
          analysis.items.every((item) => item.kind === "component"),
      }));

    const diagnostics = this.diagnose(items, basePath);
    const hasErrors = diagnostics.some(({ severity }) => severity === "error");
    const content = await this.formatContainer(
      eyeoseeModuleName,
      basePath,
      items,
    );
    const changed = content !== currentContent;
    // A container with errors would not compile: keep the previous one.
    const written = changed && write && !hasErrors;

    if (written) {
      await fs.writeFile(this.containerPath, content);
    }

    return { content, changed, written, diagnostics, items, modules };
  }

  private async readContainer() {
    return fs.readFile(this.containerPath, "utf8").catch(() => undefined);
  }

  private async getFileSignature(file: string) {
    const stats = await fs.stat(file).catch(() => undefined);
    return stats === undefined ? undefined : `${stats.mtimeMs}:${stats.size}`;
  }

  private async analyzeFiles(files: string[], hasContainer: boolean) {
    const project = (this.project ??= new Project({
      tsConfigFilePath: this.tsConfigFilePath,
    }));

    // Reload the container when it changed on disk, by this generator or not.
    const containerSignature = await this.getFileSignature(this.containerPath);
    if (containerSignature !== this.containerSignature) {
      this.containerSignature = containerSignature;
      if (hasContainer) {
        const container =
          project.getSourceFile(this.containerPath) ??
          project.addSourceFileAtPath(this.containerPath);
        await container.refreshFromFileSystem();
      }
    }

    // Forget the files that are gone.
    const currentFiles = new Set(files);
    for (const file of this.analyses.keys()) {
      if (!currentFiles.has(file)) {
        this.analyses.delete(file);
        const sourceFile = project.getSourceFile(file);
        if (sourceFile !== undefined) {
          project.removeSourceFile(sourceFile);
        }
      }
    }

    // Load the new files and reload the changed ones before reading any type,
    // so that every type is read from the same state of the project.
    const outdated: [file: string, signature: string, source: SourceFile][] =
      [];
    for (const file of files) {
      const signature = (await this.getFileSignature(file)) ?? "";
      if (this.analyses.get(file)?.signature === signature) {
        continue;
      }

      let sourceFile = project.getSourceFile(file);
      if (sourceFile === undefined) {
        // A file can match the included patterns without being part of the
        // TypeScript project.
        sourceFile = project.addSourceFileAtPath(file);
      } else {
        await sourceFile.refreshFromFileSystem();
      }
      outdated.push([file, signature, sourceFile]);
    }

    for (const [file, signature, sourceFile] of outdated) {
      this.analyses.set(file, {
        signature,
        ...this.analyzeFile(file, sourceFile),
      });
    }

    return files.map((file) => [file, this.analyses.get(file)!] as const);
  }

  private analyzeFile(file: string, sourceFile: SourceFile) {
    const fileWithoutExtension = file.slice(
      0,
      file.length - path.extname(file).length,
    );
    const items: RegisteredItem[] = [];
    let hasOtherValueExports = false;

    for (const [
      exportName,
      declarations,
    ] of sourceFile.getExportedDeclarations()) {
      const declaration = declarations[0];
      if (
        declaration === undefined ||
        declarations.every(
          (node) =>
            Node.isInterfaceDeclaration(node) ||
            Node.isTypeAliasDeclaration(node),
        )
      ) {
        continue;
      }

      const call = readRegistrationCall(declaration);
      // Every registered item is typed with its name and its kind.
      const metadata = declaration
        .getType()
        .getProperty("__containerItemMetadata")
        ?.getTypeAtLocation(declaration);
      const readMetadata = (property: "name" | "type") =>
        metadata
          ?.getProperty(property)
          ?.getTypeAtLocation(declaration)
          .getLiteralValue()
          ?.toString();
      // The type of an item that depends on itself cannot be inferred: fall
      // back to what its code says.
      const dependencyName = readMetadata("name") ?? call?.name;

      if (dependencyName === undefined) {
        hasOtherValueExports = true;
        continue;
      }

      items.push({
        file: fileWithoutExtension,
        exportName,
        dependencyName,
        kind: call?.kind ?? ITEM_TYPE_KINDS[readMetadata("type") ?? ""],
        dependencies: call?.dependencies,
      });
    }

    items.sort((a, b) => compareStrings(a.exportName, b.exportName));

    return { items, hasOtherValueExports };
  }

  private diagnose(items: RegisteredItem[], basePath: string) {
    const diagnostics: GeneratorDiagnostic[] = [];
    const describe = (item: RegisteredItem) =>
      `./${toPOSIXPath(path.relative(basePath, item.file))} (export "${item.exportName}")`;

    const byName = new Map<string, RegisteredItem[]>();
    for (const item of items) {
      byName.set(item.dependencyName, [
        ...(byName.get(item.dependencyName) ?? []),
        item,
      ]);
    }
    for (const [name, sameName] of byName) {
      if (sameName.length > 1) {
        diagnostics.push({
          severity: "error",
          message:
            `"${name}" is registered ${sameName.length} times: ` +
            `${sameName.map(describe).join(", ")}. ` +
            `Each item needs its own name in the container.`,
        });
      }
    }

    for (const cycle of findDependencyCycles(items)) {
      const files = cycle
        .map((name) => describe(byName.get(name)![0]))
        .join(", ");
      diagnostics.push({
        severity: "warning",
        message:
          `Circular dependency: ${[...cycle, cycle[0]].join(" -> ")} (${files}). ` +
          `If TypeScript reports these items as implicitly "any", annotate the ` +
          `return type of one of them: it cannot infer the types of items ` +
          `that depend on each other.`,
      });
    }

    return diagnostics;
  }

  private async formatContainer(
    eyeoseeModuleName: string,
    basePath: string,
    items: RegisteredItem[],
  ) {
    const extension = this.options.importExtension ?? "";
    const toImportPath = (file: string) =>
      `./${toPOSIXPath(path.relative(basePath, file))}${extension}`;

    const itemsByFile = new Map<string, RegisteredItem[]>();
    for (const item of items) {
      itemsByFile.set(item.file, [...(itemsByFile.get(item.file) ?? []), item]);
    }

    // The items are picked from the type of their module rather than listed
    // one by one: editors then resolve a dependency to its source, for "go to
    // definition", "find references" and "rename".
    const moduleImports: string[] = [];
    const registeredItems: string[] = [];
    const seen = new Set<string>();
    for (const [file, fileItems] of itemsByFile) {
      const moduleName = `Module${moduleImports.length}`;
      const moduleType = `typeof ${moduleName}`;
      moduleImports.push(
        `import type * as ${moduleName} from ${JSON.stringify(toImportPath(file))};`,
      );

      const unique = fileItems.filter(
        (item) =>
          !seen.has(item.dependencyName) && seen.add(item.dependencyName),
      );
      const sameName = unique.filter(
        (item) => item.exportName === item.dependencyName,
      );
      const renamed = unique.filter(
        (item) => item.exportName !== item.dependencyName,
      );

      if (sameName.length > 0) {
        registeredItems.push(
          `Pick<${moduleType}, ${sameName
            .map((item) => JSON.stringify(item.exportName))
            .join(" | ")}>`,
        );
      }
      if (renamed.length > 0) {
        registeredItems.push(
          `{ ${renamed
            .map(
              (item) =>
                `${JSON.stringify(item.dependencyName)}: (${moduleType})[${JSON.stringify(item.exportName)}];`,
            )
            .join(" ")} }`,
        );
      }
    }

    const source = `
      // Generated by eyeosee. Do not edit: changes are overwritten.
      import {
        Container,
        registerComponentFactory,
        registerHookFactory,
        registerFunctionFactory,
        registerConfigFactory,
        containerInitializerFactory,
      } from "${eyeoseeModuleName}";
      import type { ExtractedContainerItem } from "${eyeoseeModuleName}";
      ${moduleImports.join("\n")}

      type RegisteredItems = ${
        registeredItems.length > 0 ? registeredItems.join(" & ") : "{}"
      };

      export type ContainerDependencies = {
        [Name in keyof RegisteredItems]: ExtractedContainerItem<RegisteredItems[Name]>;
      };

      export const container = new Container<ContainerDependencies>();

      export const registerComponent = registerComponentFactory(container);
      export const registerHook = registerHookFactory(container);
      export const registerFunction = registerFunctionFactory(container);
      export const registerConfig = registerConfigFactory(container);

      export const initContainer = async () => {
        await Promise.all([
          ${[...itemsByFile.keys()]
            .map((file) => `import(${JSON.stringify(toImportPath(file))})`)
            .join(",\n")}
        ]);
      };

      export const ContainerInitializer = containerInitializerFactory(initContainer);
    `;

    return prettier.format(source, { parser: "typescript" });
  }
}
