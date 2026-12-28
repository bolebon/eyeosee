// Named imports only: a default import of React in the published types would
// require `esModuleInterop` in the consuming project.
import { createElement, useRef, useSyncExternalStore } from "react";
import type { ComponentType } from "react";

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

export type ComponentContainerItem<
  N extends string,
  D,
  P extends {} = {},
> = ComponentType<P & { __deps?: Partial<D> }> &
  ContainerItemMetadata<N, ContainerItemType.COMPONENT>;

export type FunctionContainerItem<
  N extends string,
  D,
  A extends any[] = any[],
  R = any,
  T extends ContainerItemType = ContainerItemType.FUNCTION,
> = ((...args: [...A, deps?: Partial<D> | undefined]) => R) & {
  /**
   * Returns the same function with some of its dependencies replaced.
   *
   * Unlike the trailing `deps` argument, this does not depend on how many
   * arguments the call passes.
   */
  withDeps(overrides: Partial<D>): (...args: A) => R;
} & ContainerItemMetadata<N, T>;

export type HookContainerItem<
  N extends string,
  D,
  A extends any[] = any[],
  R = any,
> = FunctionContainerItem<N, D, A, R, ContainerItemType.HOOK>;

export type ConfigContainerItem<
  N extends string,
  C extends Record<string, any> = Record<string, any>,
> = C & ContainerItemMetadata<N, ContainerItemType.CONFIG>;

export type ContainerItem<N extends string, CD extends ContainerDependencies> =
  | ComponentContainerItem<N, CD>
  | HookContainerItem<N, CD>
  | FunctionContainerItem<N, CD>
  | ConfigContainerItem<N>;

export type ExtractedContainerItem<T> =
  T extends ComponentContainerItem<string, any, infer P>
    ? ComponentType<P>
    : T extends FunctionContainerItem<
          string,
          any,
          infer A,
          infer R,
          ContainerItemType.FUNCTION
        >
      ? (...args: A) => R
      : T extends FunctionContainerItem<
            string,
            any,
            infer A,
            infer R,
            ContainerItemType.HOOK
          >
        ? (...args: A) => R
        : T extends ConfigContainerItem<string, infer C>
          ? C
          : never;

/**
 * Marks a set of overrides as complete: dependencies that are not part of it
 * are not read from the container. Set by `isolated()` from `eyeosee/testing`.
 */
const ISOLATED = Symbol.for("eyeosee.isolated");

type ComponentRegistration = {
  component: ComponentType<any>;
  dependencies: readonly string[];
};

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
  private _types: { [name: string]: ContainerItemType | undefined } = {};
  private _dependencies: { [name: string]: readonly string[] | undefined } = {};
  private _components: { [name: string]: ComponentRegistration | undefined } =
    {};
  private _defaultDependencies: {
    [name: string]:
      | { version: number; dependencies: readonly string[]; value: object }
      | undefined;
  } = {};

  /** Incremented by every registration. */
  private _version = 0;
  /**
   * Incremented when a name is registered again, which is what a bundler
   * does when it hot-reloads a module. Mounted components listen to it.
   */
  private _refreshVersion = 0;
  private _refreshCounts: { [name: string]: number | undefined } = {};
  private _listeners = new Set<() => void>();

  private _subscribe = (listener: () => void) => {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  };

  private _getRefreshVersion = () => this._refreshVersion;

  private _register(
    name: string,
    type: ContainerItemType,
    dependencies: readonly string[],
    item: ContainerItem<string, CD>,
  ) {
    const isRefresh = Object.prototype.hasOwnProperty.call(this._items, name);

    this._items[name] = item;
    this._types[name] = type;
    this._dependencies[name] = dependencies;
    this._version++;

    if (isRefresh) {
      this._refreshCounts[name] = (this._refreshCounts[name] ?? 0) + 1;
      this._refreshVersion++;
      this._listeners.forEach((listener) => listener());
    }
  }

  /**
   * Counts how many times the hooks that a component calls, directly or
   * through other hooks and functions, were registered again. A component is
   * remounted when this changes, because its hook calls may have changed.
   */
  private _getHookRefreshCount(dependencies: readonly string[]) {
    if (this._refreshVersion === 0) {
      return 0;
    }

    let count = 0;
    const visited = new Set<string>();
    const pending = [...dependencies];

    while (pending.length > 0) {
      const name = pending.pop()!;
      const type = this._types[name];

      if (visited.has(name)) {
        continue;
      }
      visited.add(name);

      // A component dependency renders on its own, with its own hooks.
      if (type === ContainerItemType.HOOK) {
        count += this._refreshCounts[name] ?? 0;
      }
      if (
        type === ContainerItemType.HOOK ||
        type === ContainerItemType.FUNCTION
      ) {
        pending.push(...(this._dependencies[name] ?? []));
      }
    }

    return count;
  }

  private _buildDependencies<K extends DependencyList<CD>>(
    consumer: string,
    dependencies: K,
    overrides?: Partial<DependencySet<CD, K>>,
  ): DependencySet<CD, K> {
    const isIsolated =
      overrides !== undefined && (overrides as any)[ISOLATED] === true;
    const hasOverrides =
      isIsolated ||
      (overrides !== undefined &&
        dependencies.some((key) => overrides[key] !== undefined));

    // Without overrides the result only depends on what is registered, so the
    // same object is returned until a registration changes. Callers can then
    // use it in hook dependency lists.
    if (!hasOverrides) {
      const cached = this._defaultDependencies[consumer];
      if (
        cached !== undefined &&
        cached.version === this._version &&
        cached.dependencies === dependencies
      ) {
        return cached.value as DependencySet<CD, K>;
      }
    }

    const value = {} as DependencySet<CD, K>;

    for (const key of dependencies) {
      const override = overrides?.[key];
      const dependency =
        override !== undefined
          ? override
          : isIsolated
            ? undefined
            : this.get(key);

      if (dependency !== undefined) {
        value[key] = dependency as DependencySet<CD, K>[typeof key];
        continue;
      }

      const message = isIsolated
        ? `EyeOSee: "${consumer}" used its dependency "${key}", which was not overridden. ` +
          `isolated() only provides the dependencies passed to it.`
        : `EyeOSee: "${consumer}" used its dependency "${key}", which is not registered in the container. ` +
          `Initialize the container first (await initContainer(), or render inside <ContainerInitializer>), ` +
          `or pass "${key}" as an override.`;

      // Not enumerable, so the object still lists only what it can provide.
      Object.defineProperty(value, key, {
        value: createUnavailableDependency(message),
        enumerable: false,
      });
    }

    if (!hasOverrides) {
      this._defaultDependencies[consumer] = {
        version: this._version,
        dependencies,
        value,
      };
    }

    return value;
  }

  registerComponent<
    N extends string,
    P extends {},
    DL extends DependencyList<CD>,
  >(
    name: N,
    dependencies: DL,
    component: ComponentType<P & { __deps: DependencySet<CD, DL> }>,
  ) {
    type DS = DependencySet<CD, DL>;

    const registration: ComponentRegistration = { component, dependencies };

    const WrapperComponent: ComponentContainerItem<N, DS, P> = ({
      __deps,
      ...props
    }) => {
      // Renders again when a module is hot-reloaded.
      useSyncExternalStore(
        this._subscribe,
        this._getRefreshVersion,
        this._getRefreshVersion,
      );

      // Always render the latest registration of this name, so that modules
      // that imported this component before a hot reload show the new code.
      const current = this._components[name] ?? registration;
      const currentDependencies = current.dependencies as unknown as DL;

      // Keep the same dependencies object while its inputs are the same. This
      // is a manual memo because the number of inputs can change on hot reload.
      const inputs = [
        current,
        this._version,
        (__deps as any)?.[ISOLATED] === true,
        ...currentDependencies.map((key) => __deps?.[key]),
      ];
      const memo = useRef<{ inputs: unknown[]; deps: DS } | undefined>(
        undefined,
      );
      if (
        memo.current === undefined ||
        !shallowEqual(memo.current.inputs, inputs)
      ) {
        memo.current = {
          inputs,
          deps: this._buildDependencies(name, currentDependencies, __deps),
        };
      }

      const hookRefreshCount = this._getHookRefreshCount(currentDependencies);

      return createElement(current.component, {
        ...props,
        __deps: memo.current.deps,
        key: hookRefreshCount > 0 ? hookRefreshCount : undefined,
      });
    };

    // Development tools show these names. Fast Refresh also relies on a
    // component's name to tell components from other exports.
    Object.defineProperty(WrapperComponent, "name", { value: name });
    WrapperComponent.displayName = `EyeOSee(${
      component.displayName || component.name || name
    })`;
    if (
      typeof component === "function" &&
      !component.displayName &&
      !component.name
    ) {
      component.displayName = name;
    }
    WrapperComponent.__containerItemMetadata = {
      type: ContainerItemType.COMPONENT,
      name: name,
    };

    this._components[name] = registration;
    this._register(
      name,
      ContainerItemType.COMPONENT,
      dependencies,
      WrapperComponent as ContainerItem<N, CD>,
    );

    return WrapperComponent;
  }

  registerFunction<
    N extends string,
    A extends any[],
    R,
    DL extends DependencyList<CD>,
  >(
    name: N,
    dependencies: DL,
    func: (...args: [...A, deps: DependencySet<CD, DL>]) => R,
    type: ContainerItemType = ContainerItemType.FUNCTION,
  ) {
    type DS = DependencySet<CD, DL>;

    const hasDependencies = dependencies.length > 0;
    // The implementation receives its dependencies as its last parameter.
    const baseArgsCount = Math.max(func.length - 1, 0);

    const call = (args: unknown[], overrides: Partial<DS> | undefined): R => {
      if (!hasDependencies) {
        // Nothing to inject: pass the arguments through untouched.
        return (func as (...args: unknown[]) => R)(...args);
      }

      // Fill omitted optional arguments, so that the dependencies always land
      // on the last parameter.
      const baseArgs = Array.from(
        { length: baseArgsCount },
        (_, index) => args[index],
      ) as unknown as A;

      return func(
        ...baseArgs,
        this._buildDependencies(name, dependencies, overrides),
      );
    };

    const WrapperFunction = ((
      ...args: [...A, deps?: Partial<DS> | undefined]
    ) =>
      call(
        args,
        hasDependencies
          ? (args[baseArgsCount] as Partial<DS> | undefined)
          : undefined,
      )) as FunctionContainerItem<N, DS, A, R, typeof type>;

    WrapperFunction.withDeps =
      (overrides) =>
      (...args) =>
        call(args, overrides);

    WrapperFunction.__containerItemMetadata = {
      type,
      name,
    };

    this._register(
      name,
      type,
      dependencies,
      WrapperFunction as ContainerItem<N, CD>,
    );

    return WrapperFunction;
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

    this._register(name, ContainerItemType.CONFIG, [], configItem);
    return configItem;
  }

  get<N extends Extract<keyof CD, string>>(
    name: N,
  ): ContainerItem<N, CD> | undefined {
    return this._items[name] as ContainerItem<N, CD>;
  }
}
