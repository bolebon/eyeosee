import yargs from "yargs/yargs";
import { ContainerGenerator, GenerateResult } from "./container-generator";
import {
  DEFAULT_CONTAINER_PATH,
  DEFAULT_EXCLUDED_FILES,
  DEFAULT_INCLUDED_FILES,
  DEFAULT_TSCONFIG_PATH,
} from "./defaults.const";
import { watchSourceFiles } from "./watch";

export interface CliOutput {
  log: (message: string) => void;
  error: (message: string) => void;
}

export interface CliOptions {
  output?: CliOutput;
  /** Called with a function that stops the watch mode once it has started. */
  onWatch?: (stop: () => void) => void;
}

/** Prints the problems found by the generator. Returns true for errors. */
export function reportDiagnostics(result: GenerateResult, output: CliOutput) {
  for (const { severity, message } of result.diagnostics) {
    if (severity === "error") {
      output.error(`❌ ${message}`);
    } else {
      output.log(`⚠️  ${message}`);
    }
  }

  return result.diagnostics.some(({ severity }) => severity === "error");
}

/** Runs the command line. Resolves with the exit code of the process. */
export async function runCli(
  args: string[],
  { output = console, onWatch }: CliOptions = {},
): Promise<number> {
  let exitCode = 0;

  const parser = yargs(args)
    .scriptName("eyeosee-generator")
    .command(
      "generate [includedFiles] [containerPath]",
      "Generates the container file",
      (command) =>
        command
          .option("includedFiles", {
            describe: "Glob patterns of the files to create the container from",
            default: DEFAULT_INCLUDED_FILES,
            type: "array",
          })
          .option("excludedFiles", {
            describe: "Glob patterns of the files to leave out",
            default: DEFAULT_EXCLUDED_FILES,
            type: "array",
          })
          .option("containerPath", {
            describe: "Path of the container file to generate",
            default: DEFAULT_CONTAINER_PATH,
            type: "string",
          })
          .option("tsConfigPath", {
            describe: "Path of the TypeScript configuration of the project",
            default: DEFAULT_TSCONFIG_PATH,
            type: "string",
          })
          .option("importExtension", {
            describe:
              'Extension added to the imports of the container, such as ".js"',
            type: "string",
          })
          .option("check", {
            describe:
              "Fail if the container file is out of date, without writing it",
            default: false,
            type: "boolean",
          })
          .option("watch", {
            describe: "Generate again when a source file changes",
            default: false,
            type: "boolean",
          }),
      async (argv) => {
        if (argv.check && argv.watch) {
          throw new Error("--check and --watch cannot be used together");
        }

        const includedFiles = argv.includedFiles.map((x) => x.toString());
        const excludedFiles = argv.excludedFiles.map((x) => x.toString());
        const generator = new ContainerGenerator(
          includedFiles,
          excludedFiles,
          argv.tsConfigPath,
          argv.containerPath,
          { importExtension: argv.importExtension },
        );

        if (argv.check) {
          const result = await generator.generate(undefined, { write: false });
          const hasErrors = reportDiagnostics(result, output);

          if (result.changed) {
            output.error(
              `❌ EyeOSee container is out of date: ${argv.containerPath}. ` +
                `Run "eyeosee-generator generate" and commit the result.`,
            );
          } else if (!hasErrors) {
            output.log(
              `✅ EyeOSee container is up to date: ${argv.containerPath}`,
            );
          }
          exitCode = result.changed || hasErrors ? 1 : 0;
          return;
        }

        const generate = async () => {
          const result = await generator.generate();
          const hasErrors = reportDiagnostics(result, output);

          if (hasErrors) {
            output.error(
              `❌ EyeOSee container was not generated: ${argv.containerPath}`,
            );
          } else {
            output.log(
              `✅ EyeOSee container ${result.written ? "generated" : "is up to date"}: ${argv.containerPath} !`,
            );
          }
          return hasErrors;
        };

        const hasErrors = await generate();

        if (argv.watch) {
          output.log("👀 Watching the source files...");
          const stop = watchSourceFiles({
            includedFiles,
            excludedFiles,
            containerPath: argv.containerPath,
            onChange: async () => {
              await generate();
            },
          });
          onWatch?.(stop);
          return;
        }

        exitCode = hasErrors ? 1 : 0;
      },
    )
    .demandCommand(
      1,
      "Specify a command, for example: eyeosee-generator generate",
    )
    .strict()
    .help()
    .exitProcess(false)
    .fail(false);

  try {
    // Without arguments, show what the command line can do.
    if (args.length === 0) {
      output.log(await parser.getHelp());
      return 0;
    }

    const parsed = await parser.parseAsync();
    if (parsed.help || parsed.version) {
      return 0;
    }
  } catch (error) {
    output.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  return exitCode;
}
