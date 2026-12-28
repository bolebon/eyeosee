// Named imports only: a default import of React in the published types would
// require `esModuleInterop` in the consuming project.
import { createElement, useSyncExternalStore } from "react";
import type { ComponentType, FunctionComponent } from "react";

export enum ContainerItemType {
  CONFIG = "CONFIG",
  COMPONENT = "COMPONENT",
  FUNCTION = "FUNCTION",
  HOOK = "HOOK",
}

export type ContainerDependencies = { [key: string]: any };

export type DependencyList<CD extends ContainerDependencies> = readonly Extract<
  keyof CD,
  string
>[];

export type DependencySet<
  CD extends ContainerDependencies,
  K extends DependencyList<CD>,
> = Pick<CD, K[number]>;

export type ContainerItemMetadata<
  N extends string,
  T extends ContainerItemType,
> = {
  __containerItemMetadata: {
    type: T;
    name: N;
  };
};

export type AnyFunction = (...args: any[]) => any;

/** An item that can be created again with other dependencies. */
export type Overridable<D, I> = {
  /**
   * Creates the item with some of its dependencies replaced. The other
   * dependencies come from the container.
   *
   * It returns a new item on every call: call it once, outside of the render
   * of a component.
   */
  withDeps(overrides: Partial<D>): I;
};

export type FunctionContainerItem<
  N extends string,
  D,
  F extends AnyFunction = AnyFunction,
  T extends ContainerItemType = ContainerItemType.FUNCTION,
> = F & Overridable<D, F> & ContainerItemMetadata<N, T>;

export type HookContainerItem<
  N extends string,
  D,
  F extends AnyFunction = AnyFunction,
> = FunctionContainerItem<N, D, F, ContainerItemType.HOOK>;

export type ComponentContainerItem<
  N extends string,
  D,
  P extends {} = {},
> = FunctionComponent<P> &
  Overridable<D, ComponentType<P>> &
  ContainerItemMetadata<N, ContainerItemType.COMPONENT>;

export type ConfigContainerItem<
  N extends string,
  C extends Record<string, any> = Record<string, any>,
> = C & ContainerItemMetadata<N, ContainerItemType.CONFIG>;

export type ContainerItem<N extends string, CD extends ContainerDependencies> =
  | ComponentContainerItem<N, CD, any>
  | HookContainerItem<N, CD>
  | FunctionContainerItem<N, CD>
  | ConfigContainerItem<N>;

/** The type an item has for the items that depend on it. */
export type ExtractedContainerItem<T> =
  T extends Overridable<any, infer I>
    ? I
    : T extends ConfigContainerItem<string, infer C>
      ? C
      : never;

/**
 * Marks a set of overrides as complete: dependencies that are not part of it
 * are not read from the container. Set by `isolated()` from `eyeosee/testing`.
 */
const ISOLATED = Symbol.for("eyeosee.isolated");

type Factory = (dependencies: any) => any;

interface Registration {
  type: ContainerItemType;
  dependencies: readonly string[];
  factory: Factory;
  /** What the factory returned for the dependencies listed in `inputs`. */
  implementation?: any;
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
  private _items: {
    [name: string]: ContainerItem<string, CD> | undefined;
  } = {};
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

  private _register(name: string, item: ContainerItem<string, CD>) {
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
    overrides?: { [name: string]: unknown },
  ) {
    const isIsolated =
      overrides !== undefined && (overrides as any)[ISOLATED] === true;
    const value: { [name: string]: unknown } = {};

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
   */
  private _registerFactory<I>(
    name: string,
    type: ContainerItemType,
    dependencies: readonly string[],
    factory: Factory,
    createItem: () => I,
  ): I {
    const previousType = this._registrations[name]?.type;

    this._registrations[name] = {
      type,
      dependencies,
      factory,
      stamp: 0,
      childStamps: [],
      checkedVersion: -1,
      isResolving: false,
    };

    const item =
      previousType === type ? (this._items[name] as I) : createItem();
    this._register(name, item as ContainerItem<string, CD>);

    return item;
  }

  private _withDeps(name: string, overrides: { [name: string]: unknown }) {
    const registration = this._registrations[name]!;

    return registration.factory(
      this._buildDependencies(name, registration.dependencies, overrides),
    );
  }

  registerComponent<
    N extends string,
    P extends {},
    DL extends DependencyList<CD>,
  >(
    name: N,
    dependencies: DL,
    factory: (dependencies: DependencySet<CD, DL>) => ComponentType<P>,
  ) {
    type Item = ComponentContainerItem<N, DependencySet<CD, DL>, P>;

    return this._registerFactory<Item>(
      name,
      ContainerItemType.COMPONENT,
      dependencies,
      factory,
      () => {
        const WrapperComponent = ((props: P) => {
          // Renders again when a module is hot-reloaded.
          useSyncExternalStore(
            this._subscribe,
            this._getRefreshVersion,
            this._getRefreshVersion,
          );

          const { implementation, stamp } = this._resolve(name);

          // The key remounts the component when a hook or a function it calls
          // was replaced: its hook calls and what its effects captured may
          // have changed.
          return createElement(implementation, { ...props, key: stamp });
        }) as unknown as Item;

        // Development tools show these names.
        Object.defineProperty(WrapperComponent, "name", { value: name });
        WrapperComponent.displayName = `EyeOSee(${name})`;
        WrapperComponent.withDeps = (overrides) =>
          this._withDeps(name, overrides);
        WrapperComponent.__containerItemMetadata = {
          type: ContainerItemType.COMPONENT,
          name,
        };

        return WrapperComponent;
      },
    );
  }

  registerFunction<
    N extends string,
    F extends AnyFunction,
    DL extends DependencyList<CD>,
    T extends ContainerItemType = ContainerItemType.FUNCTION,
  >(
    name: N,
    dependencies: DL,
    factory: (dependencies: DependencySet<CD, DL>) => F,
    type: T = ContainerItemType.FUNCTION as T,
  ) {
    type Item = FunctionContainerItem<N, DependencySet<CD, DL>, F, T>;

    return this._registerFactory<Item>(
      name,
      type,
      dependencies,
      factory,
      () => {
        const WrapperFunction = ((...args: unknown[]) =>
          this._resolve(name).implementation(...args)) as Item;

        Object.defineProperty(WrapperFunction, "name", { value: name });
        WrapperFunction.withDeps = (overrides) =>
          this._withDeps(name, overrides);
        WrapperFunction.__containerItemMetadata = {
          type,
          name,
        };

        return WrapperFunction;
      },
    );
  }

  registerConfig<N extends string, C extends Record<string, any>>(
    name: N,
    config: C,
  ) {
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
  }

  get<N extends Extract<keyof CD, string>>(
    name: N,
  ): ContainerItem<N, CD> | undefined {
    return this._items[name] as ContainerItem<N, CD>;
  }
}
