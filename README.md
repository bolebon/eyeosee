# EyeOSee

Dependency injection for React, with types inferred from your code.

In most React apps, a component imports its hooks, the hooks import their helpers, and the helpers import the configuration. That makes each piece hard to test on its own: to render one component you end up mocking modules several imports away.

With EyeOSee, each piece declares what it needs by name instead of importing it. The app wires the real implementations together, and a test swaps in whatever it wants:

```tsx
// UserProfile.tsx
export const UserProfile = registerComponent(
  "UserProfile",
  ["useUser"],
  ({ useUser }) =>
    function UserProfile({ id }: { id: number }) {
      const { user } = useUser(id);
      return <span>{user?.name ?? "Loading..."}</span>;
    },
);

// UserProfile.test.tsx
const TestUserProfile = UserProfile.withDeps({
  useUser: () => ({ isLoading: false, user: { id: 42, name: "John" } }),
});

render(<TestUserProfile id={42} />);
```

Nothing here is typed by hand. `useUser` gets its type from the hook registered under that name, and the mock passed to `withDeps` is checked against it.

## Contents

- [Installation](#installation)
- [Setup](#setup)
- [Registering things](#registering-things)
- [Testing](#testing)
- [How it works](#how-it-works)
- [Command line](#command-line)
- [Bundler plugins](#bundler-plugins)
- [Hot reload](#hot-reload)
- [ESLint](#eslint)
- [Caveats](#caveats)
- [Migrating from 1.x](#migrating-from-1x)
- [Contributing](#contributing)
- [License](#license)

## Installation

```bash
npm install eyeosee
```

EyeOSee works with React 18 and 19, and expects a TypeScript project.

## Setup

EyeOSee generates one file, `src/eyeosee-container.gen.ts`, which this guide calls the container. It knows every registered item and its type, and it exports the functions you register items with. You never edit it.

### With Vite

Add the plugin, and the container stays up to date while the dev server runs:

```ts
// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { eyeoseeVitePlugin } from "eyeosee/bundler";

export default defineConfig({
  plugins: [
    react(),
    eyeoseeVitePlugin({
      includes: ["src/**/*.ts", "src/**/*.tsx"],
    }),
  ],
});
```

### With Webpack

```js
// webpack.config.js
const { eyeoseeWebpackPlugin } = require("eyeosee/bundler");

module.exports = {
  // ...
  plugins: [
    new eyeoseeWebpackPlugin({
      includes: ["src/**/*.ts", "src/**/*.tsx"],
    }),
  ],
};
```

The Webpack plugin needs a restart of the dev server to pick up new files.

### Without a bundler plugin

Run the generator yourself, once or in watch mode:

```bash
npx eyeosee-generator generate
npx eyeosee-generator generate --watch
```

### Commit the container

We recommend committing the generated file. Your editor and `tsc` then work straight after a clone, with no extra step. To make sure it never goes stale, add this to your CI:

```bash
npx eyeosee-generator generate --check
```

It fails if the file on disk differs from what the generator would write.

### Render inside `ContainerInitializer`

The container loads the registered modules asynchronously. Wrap your app in `ContainerInitializer`, which shows a fallback until they are ready:

```tsx
// main.tsx
import { createRoot } from "react-dom/client";
import { ContainerInitializer } from "./eyeosee-container.gen";
import { UserProfile } from "./UserProfile";

createRoot(document.getElementById("root")!).render(
  <ContainerInitializer fallback={<p>Loading...</p>}>
    <UserProfile id={42} />
  </ContainerInitializer>,
);
```

If a module fails to load, `ContainerInitializer` throws the error while rendering, so an [error boundary](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary) above it can show something useful. You can also pass an `onError` callback, for logging.

## Registering things

There are four kinds of items: configs, functions, hooks and components. The examples below build a small feature that loads a user and displays it.

### A config

A config is a plain object.

```ts
// config.ts
import { registerConfig } from "./eyeosee-container.gen";

export const config = registerConfig("CONFIG", {
  API_BASE_URL: "https://my-api.com",
});
```

### A function

Everything else is registered with three arguments: a name, the names of its dependencies, and a factory. The factory receives the dependencies and returns the actual implementation.

```ts
// fetchUser.ts
import { registerFunction } from "./eyeosee-container.gen";

export type User = {
  id: number;
  name: string;
  avatarUrl: string;
};

export const fetchUser = registerFunction(
  "fetchUser",
  ["CONFIG"],
  ({ CONFIG }) =>
    async (id: number): Promise<User> => {
      const response = await fetch(`${CONFIG.API_BASE_URL}/users/${id}`);
      return response.json();
    },
);
```

What you get back is the function itself. `fetchUser` has the type `(id: number) => Promise<User>`, and you call it like any other function.

### A hook

```ts
// useUser.ts
import { useEffect, useState } from "react";
import { registerHook } from "./eyeosee-container.gen";
import type { User } from "./fetchUser";

export type UserState = {
  user?: User;
  isLoading: boolean;
};

export const useUser = registerHook(
  "useUser",
  ["fetchUser"],
  ({ fetchUser }) =>
    function useUser(id: number): UserState {
      const [state, setState] = useState<UserState>({ isLoading: true });

      useEffect(() => {
        setState({ isLoading: true });
        fetchUser(id).then((user) => setState({ user, isLoading: false }));
      }, [id]);

      return state;
    },
);
```

Notice that this file imports a type from `fetchUser.ts`, but not the function. The function arrives through the factory.

### A component

```tsx
// UserProfile.tsx
import { registerComponent } from "./eyeosee-container.gen";

type UserProfileProps = {
  id: number;
};

export const UserProfile = registerComponent(
  "UserProfile",
  ["useUser"],
  ({ useUser }) =>
    function UserProfile({ id }: UserProfileProps) {
      const { user, isLoading } = useUser(id);

      if (isLoading || !user) {
        return <span>Loading...</span>;
      }

      return (
        <div>
          <img data-testid="avatar" src={user.avatarUrl} alt={user.name} />
          <span data-testid="name">{user.name}</span>
        </div>
      );
    },
);
```

### Two habits worth keeping

Destructure the dependencies in the factory's parameters, and give the implementation a name (`function useUser`, `function UserProfile`), as in the examples above. React DevTools and stack traces then show real names, and the [hooks lint rules](#eslint) keep working.

## Testing

Every function, hook and component has a `withDeps` method. It builds the same item with some of its dependencies replaced.

### A function

```ts
import { expect, test, vi } from "vitest";
import { fetchUser } from "./fetchUser";

const john = {
  id: 42,
  name: "John Smith",
  avatarUrl: "https://cdn.acme.com/users/42.png",
};

test("fetchUser calls the configured API", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json(john));
  const fetchTestUser = fetchUser.withDeps({
    CONFIG: { API_BASE_URL: "https://my-api.test" },
  });

  expect(await fetchTestUser(42)).toEqual(john);
  expect(fetchMock).toHaveBeenCalledWith("https://my-api.test/users/42");
});
```

### A hook

```ts
import { expect, test } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useUser } from "./useUser";

test("useUser loads the user", async () => {
  const useTestUser = useUser.withDeps({
    fetchUser: async (id) => {
      expect(id).toEqual(42);
      return john;
    },
  });

  const { result } = renderHook(() => useTestUser(42));

  expect(result.current).toEqual({ isLoading: true });
  await waitFor(() => {
    expect(result.current).toEqual({ isLoading: false, user: john });
  });
});
```

The mock is type-checked. Here `id` is a `number` without any annotation, and returning something that is not a `User` would not compile.

### A component

```tsx
import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { UserProfile } from "./UserProfile";

test("UserProfile shows a loading state", () => {
  const TestUserProfile = UserProfile.withDeps({
    useUser: () => ({ isLoading: true }),
  });

  render(<TestUserProfile id={42} />);

  expect(screen.getByText("Loading...")).toBeInTheDocument();
});

test("UserProfile shows the user", () => {
  const TestUserProfile = UserProfile.withDeps({
    useUser: () => ({ isLoading: false, user: john }),
  });

  render(<TestUserProfile id={42} />);

  expect(screen.getByTestId("name")).toHaveTextContent("John Smith");
});
```

`withDeps` builds a new item each time it is called, so call it once per test rather than inside a component's render.

### What about the dependencies you don't replace?

They come from the container. If the container has been initialized, that means the real implementation. If it has not, the dependency throws when it is used, with a message that says which one is missing.

A unit test that replaces everything its subject actually uses therefore needs no setup at all. If you want a guarantee that nothing real is reached, wrap the replacements in `isolated()`:

```tsx
import { isolated } from "eyeosee/testing";

const TestUserProfile = UserProfile.withDeps(
  isolated({
    useUser: () => ({ isLoading: false, user: john }),
  }),
);
```

With `isolated()`, any dependency you did not list throws when it is used, even if the container is initialized.

### Testing several pieces together

For an integration test, load the real implementations first:

```ts
import { beforeAll } from "vitest";
import { initContainer } from "./eyeosee-container.gen";

beforeAll(initContainer);
```

## How it works

The generator reads your source files and looks for exports created by one of the `register` functions. For each one it records the name it was registered under and the module it lives in. Then it writes the container: a `ContainerDependencies` type that maps every name to the type of its item, the `register` functions bound to that type, and an `initContainer` function that imports all those modules.

That type is where the inference comes from. When you write `["useUser"]`, TypeScript looks up `useUser` in `ContainerDependencies` and types the factory's parameter accordingly. A name that does not exist is a compile error, with a suggestion if you made a typo.

A few things follow from this design:

- **Names are unique.** The generator refuses to write a container in which two items share a name, and tells you where both are.
- **Registration order does not matter.** A factory runs the first time its item is used, not when the module is loaded.
- **Registered items are ordinary values.** You can call `fetchUser(42)` or render `<UserProfile id={42} />` from anywhere, including code that knows nothing about EyeOSee.
- **Your editor follows the types to the source.** "Go to definition" on an injected dependency offers its implementation, and its doc comment shows on hover.

## Command line

```bash
npx eyeosee-generator generate [options]
```

| Option              | Default                          | Description                                                |
| ------------------- | -------------------------------- | ---------------------------------------------------------- |
| `--includedFiles`   | `./src/**/*.ts` `./src/**/*.tsx` | Files to look for registered items in                      |
| `--excludedFiles`   | `./src/**/*.d.ts`                | Files to skip                                              |
| `--containerPath`   | `./src/eyeosee-container.gen.ts` | Where to write the container                               |
| `--tsConfigPath`    | `./tsconfig.json`                | The TypeScript configuration of your project               |
| `--importExtension` | none                             | Extension to add to the container's imports, such as `.js` |
| `--check`           | off                              | Fail if the container is out of date, without writing it   |
| `--watch`           | off                              | Keep running and regenerate when a source file changes     |

The command exits with an error when two items share a name, and with `--check` when the container is out of date.

If your project sets `moduleResolution` to `node16` or `nodenext`, pass `--importExtension .js`.

## Bundler plugins

`eyeoseeVitePlugin` and `eyeoseeWebpackPlugin` accept the same options, all optional:

| Option            | Default                               | Description                                  |
| ----------------- | ------------------------------------- | -------------------------------------------- |
| `includes`        | `["./src/**/*.ts", "./src/**/*.tsx"]` | Files to look for registered items in        |
| `excludes`        | `["./src/**/*.d.ts"]`                 | Files to skip                                |
| `containerPath`   | `"./src/eyeosee-container.gen.ts"`    | Where to write the container                 |
| `tsConfigPath`    | `"./tsconfig.json"`                   | The TypeScript configuration of your project |
| `importExtension` | none                                  | Extension to add to the container's imports  |
| `name`            | `"Main"`                              | A label for the plugin's log messages        |

## Hot reload

With the Vite plugin, saving a file applies the change without reloading the page.

When you edit a component, it is replaced in place. It loses its own state, but its parents keep theirs.

When you edit a hook, a function or a config, the components that run it are mounted again. This is on purpose: their effects and memoized values may have captured the old code. The rest of the page keeps its state.

Two cases behave differently. Adding, removing or renaming an item changes the container itself, and Vite may reload the page. And a file that exports something besides registered items is handled by Vite's usual rules for the modules that import it.

The Webpack plugin only generates the container. It does not hot-reload registered modules.

## ESLint

The [React hooks rules](https://react.dev/reference/rules/rules-of-hooks) identify hooks and components by name, which is why the two habits above matter. With destructured dependencies and named implementations, `react-hooks/rules-of-hooks` catches an injected hook that is called conditionally, just as it would for an imported one.

Injected dependencies are not reactive values. They are fixed for the lifetime of the implementation, so they do not belong in the dependency arrays of `useEffect`, `useMemo` or `useCallback`, and `react-hooks/exhaustive-deps` will not ask for them.

## Caveats

**Circular dependencies.** Two items can depend on each other at runtime, but TypeScript cannot infer each one's type from the other. The generator warns you and names the cycle. If TypeScript then reports an item as implicitly `any`, annotate the return type of one of the implementations.

**Renaming.** The names you pass as strings are checked by TypeScript, but an editor's "rename symbol" does not update them. Renaming an item means changing its registration and the dependency lists that mention it.

## Migrating from 1.x

Version 2 changes how items are registered and how their dependencies are replaced. After upgrading, regenerate the container with `npx eyeosee-generator generate`.

### Registration

The curried call with explicit type arguments becomes a single call with a factory. You no longer write the argument and return types:

```ts
// 1.x
export const fetchUser = registerFunction("fetchUser", ["CONFIG"])<
  [id: number],
  Promise<User>
>(async (id, deps) => {
  return fetch(`${deps.CONFIG.API_BASE_URL}/users/${id}`).then((r) => r.json());
});

// 2.x
export const fetchUser = registerFunction(
  "fetchUser",
  ["CONFIG"],
  ({ CONFIG }) =>
    async (id: number): Promise<User> =>
      fetch(`${CONFIG.API_BASE_URL}/users/${id}`).then((r) => r.json()),
);
```

Components no longer receive a `__deps` prop:

```tsx
// 1.x
export const UserProfile = registerComponent("UserProfile", ["useUser"])<Props>(
  ({ id, __deps }) => {
    const { user } = __deps.useUser(id);
    // ...
  },
);

// 2.x
export const UserProfile = registerComponent(
  "UserProfile",
  ["useUser"],
  ({ useUser }) =>
    function UserProfile({ id }: Props) {
      const { user } = useUser(id);
      // ...
    },
);
```

### Replacing dependencies

The trailing argument on functions and hooks and the `__deps` prop on components are gone. Use `withDeps`:

| 1.x                                            | 2.x                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------- |
| `fetchUser(42, { CONFIG })`                    | `fetchUser.withDeps({ CONFIG })(42)`                                      |
| `useUser(42, { fetchUser })`                   | `useUser.withDeps({ fetchUser })(42)`                                     |
| `<UserProfile id={42} __deps={{ useUser }} />` | `const Test = UserProfile.withDeps({ useUser })`, then `<Test id={42} />` |

### Smaller changes

- Remove `deps` from the dependency arrays of your hooks. Dependencies are now captured once by the factory.
- Using a dependency that is not registered throws an error that names it. In 1.x it was silently `undefined`.
- The generator fails when a name is registered twice. In 1.x the last registration won.
- There are fewer exported types. `ContainerItem` replaces `FunctionContainerItem`, `HookContainerItem` and `ComponentContainerItem`. `DependencyList` and `DependencySet` are gone.

## Contributing

Issues and pull requests are welcome.

```bash
yarn install       # install the dependencies
yarn example       # run the example app against the library's sources
yarn test          # unit tests and type tests, in watch mode
yarn test:e2e      # browser tests (run `npx playwright install chromium` once first)
yarn lint          # ESLint
yarn typecheck     # type-check the library, its tests and the example
yarn format        # Prettier
yarn build         # type-check and build the package
yarn check:package # check the built package: entry points and types
```

The example app in `examples/basic` imports the library straight from `src`, so it is the quickest way to try a change.

Type inference is part of the library's contract, so it is tested in three places:

- `src/__tests__/types.test-d.ts` holds type assertions written with `expectTypeOf`. Vitest runs them through the type checker.
- `src/__tests__/inference.test.ts` generates the container of a fixture app, then checks the types and the compile errors that TypeScript reports for it.
- `examples/basic/types.typecheck.ts` is compiled against the sources by `yarn typecheck`, and against the built declarations by `yarn check:package`.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/). Releases and the changelog are generated from them.

## License

MIT
