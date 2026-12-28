// Shared with the container through the global symbol registry, so that this
// entry point does not have to be the same module instance as `eyeosee`.
const ISOLATED = Symbol.for("eyeosee.isolated");

/**
 * Marks a set of dependency overrides as complete.
 *
 * A unit that receives `isolated({ ... })` only gets the dependencies listed
 * in it. Using any other dependency throws, instead of silently running the
 * real implementation registered in the container.
 *
 * ```ts
 * const user = await fetchUser.withDeps(isolated({ CONFIG: testConfig }))(42);
 *
 * render(<UserProfile id={42} __deps={isolated({ useUser: () => state })} />);
 * ```
 */
export function isolated<T extends object>(overrides: T): T {
  const copy = { ...overrides };

  Object.defineProperty(copy, ISOLATED, { value: true, enumerable: false });

  return copy;
}
