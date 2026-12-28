import type { ComponentType } from "react";
import {
  AnyFunction,
  ComponentContainerItem,
  ConfigContainerItem,
  Container,
  ContainerDependencies,
  ContainerItemType,
  DependencyList,
  DependencySet,
  FunctionContainerItem,
} from "./container";

export function registerComponentFactory<CD extends ContainerDependencies>(
  container: Container<CD>,
) {
  /**
   * Registers a component. The factory receives the dependencies and returns
   * the component:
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
  return function registerComponent<
    N extends string,
    DL extends DependencyList<CD>,
    P extends {} = {},
  >(
    name: N,
    dependencies: DL,
    factory: (dependencies: DependencySet<CD, DL>) => ComponentType<P>,
  ) {
    return container.registerComponent<N, P, DL>(
      name,
      dependencies,
      factory,
    ) as ComponentContainerItem<N, DependencySet<CD, DL>, P>;
  };
}

export function registerFunctionFactory<
  CD extends ContainerDependencies,
  T extends ContainerItemType = ContainerItemType.FUNCTION,
>(container: Container<CD>, type: T = ContainerItemType.FUNCTION as T) {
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
  return function registerFunction<
    N extends string,
    DL extends DependencyList<CD>,
    F extends AnyFunction,
  >(
    name: N,
    dependencies: DL,
    factory: (dependencies: DependencySet<CD, DL>) => F,
  ) {
    return container.registerFunction<N, F, DL, T>(
      name,
      dependencies,
      factory,
      type,
    ) as FunctionContainerItem<N, DependencySet<CD, DL>, F, T>;
  };
}

export function registerHookFactory<CD extends ContainerDependencies>(
  container: Container<CD>,
) {
  return registerFunctionFactory(container, ContainerItemType.HOOK);
}

export function registerConfigFactory<CD extends ContainerDependencies>(
  container: Container<CD>,
) {
  return function registerConfig<
    N extends string,
    C extends Record<string, any>,
  >(name: N, config: C) {
    return container.registerConfig(name, config) as ConfigContainerItem<N, C>;
  };
}
