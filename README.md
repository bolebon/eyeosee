# 👁️ EyeOSee

Simplify dependency injection in React with ease and type safety.

## 📚 Table of Contents

1. [✨ Why EyeOSee?](#-why-eyeosee)
2. [🚀 Features](#-features)
3. [📦 Installation](#-installation)
4. [🏁 Getting Started](#-getting-started)
5. [⚙️ Core Concepts](#%EF%B8%8F-core-concepts)
6. [🧪 Testing](#-testing)
7. [🛠️ Tooling](#%EF%B8%8F-tooling)
8. [📌 Good to Know](#-good-to-know)
9. [⬆️ Migrating from 1.x](#%EF%B8%8F-migrating-from-1x)
10. [🙌 Contributing](#-contributing)
11. [📄 License](#-license)

## ✨ Why EyeOSee?

In a React app, components import hooks, hooks import helpers, and helpers import configuration. Each import ties one file to one implementation, so testing a component means mocking modules three levels down.

**EyeOSee** replaces those imports with injected dependencies. Each component, hook, function and config is registered under a name and declares the names it depends on. At runtime it receives the registered implementations. In a test, you hand it the ones you want.

## 🚀 Features

- 🛠 **Dependency injection for React** – components, hooks, functions and configuration.
- 🔒 **Types are inferred** – arguments, return types and props come from your implementation. A mistyped dependency name is a compile error.
- 🧪 **Tests without module mocks** – replace any dependency with `withDeps`.
- ♻️ **Hot reload** – with the Vite plugin, a change applies without reloading the page.
- 🧭 **Editor support** – "go to definition" on a dependency opens its implementation, and the React hooks lint rules keep working.

## 📦 Installation

```bash
npm install eyeosee
# or
yarn add eyeosee
```

EyeOSee requires React 18 or 19.

## 🏁 Getting Started

This walkthrough builds a **User Profile** feature from four pieces:

1. **`CONFIG`** – an object holding the configuration.
2. **`fetchUser`** – a function that calls the API.
3. **`useUser`** – a hook that loads a user.
4. **`UserProfile`** – a component that displays it.

### 1️⃣ Generate the container

The container is a generated file, `src/eyeosee-container.gen.ts`. It lists every registered item with its type, and exports the functions you register items with.

**With the Vite plugin**, the container is kept up to date while the dev server runs:

```typescript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { eyeoseeVitePlugin } from "eyeosee/bundler";

export default defineConfig({
  plugins: [
    react(),
    eyeoseeVitePlugin({
      // Source files to generate the container from
      includes: ["src/**/*.ts", "src/**/*.tsx"],
    }),
  ],
});
```

**With the Webpack plugin:**

```javascript
const path = require("path");
const { eyeoseeWebpackPlugin } = require("eyeosee/bundler");

module.exports = {
  entry: "./src/index.jsx",
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "bundle.js",
  },
  plugins: [
    new eyeoseeWebpackPlugin({
      includes: ["src/**/*.ts", "src/**/*.tsx"],
    }),
  ],
};
```

⚠️ _Webpack requires restarting the dev server when adding new files._

**With the command line:**

```bash
npx eyeosee-generator generate
```

Commit the container with your code: editors and `tsc` then work right after a clone. Add this to your CI to make sure it is never stale:

```bash
npx eyeosee-generator generate --check
```

### 2️⃣ Register the configuration

```typescript
// src/config.ts
import { registerConfig } from "./eyeosee-container.gen";

export const config = registerConfig("CONFIG", {
  API_BASE_URL: "https://my-api.com",
});
```

### 3️⃣ Register a function

Every other item is registered with a name, the names of its dependencies, and a **factory**: a function that receives the dependencies and returns the implementation.

```typescript
// src/fetchUser.ts
import { registerFunction } from "./eyeosee-container.gen";

export type User = {
  id: number;
  name: string;
  avatarUrl: string;
};

export const fetchUser = registerFunction(
  "fetchUser",
  ["CONFIG"], // 💉 the dependencies, by name
  ({ CONFIG }) =>
    async (id: number): Promise<User> => {
      const response = await fetch(`${CONFIG.API_BASE_URL}/users/${id}`);
      return response.json();
    },
);
```

`fetchUser` is a plain function: `(id: number) => Promise<User>`. Its type comes from the implementation, and `CONFIG` is typed from its registration.

### 4️⃣ Register a hook

```typescript
// src/useUser.ts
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

`useUser` does not import `fetchUser`: it only imports its type. The implementation arrives through the factory.

### 5️⃣ Register a component

```tsx
// src/UserProfile.tsx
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

### 6️⃣ Render the application

```tsx
// src/main.tsx
import React from "react";
import ReactDOM from "react-dom/client";
import { ContainerInitializer } from "./eyeosee-container.gen";
import { UserProfile } from "./UserProfile";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {/* Loads the registered modules, then renders its children */}
    <ContainerInitializer fallback={<p>Loading container...</p>}>
      <UserProfile id={42} />
    </ContainerInitializer>
  </React.StrictMode>,
);
```

## ⚙️ Core Concepts

### 🗂️ The container

The generated file exports:

- **`container`** – the instance that holds the registered items.
- **`ContainerDependencies`** – a type that maps each registered name to the type of its item.
- **`registerConfig`**, **`registerFunction`**, **`registerHook`**, **`registerComponent`** – the registration functions.
- **`initContainer`** – an asynchronous function that loads every registered module.
- **`ContainerInitializer`** – a component that calls `initContainer` and renders its children once it is done.

### 📝 Registration

| Function            | Registers           | Signature                                       |
| ------------------- | ------------------- | ----------------------------------------------- |
| `registerConfig`    | A plain object      | `registerConfig(name, value)`                   |
| `registerFunction`  | A function          | `registerFunction(name, dependencies, factory)` |
| `registerHook`      | A React hook        | `registerHook(name, dependencies, factory)`     |
| `registerComponent` | A React component   | `registerComponent(name, dependencies, factory)` |

A few rules:

- **Names are unique.** The generator reports an error when two items share a name.
- **The order of registration is free.** A factory runs the first time its item is used, not when it is registered.
- **Destructure the dependencies and name the implementation**, as in the examples above. Development tools then show real names, and the React hooks lint rules apply (see [ESLint](#-eslint)).
- **Registered items are regular values.** `fetchUser(42)`, `useUser(42)` and `<UserProfile id={42} />` work anywhere, including outside of other registered items.

### 🔁 Replacing dependencies

Every function, hook and component has a `withDeps` method. It creates the item again with the dependencies you give it. The others still come from the container.

```typescript
const fetchTestUser = fetchUser.withDeps({
  CONFIG: { API_BASE_URL: "https://my-api.test" },
});

await fetchTestUser(42);
```

The overrides are type-checked against the dependencies the item declared.

`withDeps` returns a new item on every call. Call it once, outside of the render of a component.

### ⚡ Initialization errors

If the container fails to initialize (for example, a module fails to load), `ContainerInitializer` rethrows the error while rendering, so the nearest [error boundary](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary) can display it. Pass an `onError` callback to be notified as well:

```tsx
<ContainerInitializer
  fallback={<p>Loading container...</p>}
  onError={(error) => console.error("Container failed to initialize", error)}
>
  <App />
</ContainerInitializer>
```

## 🧪 Testing

A test replaces the dependencies of the unit it checks with `withDeps`. There is no module to mock, and a unit whose dependencies are all replaced does not need the container to be initialized.

### 1️⃣ Testing a function

```typescript
import { expect, test, vi } from "vitest";
import { fetchUser } from "./fetchUser";

const john = {
  id: 42,
  name: "John Smith",
  avatarUrl: "https://cdn.acme.com/users/42.png",
};

test("fetchUser fetches the user from the configured API", async () => {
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

### 2️⃣ Testing a hook

```typescript
import { expect, test } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useUser } from "./useUser";

test("useUser loads the user", async () => {
  const useTestUser = useUser.withDeps({
    // The mock is typed: `id` is a number and a `User` must be returned.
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

### 3️⃣ Testing a component

```tsx
import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { UserProfile } from "./UserProfile";

test("UserProfile displays a loading state", () => {
  const TestUserProfile = UserProfile.withDeps({
    useUser: () => ({ isLoading: true }),
  });

  render(<TestUserProfile id={42} />);

  expect(screen.getByText("Loading...")).toBeInTheDocument();
});

test("UserProfile displays the user", () => {
  const TestUserProfile = UserProfile.withDeps({
    useUser: () => ({ isLoading: false, user: john }),
  });

  render(<TestUserProfile id={42} />);

  expect(screen.getByTestId("name")).toHaveTextContent("John Smith");
});
```

### 🔒 Isolated tests

By default, a dependency that is not replaced comes from the container: the real implementation if the container was initialized, an error on first use otherwise.

Wrap the overrides in `isolated()` to make sure a unit test never reaches a real implementation. Any dependency that is used without being listed then throws an error that names it:

```tsx
import { isolated } from "eyeosee/testing";

const TestUserProfile = UserProfile.withDeps(
  isolated({
    useUser: () => ({ isLoading: false, user: john }),
  }),
);
```

### 🧩 Integration tests

To test several items together with their real dependencies, initialize the container first:

```typescript
import { beforeAll } from "vitest";
import { initContainer } from "./eyeosee-container.gen";

beforeAll(initContainer);
```

## 🛠️ Tooling

### ⌨️ Command line

```bash
npx eyeosee-generator generate [options]
```

| Option              | Default                                 | Description                                                    |
| ------------------- | --------------------------------------- | -------------------------------------------------------------- |
| `--includedFiles`   | `./src/**/*.ts` `./src/**/*.tsx`        | Glob patterns of the files to create the container from        |
| `--excludedFiles`   | `./src/**/*.d.ts`                       | Glob patterns of the files to leave out                        |
| `--containerPath`   | `./src/eyeosee-container.gen.ts`        | Path of the container file to generate                         |
| `--tsConfigPath`    | `./tsconfig.json`                       | Path of the TypeScript configuration of the project            |
| `--importExtension` | none                                    | Extension added to the imports of the container, such as `.js` |
| `--check`           | `false`                                 | Fail if the container is out of date, without writing it       |
| `--watch`           | `false`                                 | Generate again when a source file changes                      |

The command exits with a non-zero code when a name is registered twice, and with `--check` when the container is out of date.

Use `--importExtension .js` in projects that set `moduleResolution` to `node16` or `nodenext`.

### 🔌 Bundler plugins

`eyeoseeVitePlugin` and `eyeoseeWebpackPlugin` take the same options:

| Option            | Default                              | Description                                             |
| ----------------- | ------------------------------------ | ------------------------------------------------------- |
| `includes`        | `["./src/**/*.ts", "./src/**/*.tsx"]` | Glob patterns of the files to create the container from |
| `excludes`        | `["./src/**/*.d.ts"]`                | Glob patterns of the files to leave out                 |
| `containerPath`   | `"./src/eyeosee-container.gen.ts"`   | Path of the container file to generate                  |
| `tsConfigPath`    | `"./tsconfig.json"`                  | Path of the TypeScript configuration of the project     |
| `importExtension` | none                                 | Extension added to the imports of the container         |
| `name`            | `"Main"`                             | Name shown in the logs of the plugin                    |

### ♻️ Hot reload

With the Vite plugin, saving a registered module applies the change without reloading the page:

- **A component** is replaced where it is rendered. Its own state is reset; its parents keep theirs.
- **A hook, a function or a config** is replaced too. The components that run it are mounted again, so that their effects and memoized values use the new code. The rest of the page keeps its state.

Adding, removing or renaming a registered item changes the container itself, and Vite may reload the page.

A module that exports something else besides registered items follows the usual rules of Vite for the modules that import it.

### 🧹 ESLint

The [React hooks rules](https://react.dev/reference/rules/rules-of-hooks) recognize hooks and components by their names. They work with EyeOSee when you follow the style of this guide:

- destructure the dependencies: `({ useUser }) => ...`, so that an injected hook is called by its name;
- name the implementation: `function UserProfile() { ... }`, `function useUser() { ... }`.

Dependencies are not reactive values: they do not belong in the dependency list of `useEffect`, `useMemo` or `useCallback`, and `react-hooks/exhaustive-deps` does not ask for them.

### 🧭 Editor navigation

The container types each dependency from the module that registers it. In an editor, "go to definition" on an injected dependency offers its implementation, and its documentation comment shows on hover.

The names passed as strings (`"fetchUser"` in the registration and in the dependency lists) are checked by TypeScript, but renaming an item means changing them by hand.

## 📌 Good to Know

- **Circular dependencies work at runtime**, but TypeScript cannot infer the types of two items from each other. The generator prints a warning that names the cycle. If TypeScript reports an item as implicitly `any`, annotate the return type of one of the implementations.
- **Using a dependency that is not registered throws** an error that names the item and the dependency. Reading it without using it is allowed, so a factory can destructure all its dependencies even when a test only provides some of them.
- **A registered name always refers to its latest registration.** This is what makes hot reload work, and it is why two items cannot share a name.
- **The Webpack plugin only generates the container.** It does not hot-reload registered modules.

## ⬆️ Migrating from 1.x

Version 2 changes how items are registered and how their dependencies are replaced.

**Registration** takes a factory instead of a curried call with type arguments. The types are inferred:

```typescript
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

**Components** no longer receive a `__deps` prop:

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

**Overrides** go through `withDeps`. The trailing argument of functions and hooks and the `__deps` prop of components are gone:

| 1.x                                              | 2.x                                                    |
| ------------------------------------------------ | ------------------------------------------------------ |
| `fetchUser(42, { CONFIG })`                      | `fetchUser.withDeps({ CONFIG })(42)`                   |
| `useUser(42, { fetchUser })`                     | `useUser.withDeps({ fetchUser })(42)`                  |
| `<UserProfile id={42} __deps={{ useUser }} />`   | `const Test = UserProfile.withDeps({ useUser })`, then `<Test id={42} />` |

**Other changes:**

- Dependencies captured by a factory are constants. Remove `deps` from the dependency lists of `useEffect`, `useMemo` and `useCallback`.
- Using a dependency that is not registered throws a descriptive error. In 1.x it was `undefined`.
- The generator fails when a name is registered twice. In 1.x the last registration won silently.
- The exported types are fewer. `ContainerItem` replaces `FunctionContainerItem`, `HookContainerItem` and `ComponentContainerItem`, and `DependencyList` and `DependencySet` are removed.
- Generate the container again after upgrading: `npx eyeosee-generator generate`.

## 🙌 Contributing

Contributions are welcome! Feel free to open issues or submit pull requests.

```bash
yarn install       # install the dependencies
yarn example       # run the example app against the sources of the library
yarn test          # run the unit tests and the type tests in watch mode
yarn test:e2e      # run the browser tests (first run: npx playwright install chromium)
yarn lint          # lint the code
yarn typecheck     # type-check the library, its tests and the example
yarn format        # format the code with Prettier
yarn build         # type-check and build the package
yarn check:package # check the entry points and the types of the built package
```

The example app in `examples/basic` imports the library from `src`, so it is the quickest way to try a change.

Type inference is tested automatically, in three places:

- `src/__tests__/types.test-d.ts` asserts on types with `expectTypeOf`. Vitest runs it through the type checker.
- `src/__tests__/inference.test.ts` generates the container of a fixture application, then reads the types and the compile errors that TypeScript reports for it.
- `examples/basic/types.typecheck.ts` is compiled against the sources by `yarn typecheck`, and against the built declarations by `yarn check:package`. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): releases and the changelog are generated from them.

## 📄 License

MIT License. Use it freely and responsibly.

---

Happy Coding! 💙
