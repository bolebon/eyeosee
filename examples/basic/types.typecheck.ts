// Checked by `yarn typecheck` against the sources of the library, and by
// `yarn check:package` against its built declarations. It fails to compile
// when the items registered through a generated container lose their types.
import type { ComponentType } from "react";
import { expectTypeOf } from "vitest";
import { App } from "./src/App";
import { config } from "./src/config";
import type { ContainerDependencies } from "./src/eyeosee-container.gen";
import { container } from "./src/eyeosee-container.gen";
import { formatGreeting } from "./src/formatGreeting";
import { Greeting } from "./src/Greeting";
import { useGreeting } from "./src/useGreeting";
import type { ContainerDependencies as AdminDependencies } from "./src/admin/admin-container.gen";
import { AdminPanel } from "./src/admin/AdminPanel";

// The generated container lists every item with the type of its implementation.
expectTypeOf<keyof ContainerDependencies>().toEqualTypeOf<
  "App" | "Greeting" | "CONFIG" | "formatGreeting" | "useGreeting"
>();
expectTypeOf<ContainerDependencies["App"]>().toEqualTypeOf<ComponentType<{}>>();
expectTypeOf<ContainerDependencies["Greeting"]>().toEqualTypeOf<
  ComponentType<{ name: string }>
>();
expectTypeOf<ContainerDependencies["CONFIG"]>().toEqualTypeOf<{
  GREETING: string;
}>();
expectTypeOf<ContainerDependencies["formatGreeting"]>().toEqualTypeOf<
  (name: string) => string
>();
expectTypeOf<ContainerDependencies["useGreeting"]>().toEqualTypeOf<
  (name: string) => string
>();

// The admin area has its own container, with its own items only.
expectTypeOf<keyof AdminDependencies>().toEqualTypeOf<
  "AdminPanel" | "formatRole"
>();
expectTypeOf<AdminDependencies["formatRole"]>().toEqualTypeOf<
  (role: string) => string
>();
expectTypeOf(AdminPanel).not.toBeAny();
// @ts-expect-error an item of the main container is not a dependency here
AdminPanel.withDeps({ formatGreeting: () => "" });

// The registered items are typed from their implementation, never as `any`.
expectTypeOf(config).not.toBeAny();
expectTypeOf(config.GREETING).toEqualTypeOf<string>();
expectTypeOf(formatGreeting).not.toBeAny();
expectTypeOf(formatGreeting).parameters.toEqualTypeOf<[name: string]>();
expectTypeOf(formatGreeting).returns.toEqualTypeOf<string>();
expectTypeOf(useGreeting).not.toBeAny();
expectTypeOf(useGreeting).parameters.toEqualTypeOf<[name: string]>();
expectTypeOf(useGreeting).returns.toEqualTypeOf<string>();
expectTypeOf(Greeting).not.toBeAny();
expectTypeOf(App).not.toBeAny();
expectTypeOf(container.get("formatGreeting")).toEqualTypeOf<
  ((name: string) => string) | undefined
>();

// Overrides are typed by the dependencies they replace.
expectTypeOf(
  Greeting.withDeps({
    useGreeting: (name) => {
      expectTypeOf(name).toEqualTypeOf<string>();
      return name;
    },
  }),
).toEqualTypeOf<ComponentType<{ name: string }>>();

// Mistakes are compile errors.
// @ts-expect-error the argument has to be a string
formatGreeting(42);
// @ts-expect-error the override has to return a string
Greeting.withDeps({ useGreeting: () => 42 });
// @ts-expect-error only the dependencies of the item can be replaced
Greeting.withDeps({ formatGreeting: () => "" });
// @ts-expect-error the name has to be registered
container.get("unknown");
