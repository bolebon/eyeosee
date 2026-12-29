// Type tests: run by `yarn test` through the type checker (see `typecheck` in
// vitest.config.ts). A test fails when the public types stop inferring what
// the README promises, or when a mistake stops being a compile error.
import type { ComponentType } from "react";
import { describe, expectTypeOf, test } from "vitest";
import { Container, ContainerItemType } from "../core/container";
import type { ExtractedContainerItem } from "../core/container";
import {
  registerComponentFactory,
  registerConfigFactory,
  registerFunctionFactory,
  registerHookFactory,
} from "../core/registration-helpers";
import { isolated } from "../testing";

type User = { id: number; name: string };

type Dependencies = {
  CONFIG: { API_BASE_URL: string };
  fetchUser: (id: number) => Promise<User>;
  useUser: (id: number) => { user?: User; isLoading: boolean };
  UserProfile: ComponentType<{ id: number }>;
};

const container = new Container<Dependencies>();
const registerConfig = registerConfigFactory(container);
const registerFunction = registerFunctionFactory(container);
const registerHook = registerHookFactory(container);
const registerComponent = registerComponentFactory(container);

const config = registerConfig("CONFIG", {
  API_BASE_URL: "https://example.test",
});

const fetchUser = registerFunction(
  "fetchUser",
  ["CONFIG"],
  ({ CONFIG }) =>
    async (id: number, verbose?: boolean): Promise<User> => {
      expectTypeOf(CONFIG).toEqualTypeOf<{ API_BASE_URL: string }>();
      return { id, name: verbose ? CONFIG.API_BASE_URL : "" };
    },
);

const useUser = registerHook(
  "useUser",
  ["fetchUser"],
  ({ fetchUser }) =>
    function useUser(id: number) {
      expectTypeOf(fetchUser).toEqualTypeOf<(id: number) => Promise<User>>();
      return { user: undefined as User | undefined, isLoading: id > 0 };
    },
);

const UserProfile = registerComponent(
  "UserProfile",
  ["useUser"],
  ({ useUser }) =>
    function UserProfile({ id }: { id: number }) {
      return useUser(id).isLoading ? null : null;
    },
);

const identity = registerFunction(
  "identity",
  [],
  () =>
    <T>(value: T): T =>
      value,
);

describe("Types", () => {
  test("registration infers the types of the implementation", () => {
    expectTypeOf(fetchUser).parameters.toEqualTypeOf<
      [id: number, verbose?: boolean]
    >();
    expectTypeOf(fetchUser).returns.toEqualTypeOf<Promise<User>>();
    expectTypeOf(useUser).parameters.toEqualTypeOf<[id: number]>();
    expectTypeOf(useUser).returns.toEqualTypeOf<{
      user: User | undefined;
      isLoading: boolean;
    }>();
    expectTypeOf(UserProfile).parameter(0).toEqualTypeOf<{ id: number }>();
    // A generic implementation stays generic.
    expectTypeOf(identity("text")).toEqualTypeOf<string>();
    expectTypeOf(identity(1)).toEqualTypeOf<number>();
  });

  test("mistakes are compile errors", () => {
    // @ts-expect-error a dependency has to be a key of the container
    registerFunction("typo", ["fetchUsr"], () => () => {});
    // @ts-expect-error the argument has to match the implementation
    void fetchUser("42");
    registerFunction("undeclared", ["CONFIG"], (dependencies) => {
      // @ts-expect-error only declared dependencies are provided
      return () => dependencies.fetchUser;
    });
  });

  test("overrides are checked against the declared dependencies", () => {
    expectTypeOf(
      fetchUser.withDeps({ CONFIG: { API_BASE_URL: "https://test" } }),
    ).toEqualTypeOf<(id: number, verbose?: boolean) => Promise<User>>();
    expectTypeOf(UserProfile.withDeps({})).toEqualTypeOf<
      ComponentType<{ id: number }>
    >();
    useUser.withDeps({
      // The mock is typed by the dependency it replaces.
      fetchUser: async (id) => {
        expectTypeOf(id).toEqualTypeOf<number>();
        return { id, name: "Ada" };
      },
    });
    useUser.withDeps(
      isolated({
        fetchUser: async (id: number) => ({ id, name: "Ada" }),
      }),
    );
    // @ts-expect-error the override has to match the type of the dependency
    fetchUser.withDeps({ CONFIG: { API_BASE_URL: 42 } });
    // @ts-expect-error only declared dependencies can be replaced
    fetchUser.withDeps({ useUser: () => ({ isLoading: false }) });
  });

  test("what the generated container extracts from the items", () => {
    expectTypeOf<ExtractedContainerItem<typeof fetchUser>>().toEqualTypeOf<
      (id: number, verbose?: boolean) => Promise<User>
    >();
    expectTypeOf<ExtractedContainerItem<typeof useUser>>().toEqualTypeOf<
      (id: number) => { user: User | undefined; isLoading: boolean }
    >();
    expectTypeOf<ExtractedContainerItem<typeof UserProfile>>().toEqualTypeOf<
      ComponentType<{ id: number }>
    >();
    expectTypeOf<ExtractedContainerItem<typeof config>>().toMatchTypeOf<{
      API_BASE_URL: string;
    }>();
    expectTypeOf(config.API_BASE_URL).toEqualTypeOf<string>();
  });

  test("nothing is typed as `any`", () => {
    expectTypeOf(config).not.toBeAny();
    expectTypeOf(fetchUser).not.toBeAny();
    expectTypeOf(useUser).not.toBeAny();
    expectTypeOf(UserProfile).not.toBeAny();
    expectTypeOf(fetchUser.withDeps({})).not.toBeAny();
    expectTypeOf(useUser(42).user).not.toBeAny();
    expectTypeOf(container.get("fetchUser")).toEqualTypeOf<
      ((id: number) => Promise<User>) | undefined
    >();

    registerFunction("noDependencies", [], (dependencies) => {
      // An item without dependencies receives an empty object, not `any`.
      expectTypeOf(dependencies).toEqualTypeOf<{}>();
      return () => {};
    });
    registerHook("twoDependencies", ["CONFIG", "fetchUser"], (dependencies) => {
      expectTypeOf(dependencies).toEqualTypeOf<
        Pick<Dependencies, "CONFIG" | "fetchUser">
      >();
      return () => {};
    });
  });

  test("each item knows its name and its kind", () => {
    expectTypeOf(config.__containerItemMetadata).toEqualTypeOf<{
      name: "CONFIG";
      type: ContainerItemType.CONFIG;
    }>();
    expectTypeOf(fetchUser.__containerItemMetadata).toEqualTypeOf<{
      name: "fetchUser";
      type: ContainerItemType.FUNCTION;
    }>();
    expectTypeOf(useUser.__containerItemMetadata).toEqualTypeOf<{
      name: "useUser";
      type: ContainerItemType.HOOK;
    }>();
    expectTypeOf(UserProfile.__containerItemMetadata).toEqualTypeOf<{
      name: "UserProfile";
      type: ContainerItemType.COMPONENT;
    }>();
  });

  test("a factory has to return what its kind expects", () => {
    // @ts-expect-error a function factory has to return a function
    registerFunction("notAFunction", [], () => 42);
    // @ts-expect-error a component factory has to return a component
    registerComponent("notAComponent", [], () => "text");
    // @ts-expect-error the dependencies are a list of names
    registerFunction("notAList", "CONFIG", () => () => {});
  });
});
