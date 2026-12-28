import fs from "fs";
import path from "path";
import micromatch from "micromatch";
import { toPOSIXPath } from "./helpers";

export interface WatchOptions {
  includedFiles: string[];
  excludedFiles: string[];
  containerPath: string;
  onChange: () => void | Promise<void>;
  /** Milliseconds to wait for more changes before calling `onChange`. */
  delay?: number;
}

function toRelativePOSIXPath(file: string) {
  return toPOSIXPath(path.relative(process.cwd(), path.resolve(file)));
}

/** Tells whether a file is one of the source files of a container. */
export function createFileFilter(
  includedFiles: string[],
  excludedFiles: string[],
  containerPath: string,
) {
  // Patterns such as "./src/**/*.ts" are matched against "src/a.ts".
  const normalize = (pattern: string) =>
    path.isAbsolute(pattern)
      ? toPOSIXPath(pattern)
      : toPOSIXPath(path.posix.normalize(toPOSIXPath(pattern)));
  const includes = includedFiles.map(normalize);
  const excludes = excludedFiles.map(normalize);
  const container = toRelativePOSIXPath(containerPath);

  return (file: string) => {
    const relative = toRelativePOSIXPath(file);
    const absolute = toPOSIXPath(path.resolve(file));
    const matches = (patterns: string[]) =>
      micromatch.isMatch(relative, patterns) ||
      micromatch.isMatch(absolute, patterns);

    return relative !== container && matches(includes) && !matches(excludes);
  };
}

/**
 * Calls `onChange` when a source file of the container changes.
 * Returns a function that stops watching.
 */
export function watchSourceFiles({
  includedFiles,
  excludedFiles,
  containerPath,
  onChange,
  delay = 50,
}: WatchOptions) {
  const isSourceFile = createFileFilter(
    includedFiles,
    excludedFiles,
    containerPath,
  );
  // Watch the static part of each pattern: "./src" for "./src/**/*.ts".
  const directories = new Set(
    includedFiles.map((pattern) =>
      path.resolve(micromatch.scan(toPOSIXPath(pattern)).base || "."),
    ),
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Never run two generations at the same time.
      running = running.then(onChange).catch(() => {});
    }, delay);
  };

  const watchers = [...directories]
    .filter((directory) => fs.existsSync(directory))
    .map((directory) =>
      fs.watch(directory, { recursive: true }, (_event, filename) => {
        if (
          filename &&
          isSourceFile(path.join(directory, filename.toString()))
        ) {
          schedule();
        }
      }),
    );

  return () => {
    clearTimeout(timer);
    watchers.forEach((watcher) => watcher.close());
  };
}
