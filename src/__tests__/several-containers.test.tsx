import React from "react";
import fs from "fs/promises";
import path from "path";
import { render, screen, waitFor } from "@testing-library/react";
import { ContainerGenerator } from "../generator/container-generator";
import {
  copyFixtureProject,
  EYEOSEE_MODULE_NAME,
  FixtureProject,
  TS_CONFIG_PATH,
} from "./helpers/fixture-project";

const toPOSIXPath = (file: string) => file.split(path.sep).join("/");

// An application can have several containers, each generated from its own
// set of files. Here the fixture application gets an "admin" folder with a
// container of its own, next to its main container.
// Each generation type-checks the fixture project, which takes seconds.
describe("Several containers", { timeout: 60_000 }, () => {
  let project: FixtureProject;
  let adminDirectory: string;
  let adminContainerPath: string;

  const createMainGenerator = ({ excludeAdmin = true } = {}) => {
    const directory = toPOSIXPath(project.directory);

    return new ContainerGenerator(
      [`${directory}/**/*.ts`, `${directory}/**/*.tsx`],
      excludeAdmin ? [`${directory}/admin/**`] : [],
      TS_CONFIG_PATH,
      project.containerPath,
    );
  };

  const createAdminGenerator = () => {
    const directory = toPOSIXPath(adminDirectory);

    return new ContainerGenerator(
      [`${directory}/**/*.ts`, `${directory}/**/*.tsx`],
      [],
      TS_CONFIG_PATH,
      adminContainerPath,
    );
  };

  // The admin folder is one level below the files of the main container.
  const ADMIN_EYEOSEE_MODULE_NAME = `../${EYEOSEE_MODULE_NAME}`;

  const names = (result: { items: { dependencyName: string }[] }) =>
    result.items.map((item) => item.dependencyName);

  beforeEach(async () => {
    project = await copyFixtureProject();
    adminDirectory = path.resolve(project.directory, "admin");
    adminContainerPath = path.resolve(adminDirectory, "admin-container.ts");

    await fs.mkdir(adminDirectory);
    await project.writeFile(
      "admin/formatRole.ts",
      `
        import { registerFunction } from "./admin-container";

        export const formatRole = registerFunction(
          "formatRole",
          [],
          () => (role: string) => \`Role: \${role}\`
        );
      `,
    );
    await project.writeFile(
      "admin/AdminPanel.tsx",
      `
        import React from "react";
        import { registerComponent } from "./admin-container";
        // An item of the main container: imported, not injected.
        import { decorateMessage } from "../decorateMessage";

        export const AdminPanel = registerComponent(
          "AdminPanel",
          ["formatRole"],
          ({ formatRole }) =>
            function AdminPanel() {
              return <p>{decorateMessage(formatRole("owner"))}</p>;
            }
        );
      `,
    );
  });

  afterEach(async () => {
    await project.remove();
  });

  it("should give each container the items of its own files", async () => {
    const main = await createMainGenerator().generate(EYEOSEE_MODULE_NAME);
    const admin = await createAdminGenerator().generate(
      ADMIN_EYEOSEE_MODULE_NAME,
    );

    expect(names(main)).toEqual([
      "MessageDecorator",
      "CONFIG",
      "decorateMessage",
      "useDecoratedMessage",
    ]);
    expect(names(admin)).toEqual(["AdminPanel", "formatRole"]);
    expect(main.diagnostics).toEqual([]);
    expect(admin.diagnostics).toEqual([]);

    const mainContainer = await project.readContainer();
    const adminContainer = await fs.readFile(adminContainerPath, "utf8");
    expect(mainContainer).not.toContain("admin");
    expect(adminContainer).toContain('import("./AdminPanel")');
    expect(adminContainer).toContain('import("./formatRole")');
    expect(adminContainer).not.toContain("decorateMessage");
  });

  it("should take the items of the other container when its files are not excluded", async () => {
    // This is why the files of the containers have to be kept apart: an
    // item is listed by every container whose files include it.
    await createAdminGenerator().generate(ADMIN_EYEOSEE_MODULE_NAME);

    const main = await createMainGenerator({ excludeAdmin: false }).generate(
      EYEOSEE_MODULE_NAME,
    );

    expect(names(main)).toEqual(
      expect.arrayContaining(["AdminPanel", "formatRole"]),
    );
  });

  it("should keep both containers up to date independently", async () => {
    const mainGenerator = createMainGenerator();
    const adminGenerator = createAdminGenerator();
    await mainGenerator.generate(EYEOSEE_MODULE_NAME);
    await adminGenerator.generate(ADMIN_EYEOSEE_MODULE_NAME);

    await project.writeFile(
      "admin/formatDate.ts",
      `
        import { registerFunction } from "./admin-container";

        export const formatDate = registerFunction(
          "formatDate",
          [],
          () => (date: Date) => date.toISOString()
        );
      `,
    );

    const main = await mainGenerator.generate(EYEOSEE_MODULE_NAME, {
      write: false,
    });
    const admin = await adminGenerator.generate(ADMIN_EYEOSEE_MODULE_NAME, {
      write: false,
    });

    expect(main.changed).toBe(false);
    expect(admin.changed).toBe(true);
    expect(names(admin)).toEqual(["AdminPanel", "formatDate", "formatRole"]);
  });

  it("should load the modules of a container when that container is initialized", async () => {
    await createMainGenerator().generate(EYEOSEE_MODULE_NAME);
    await createAdminGenerator().generate(ADMIN_EYEOSEE_MODULE_NAME);

    const main = await import(project.containerPath);
    const admin = await import(adminContainerPath);

    await main.initContainer();

    // Initializing the main container did not load the admin modules.
    expect(main.container.get("decorateMessage")).toBeDefined();
    expect(main.container.get("formatRole")).toBeUndefined();
    expect(admin.container.get("formatRole")).toBeUndefined();

    const { AdminPanel } = await import(
      path.resolve(adminDirectory, "AdminPanel.tsx")
    );
    render(
      <admin.ContainerInitializer fallback={<>Loading admin...</>}>
        <AdminPanel />
      </admin.ContainerInitializer>,
    );

    expect(screen.getByText("Loading admin...")).toBeInTheDocument();
    // AdminPanel uses formatRole from its own container, and decorateMessage
    // from the main one.
    await waitFor(() => {
      expect(screen.getByText("** Role: owner **")).toBeInTheDocument();
    });
    expect(admin.container.get("formatRole")).toBeDefined();
    expect(main.container.get("formatRole")).toBeUndefined();
  });
});
