import path from "path";
import { createUnplugin } from "unplugin";
import { ContainerGenerator, GenerateResult } from "./container-generator";
import {
  DEFAULT_CONTAINER_NAME,
  DEFAULT_INCLUDED_FILES,
  DEFAULT_EXCLUDED_FILES,
  DEFAULT_CONTAINER_PATH,
  DEFAULT_TSCONFIG_PATH,
} from "./defaults.const";
import { toPOSIXPath } from "./helpers";
import { reportDiagnostics } from "./run-cli";
import { createFileFilter } from "./watch";

export interface EyeOSeePluginOptions {
  name?: string;
  includes?: string[];
  excludes?: string[];
  tsConfigPath?: string;
  containerPath?: string;
  /**
   * Extension added to the relative imports of the container, such as ".js"
   * for projects that use `moduleResolution: node16`.
   */
  importExtension?: string;
}

const SOURCE_EXTENSIONS = /\.(?:[cm]?[jt]sx?)$/;

function toModulePath(id: string) {
  // Bundlers add queries such as "?t=123" to the paths of the modules.
  return toPOSIXPath(id.split("?")[0]).replace(SOURCE_EXTENSIONS, "");
}

const EyeOSeePlugin = createUnplugin<EyeOSeePluginOptions | undefined>(
  ({
    name = DEFAULT_CONTAINER_NAME,
    includes = DEFAULT_INCLUDED_FILES,
    excludes = DEFAULT_EXCLUDED_FILES,
    tsConfigPath = DEFAULT_TSCONFIG_PATH,
    containerPath = DEFAULT_CONTAINER_PATH,
    importExtension,
  } = {}) => {
    const generator = new ContainerGenerator(
      includes,
      excludes,
      tsConfigPath,
      containerPath,
      { importExtension },
    );
    const isSourceFile = createFileFilter(includes, excludes, containerPath);
    const containerModule = toModulePath(path.resolve(containerPath));

    let lastResult: GenerateResult | undefined;
    let isDevServer = false;

    async function doGenerate() {
      const result = await generator.generate();
      const hasErrors = reportDiagnostics(result, console);

      if (!hasErrors) {
        lastResult = result;
      }
      if (result.written) {
        console.log(
          `✅ ${name} EyeOSee container generated: ${containerPath} !`,
        );
      }

      return hasErrors;
    }

    return {
      name: "eyeosee-plugin",

      // Hook: Plugin initialization
      async buildStart() {
        if (await doGenerate()) {
          throw new Error(
            `${name} EyeOSee container could not be generated: ${containerPath}`,
          );
        }
      },

      // Hook: Called when files are updated
      async watchChange(id: string) {
        if (isSourceFile(id)) {
          // Errors are printed by doGenerate: keep the dev server running.
          await doGenerate();
        }
      },

      vite: {
        configResolved(config) {
          isDevServer = config.command === "serve";
        },

        // Hot reload. Without this, a change in a registered module reaches
        // the entry of the application through the container, and Vite
        // reloads the whole page.
        transform(code, id) {
          if (!isDevServer || lastResult === undefined) {
            return undefined;
          }

          const modulePath = toModulePath(id);

          if (modulePath === containerModule) {
            // The container takes the updates of the modules it loads. A
            // module registers its items again when it runs, which makes
            // the mounted components render with them.
            const directory = path.posix.dirname(containerModule);
            const modules = lastResult.modules.map(
              ({ file }) => `./${path.posix.relative(directory, file)}`,
            );

            return {
              code:
                `${code}\nif (import.meta.hot) {\n` +
                `  import.meta.hot.accept(${JSON.stringify(modules)}, () => {});\n}\n`,
              map: null,
            };
          }

          const registeredModule = lastResult.modules.find(
            ({ file }) => file === modulePath,
          );
          if (registeredModule?.componentsOnly) {
            // A module that only exports registered components can be
            // replaced on its own: the modules that import its components
            // keep rendering the latest registration.
            return {
              code: `${code}\nif (import.meta.hot) {\n  import.meta.hot.accept();\n}\n`,
              map: null,
            };
          }

          return undefined;
        },
      },
    };
  },
);

export const eyeoseeVitePlugin = EyeOSeePlugin.vite;
export const eyeoseeWebpackPlugin = EyeOSeePlugin.webpack;
