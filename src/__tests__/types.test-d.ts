// Checked by `yarn typecheck`: this file fails to compile when the public
// types stop inferring what the README promises.
import type { ComponentType } from "react";
import { expectTypeOf } from "vitest";
import { Container } from "../core/container";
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

// --- Registration infers the types of the implementation -------------------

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

// --- Mistakes are compile errors -------------------------------------------

// @ts-expect-error a dependency has to be a key of the container
registerFunction("typo", ["fetchUsr"], () => () => {});
// @ts-expect-error the argument has to match the implementation
void fetchUser("42");
registerFunction("undeclared", ["CONFIG"], (dependencies) => {
  // @ts-expect-error only declared dependencies are provided
  return () => dependencies.fetchUser;
});

// --- Overrides are checked against the declared dependencies ---------------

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

// --- What the generated container extracts from the items ------------------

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
