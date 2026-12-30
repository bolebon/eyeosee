// Named imports only: a default import of React in the published types would
// require `esModuleInterop` in the consuming project.
import { createElement, useSyncExternalStore } from "react";
import type { ComponentType } from "react";

export enum ContainerItemType {
  CONFIG = "CONFIG",
  COMPONENT = "COMPONENT",
  FUNCTION = "FUNCTION",
  HOOK = "HOOK",
}

/**
 * Maps the name of each registered item to its type.
 *
 * `any` is deliberate here, and it does not reach the items: as a constraint
 * it lets TypeScript accept the generated `ContainerDependencies` without
 * computing each of its properties first. With `unknown`, the items and the
 * container would be typed from each other in a circle.
 */
export type ContainerDependencies = { [name: string]: any };

/** What every registered item carries: its name and its kind. */
export type ContainerItemMetadata<
  N extends string,
  T extends ContainerItemType,
> = {
  __containerItemMetadata: {
    type: T;
    name: N;
  };
};

/**
 * A registered function, hook or component.
 *
 * It is its implementation `I`, so it is called or rendered like any other,
 * with one more method to replace some of its dependencies `D`.
 */
export type ContainerItem<
  N extends string,
  T extends ContainerItemType,
  D,
  I,
> = I &
  ContainerItemMetadata<N, T> & {
    /**
     * Creates the item with some of its dependencies replaced. The other
     * dependencies come from the container.
     *
     * It returns a new item on every call: call it once, outside of the
     * render of a component.
     */
    withDeps(overrides: Partial<D>): I;
  };

/** A registered config: the config itself. */
export type ConfigContainerItem<N extends string, C> = C &
  ContainerItemMetadata<N, ContainerItemType.CONFIG>;

/** The type an item has for the items that depend on it. */
export type ExtractedContainerItem<T> =
  T extends ContainerItem<string, ContainerItemType, unknown, infer I>
    ? I
    : T extends ConfigContainerItem<string, infer C>
      ? C
      : never;

// The widest function type: any function is assignable to it.
type AnyFunction = (...args: never[]) => unknown;

/**
 * Marks a set of overrides as complete: dependencies that are not part of it
 * are not read from the container. Set by `isolated()` from `eyeosee/testing`.
 */
const ISOLATED = Symbol.for("eyeosee.isolated");

// How the container sees an item once its public, precise type is set aside.
type Dependencies = { [name: string]: unknown };
type Factory = (dependencies: Dependencies) => unknown;

interface Registration {
  type: ContainerItemType;
  dependencies: readonly string[];
  factory: Factory;
  /** What the factory returned for the dependencies listed in `inputs`. */
  implementation?: unknown;
  inputs?: unknown[];
  /** Changes when the implementation, or a hook or function it calls, does. */
  stamp: number;
  childStamps: number[];
  checkedVersion: number;
  isResolving: boolean;
}

function shallowEqual(a: readonly unknown[], b: readonly unknown[]) {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/**
 * Stands in for a dependency that cannot be provided. Reading it is allowed,
 * so that destructuring every dependency keeps working when only some of them
 * are used. Using it throws an error that says what is missing and why.
 */
function createUnavailableDependency(message: string) {
  const fail = () => {
    throw new Error(message);
  };

  return new Proxy(fail, {
    apply: fail,
    construct: fail,
    get: (_target, property) => {
      // Stay inert for symbols and for `then`, which runtimes read on their
      // own (for instance when a value is awaited or logged).
      if (typeof property === "symbol" || property === "then") {
        return undefined;
      }
      return fail();
    },
  });
}

export class Container<CD extends ContainerDependencies> {
  private _items: { [name: string]: unknown } = {};
  private _registrations: { [name: string]: Registration | undefined } = {};
  private _lastStamp = 0;

  /** Incremented by every registration. */
  private _version = 0;
  /**
   * Incremented when a name is registered again, which is what a bundler
   * does when it hot-reloads a module. Mounted components listen to it.
   */
  private _refreshVersion = 0;
  private _listeners = new Set<() => void>();

  private _subscribe = (listener: () => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  private _getRefreshVersion = () => this._refreshVersion;

  private _register(name: string, item: unknown) {
    const isRefresh = Object.prototype.hasOwnProperty.call(this._items, name);

    this._items[name] = item;
    this._version++;

    if (isRefresh) {
      this._refreshVersion++;
      this._listeners.forEach((listener) => listener());
    }
  }

  private _buildDependencies(
    consumer: string,
    dependencies: readonly string[],
    overrides?: Dependencies,
  ) {
    const isIsolated =
      overrides !== undefined &&
      (overrides as { [ISOLATED]?: boolean })[ISOLATED] === true;
    const value: Dependencies = {};

    for (const key of dependencies) {
      const override = overrides?.[key];
      const dependency =
        override !== undefined
          ? override
          : isIsolated
            ? undefined
            : this._items[key];

      if (dependency !== undefined) {
        value[key] = dependency;
        continue;
      }

      const message = isIsolated
        ? `EyeOSee: "${consumer}" used its dependency "${key}", which was not overridden. ` +
          `isolated() only provides the dependencies passed to it.`
        : `EyeOSee: "${consumer}" used its dependency "${key}", which is not registered in the container. ` +
          `Initialize the container first (await initContainer(), or render inside <ContainerInitializer>), ` +
          `or replace "${key}" with withDeps().`;

      // Not enumerable, so the object still lists only what it can provide.
      Object.defineProperty(value, key, {
        value: createUnavailableDependency(message),
        enumerable: false,
      });
    }

    return value;
  }

  /**
   * Returns the registration of a name with an implementation that matches
   * the dependencies currently in the container.
   *
   * The factory of an item runs the first time the item is used, and again
   * when one of its dependencies is replaced. An item that is hot-reloaded
   * is therefore picked up by the items that depend on it.
   */
  private _resolve(name: string) {
    const registration = this._registrations[name]!;

    if (
      registration.checkedVersion === this._version ||
      // Items that depend on each other: the first one is being resolved.
      registration.isResolving
    ) {
      return registration;
    }

    registration.isResolving = true;
    try {
      const childStamps: number[] = [];
      const inputs = registration.dependencies.map((key) => {
        const type = this._registrations[key]?.type;
        // A component runs the hooks and functions it depends on while it
        // renders. A component it depends on renders on its own.
        if (
          type === ContainerItemType.HOOK ||
          type === ContainerItemType.FUNCTION
        ) {
          childStamps.push(this._resolve(key).stamp);
        }
        return this._items[key];
      });

      const isOutdated =
        registration.inputs === undefined ||
        !shallowEqual(registration.inputs, inputs);

      if (isOutdated) {
        registration.implementation = registration.factory(
          this._buildDependencies(name, registration.dependencies),
        );
        registration.inputs = inputs;
      }
      if (isOutdated || !shallowEqual(registration.childStamps, childStamps)) {
        registration.stamp = ++this._lastStamp;
      }

      registration.childStamps = childStamps;
      registration.checkedVersion = this._version;
    } finally {
      registration.isResolving = false;
    }

    return registration;
  }

  /**
   * Stores a factory under a name and returns the item of that name.
   *
   * An item only refers to its name: it always uses the latest registration.
   * When a name is registered again with the same type, its item is kept, so
   * that the items that depend on it are not created again. A component then
   * keeps its state when a component it renders is hot-reloaded.
   *
   * This is the one place where the precise type of an item, `I`, is
   * asserted: the public methods below state it, and the item is built to
   * match it.
   */
  private _registerFactory<I>(
    type: ContainerItemType,
    name: string,
    dependencies: readonly string[],
    // Any factory fits: its dependencies are provided under the names above.
    factory: (dependencies: never) => unknown,
  ): I {
    const previousType = this._registrations[name]?.type;

    this._registrations[name] = {
      type,
      dependencies,
      factory: factory as Factory,
      stamp: 0,
      childStamps: [],
      checkedVersion: -1,
      isResolving: false,
    };

    const item =
      previousType === type ? this._items[name] : this._createItem(type, name);
    this._register(name, item);

    return item as I;
  }

  private _createItem(type: ContainerItemType, name: string) {
    const item =
      type === ContainerItemType.COMPONENT
        ? (props: object) => {
            // Renders again when a module is hot-reloaded.
            useSyncExternalStore(
              this._subscribe,
              this._getRefreshVersion,
              this._getRefreshVersion,
            );

            const { implementation, stamp } = this._resolve(name);

            // The key remounts the component when a hook or a function it
            // calls was replaced: its hook calls and what its effects
            // captured may have changed.
            return createElement(implementation as ComponentType<object>, {
              ...props,
              key: stamp,
            });
          }
        : (...args: unknown[]) =>
            (
              this._resolve(name).implementation as (
                ...args: unknown[]
              ) => unknown
            )(...args);

    // Development tools show these names.
    Object.defineProperty(item, "name", { value: name });

    return Object.assign(item, {
      ...(type === ContainerItemType.COMPONENT && {
        displayName: `EyeOSee(${name})`,
      }),
      withDeps: (overrides: Dependencies) => {
        const registration = this._registrations[name]!;

        return registration.factory(
          this._buildDependencies(name, registration.dependencies, overrides),
        );
      },
      __containerItemMetadata: { type, name },
    });
  }

  /** Registers a plain object, such as the configuration of the application. */
  registerConfig = <N extends string, C extends object>(
    name: N,
    config: C,
  ): ConfigContainerItem<N, C> => {
    const configItem = { ...config } as ConfigContainerItem<N, C>;

    // Not enumerable, so the injected value has the same keys as the config.
    Object.defineProperty(configItem, "__containerItemMetadata", {
      value: {
        name,
        type: ContainerItemType.CONFIG,
      },
      enumerable: false,
    });

    delete this._registrations[name];
    this._register(name, configItem);
    return configItem;
  };

  /**
   * Registers a function. The factory receives the dependencies and returns
   * the function:
   *
   * ```ts
   * export const fetchUser = registerFunction(
   *   "fetchUser",
   *   ["CONFIG"],
   *   ({ CONFIG }) =>
   *     async (id: number): Promise<User> =>
   *       fetch(`${CONFIG.API_BASE_URL}/users/${id}`).then((r) => r.json())
   * );
   * ```
   */
  registerFunction = <
    N extends string,
    K extends keyof CD & string,
    F extends AnyFunction,
  >(
    name: N,
    dependencies: readonly K[],
    factory: (dependencies: Pick<CD, K>) => F,
  ): ContainerItem<N, ContainerItemType.FUNCTION, Pick<CD, K>, F> =>
    this._registerFactory(
      ContainerItemType.FUNCTION,
      name,
      dependencies,
      factory,
    );

  /**
   * Registers a React hook. The factory receives the dependencies and returns
   * the hook:
   *
   * ```ts
   * export const useUser = registerHook(
   *   "useUser",
   *   ["fetchUser"],
   *   ({ fetchUser }) =>
   *     function useUser(id: number) {
   *       // ...
   *     }
   * );
   * ```
   */
  registerHook = <
    N extends string,
    K extends keyof CD & string,
    F extends AnyFunction,
  >(
    name: N,
    dependencies: readonly K[],
    factory: (dependencies: Pick<CD, K>) => F,
  ): ContainerItem<N, ContainerItemType.HOOK, Pick<CD, K>, F> =>
    this._registerFactory(ContainerItemType.HOOK, name, dependencies, factory);

  /**
   * Registers a React component. The factory receives the dependencies and
   * returns the component:
   *
   * ```tsx
   * export const UserProfile = registerComponent(
   *   "UserProfile",
   *   ["useUser"],
   *   ({ useUser }) =>
   *     function UserProfile({ id }: { id: number }) {
   *       const { user } = useUser(id);
   *       return <span>{user?.name}</span>;
   *     }
   * );
   * ```
   */
  registerComponent = <
    N extends string,
    K extends keyof CD & string,
    P extends {} = {},
  >(
    name: N,
    dependencies: readonly K[],
    factory: (dependencies: Pick<CD, K>) => ComponentType<P>,
  ): ContainerItem<
    N,
    ContainerItemType.COMPONENT,
    Pick<CD, K>,
    ComponentType<P>
  > =>
    this._registerFactory(
      ContainerItemType.COMPONENT,
      name,
      dependencies,
      factory,
    );

  /** Returns the item registered under a name. */
  get<K extends keyof CD & string>(name: K): CD[K] | undefined {
    return this._items[name] as CD[K] | undefined;
  }
}
