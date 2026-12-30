import { Browser, chromium, Page } from "playwright";
import { copyExampleApp, ExampleApp } from "./helpers/example-app";

let app: ExampleApp;
let browser: Browser;
let page: Page;
let pageLoads = 0;

const editFile = (file: string, from: string, to: string) =>
  app.editFile(file, from, to);

const text = (testId: string) => page.getByTestId(testId).textContent();

describe("Hot reload", () => {
  beforeAll(async () => {
    app = await copyExampleApp("hot-reload");
    const url = await app.startDevServer();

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
    await app?.remove();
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
    expect(app.serverOutput()).not.toMatch(/error/i);
    expect(app.serverOutput()).not.toContain("page reload");
  });
});
