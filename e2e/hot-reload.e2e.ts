import { ChildProcess, spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { Browser, chromium, Page } from "playwright";

// The test edits source files, so it works on a copy of the example. The copy
// sits next to the example so that its relative paths stay valid.
const EXAMPLE_DIR = path.resolve(__dirname, "../examples/basic");
const WORK_DIR = path.resolve(__dirname, "../examples/.tmp-hot-reload");
const VITE_BIN = path.resolve(__dirname, "../node_modules/vite/bin/vite.js");

let server: ChildProcess;
let serverOutput = "";
let browser: Browser;
let page: Page;
let pageLoads = 0;

async function editFile(file: string, from: string, to: string) {
  const filePath = path.join(WORK_DIR, "src", file);
  const content = await fs.readFile(filePath, "utf8");

  expect(content).toContain(from);
  await fs.writeFile(filePath, content.replace(from, to));
}

const text = (testId: string) => page.getByTestId(testId).textContent();

describe("Hot reload", () => {
  beforeAll(async () => {
    await fs.rm(WORK_DIR, { recursive: true, force: true });
    await fs.cp(EXAMPLE_DIR, WORK_DIR, { recursive: true });

    server = spawn(process.execPath, [VITE_BIN, "--port", "0"], {
      cwd: WORK_DIR,
      env: { ...process.env, NO_COLOR: "1" },
    });
    const url = await new Promise<string>((resolve, reject) => {
      const onData = (chunk: Buffer) => {
        serverOutput += chunk.toString();
        const match = serverOutput.match(/Local:\s+(http:\/\/\S+)/);
        if (match) {
          resolve(match[1]);
        }
      };
      server.stdout!.on("data", onData);
      server.stderr!.on("data", onData);
      server.on("exit", (code) =>
        reject(new Error(`The dev server stopped (${code}):\n${serverOutput}`)),
      );
    });

    browser = await chromium.launch();
    page = await browser.newPage();
    page.on("load", () => pageLoads++);
    await page.goto(url);
    await page.getByTestId("greeting").waitFor();

    // State that a full page reload or a remount would reset.
    await page.getByTestId("visit").click();
    await page.getByTestId("visit").click();
    await page.getByTestId("wave").click();
  });

  afterAll(async () => {
    await browser?.close();
    server?.kill();
    await fs.rm(WORK_DIR, { recursive: true, force: true });
  });

  it("should render the application", async () => {
    expect(await text("greeting")).toEqual("Hello, World!");
    expect(await text("visit")).toEqual("Visits: 2");
    expect(await text("wave")).toEqual("Waves: 1");
    expect(pageLoads).toEqual(1);
  });

  // A component that runs a changed function, hook or config is mounted
  // again, so that its effects and memoized values use the new code. The
  // rest of the page keeps its state.
  it("should apply a change in a config", async () => {
    await editFile("config.ts", '"Hello"', '"Howdy"');

    await expect.poll(() => text("greeting")).toEqual("Howdy, World!");
    expect(await text("wave")).toEqual("Waves: 0");
    expect(await text("visit")).toEqual("Visits: 2");
    expect(pageLoads).toEqual(1);
  });

  it("should apply a change in a function", async () => {
    await page.getByTestId("wave").click();
    await editFile("formatGreeting.ts", "}!`", "} :)`");

    await expect.poll(() => text("greeting")).toEqual("Howdy, World :)");
    expect(await text("wave")).toEqual("Waves: 0");
    expect(await text("visit")).toEqual("Visits: 2");
    expect(pageLoads).toEqual(1);
  });

  it("should apply a change in a hook", async () => {
    await page.getByTestId("wave").click();
    await editFile(
      "useGreeting.ts",
      "formatGreeting(name)",
      "formatGreeting(name).toUpperCase()",
    );

    await expect.poll(() => text("greeting")).toEqual("HOWDY, WORLD :)");
    expect(await text("wave")).toEqual("Waves: 0");
    expect(await text("visit")).toEqual("Visits: 2");
    expect(pageLoads).toEqual(1);
  });

  it("should apply a change in a component and keep the state of its parent", async () => {
    await editFile("Greeting.tsx", "Waves: {waves}", "Waved {waves} times");

    await expect.poll(() => text("wave")).toEqual("Waved 0 times");
    expect(await text("visit")).toEqual("Visits: 2");
    expect(pageLoads).toEqual(1);
  });

  it("should apply a change in the root component without reloading the page", async () => {
    await editFile("App.tsx", "EyeOSee example", "EyeOSee example, edited");

    await expect.poll(() => text("title")).toEqual("EyeOSee example, edited");
    expect(pageLoads).toEqual(1);
  });

  it("should not have reported an error in the dev server", () => {
    expect(serverOutput).not.toMatch(/error/i);
    expect(serverOutput).not.toContain("page reload");
  });
});
