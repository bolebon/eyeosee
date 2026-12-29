import { Container, ContainerDependencies } from "./container";

// The generated container creates its registration functions with these.
// The functions are typed where they are defined, on the Container class.

export function registerConfigFactory<CD extends ContainerDependencies>(
  container: Container<CD>,
): Container<CD>["registerConfig"] {
  return container.registerConfig;
}

export function registerFunctionFactory<CD extends ContainerDependencies>(
  container: Container<CD>,
): Container<CD>["registerFunction"] {
  return container.registerFunction;
}

export function registerHookFactory<CD extends ContainerDependencies>(
  container: Container<CD>,
): Container<CD>["registerHook"] {
  return container.registerHook;
}

export function registerComponentFactory<CD extends ContainerDependencies>(
  container: Container<CD>,
): Container<CD>["registerComponent"] {
  return container.registerComponent;
}
