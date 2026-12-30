import { ChildProcess, spawn } from "child_process";
import fs from "fs/promises";
import path from "path";

const ROOT_DIR = path.resolve(__dirname, "../..");
const EXAMPLE_DIR = path.resolve(ROOT_DIR, "examples/basic");
const VITE_BIN = path.resolve(ROOT_DIR, "node_modules/vite/bin/vite.js");

/**
 * Copies the example application to a directory that a test can change.
 * The copy sits next to the example, so that its relative paths stay valid.
 */
export async function copyExampleApp(name: string) {
  const directory = path.resolve(ROOT_DIR, `examples/.tmp-${name}`);

  await fs.rm(directory, { recursive: true, force: true });
  await fs.cp(EXAMPLE_DIR, directory, { recursive: true });

  let server: ChildProcess | undefined;
  let serverOutput = "";

  const runVite = (args: string[]) =>
    spawn(process.execPath, [VITE_BIN, ...args], {
      cwd: directory,
      env: { ...process.env, NO_COLOR: "1" },
    });

  return {
    directory,

    /** What the dev server printed so far. */
    serverOutput: () => serverOutput,

    /** Starts the dev server. Resolves with its URL. */
    startDevServer() {
      const devServer = runVite(["--port", "0"]);
      server = devServer;

      return new Promise<string>((resolve, reject) => {
        const onData = (chunk: Buffer) => {
          serverOutput += chunk.toString();
          const match = serverOutput.match(/Local:\s+(http:\/\/\S+)/);
          if (match) {
            resolve(match[1]);
          }
        };
        devServer.stdout.on("data", onData);
        devServer.stderr.on("data", onData);
        devServer.on("exit", (code) =>
          reject(
            new Error(`The dev server stopped (${code}):\n${serverOutput}`),
          ),
        );
      });
    },

    /** Builds the application for production. Resolves with its output. */
    build() {
      const build = runVite(["build"]);
      let output = "";

      return new Promise<string>((resolve, reject) => {
        build.stdout.on("data", (chunk: Buffer) => (output += chunk));
        build.stderr.on("data", (chunk: Buffer) => (output += chunk));
        build.on("exit", (code) =>
          code === 0
            ? resolve(output)
            : reject(new Error(`The build failed (${code}):\n${output}`)),
        );
      });
    },

    /** Replaces a piece of text in a source file. */
    async editFile(file: string, from: string, to: string) {
      const filePath = path.join(directory, "src", file);
      const content = await fs.readFile(filePath, "utf8");

      expect(content).toContain(from);
      await fs.writeFile(filePath, content.replace(from, to));
    },

    async remove() {
      server?.kill();
      await fs.rm(directory, { recursive: true, force: true });
    },
  };
}

export type ExampleApp = Awaited<ReturnType<typeof copyExampleApp>>;
