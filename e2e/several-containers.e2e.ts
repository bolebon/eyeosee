import fs from "fs/promises";
import path from "path";
import { Browser, chromium, Page } from "playwright";
import { copyExampleApp, ExampleApp } from "./helpers/example-app";

// The example application has two containers: the main one, and one for its
// admin area, which is loaded when the admin area is opened.
describe("Several containers", () => {
  let app: ExampleApp;
  let browser: Browser;
  let page: Page;
  let pageLoads = 0;
  const requestedAdminModules = new Set<string>();

  const text = (testId: string) => page.getByTestId(testId).textContent();

  beforeAll(async () => {
    app = await copyExampleApp("several-containers");
    const url = await app.startDevServer();

    browser = await chromium.launch();
    page = await browser.newPage();
    page.on("load", () => pageLoads++);
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/src/admin/")) {
        requestedAdminModules.add(pathname.replace("/src/admin/", ""));
      }
    });
    await page.goto(url);
    await page.getByTestId("greeting").waitFor();
    await page.getByTestId("visit").click();
  });

  afterAll(async () => {
    await browser?.close();
    await app?.remove();
  });

  it("should generate one container for each set of files", async () => {
    const read = (file: string) =>
      fs.readFile(path.join(app.directory, "src", file), "utf8");
    const main = await read("eyeosee-container.gen.ts");
    const admin = await read("admin/admin-container.gen.ts");

    expect(main).toContain('import("./Greeting")');
    expect(main).not.toContain("admin");
    expect(admin).toContain('import("./AdminPanel")');
    expect(admin).toContain('import("./formatRole")');
    expect(admin).not.toContain("Greeting");
  });

  it("should not load the admin area with the application", async () => {
    expect(await text("greeting")).toEqual("Hello, World!");
    expect([...requestedAdminModules]).toEqual([]);
  });

  it("should load the admin area and its container when it is opened", async () => {
    await page.getByTestId("open-admin").click();

    await expect.poll(() => text("admin-role")).toEqual("Role: owner");
    expect([...requestedAdminModules].sort()).toEqual([
      "AdminPanel.tsx",
      "admin-container.gen.ts",
      "formatRole.ts",
      "index.tsx",
    ]);
    // The rest of the page was not touched.
    expect(await text("visit")).toEqual("Visits: 1");
    expect(pageLoads).toEqual(1);
  });

  it("should let an item use an item of another container", async () => {
    // AdminPanel imports formatGreeting, which is in the main container.
    expect(await text("admin-greeting")).toEqual("Hello, admin!");
  });

  it("should hot-reload an item of the second container", async () => {
    await app.editFile("admin/formatRole.ts", "Role: ", "Admin role: ");

    await expect.poll(() => text("admin-role")).toEqual("Admin role: owner");
    expect(await text("visit")).toEqual("Visits: 1");
    expect(pageLoads).toEqual(1);
  });

  it("should apply a change of the main container to the admin area", async () => {
    await app.editFile("config.ts", '"Hello"', '"Howdy"');

    await expect.poll(() => text("admin-greeting")).toEqual("Howdy, admin!");
    expect(await text("greeting")).toEqual("Howdy, World!");
    expect(pageLoads).toEqual(1);
  });

  it("should put the admin area in its own files in a production build", async () => {
    await app.build();

    const assetsDirectory = path.join(app.directory, "dist/assets");
    const index = await fs.readFile(
      path.join(app.directory, "dist/index.html"),
      "utf8",
    );
    const entryFile = index.match(/assets\/(index-[^"]+\.js)/)![1];
    const chunks = await Promise.all(
      (await fs.readdir(assetsDirectory)).map(async (file) => ({
        file,
        code: await fs.readFile(path.join(assetsDirectory, file), "utf8"),
      })),
    );
    // The text that formatRole returns, which only the admin area contains.
    const withAdminCode = chunks.filter(({ code }) =>
      code.includes("Admin role: "),
    );

    expect(withAdminCode).toHaveLength(1);
    expect(withAdminCode[0].file).not.toEqual(entryFile);
  });
});
