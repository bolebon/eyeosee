import React, { useState } from "react";
import { describe, expect, it } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { Container } from "../core/container";
import {
  registerComponentFactory,
  registerConfigFactory,
  registerFunctionFactory,
  registerHookFactory,
} from "../core/registration-helpers";
import { isolated } from "../testing";

function createContainer() {
  const container = new Container<any>();

  return {
    registerConfig: registerConfigFactory(container),
    registerComponent: registerComponentFactory(container),
    registerHook: registerHookFactory(container),
    registerFunction: registerFunctionFactory(container),
  };
}

describe("Dependencies", () => {
  describe("when a dependency is not registered", () => {
    it("should let the implementation read it without using it", () => {
      const { registerFunction } = createContainer();
      const greet = registerFunction("greet", ["format", "log"])<
        [name: string],
        string
      >((name, { format: _format, log }) =>
        name === "" ? log(name) : `Hello ${name}`,
      );

      expect(greet("Ada")).toEqual("Hello Ada");
    });

    it("should explain what is missing when it is called", () => {
      const { registerFunction } = createContainer();
      const greet = registerFunction("greet", ["format"])<
        [name: string],
        string
      >((name, deps) => deps.format(name));

      expect(() => greet("Ada")).toThrowError(
        /"greet" used its dependency "format", which is not registered in the container.*initContainer\(\)/,
      );
    });

    it("should explain what is missing when one of its properties is read", () => {
      const { registerFunction } = createContainer();
      const getUrl = registerFunction("getUrl", ["CONFIG"])<[], string>(
        (deps) => deps.CONFIG.URL,
      );

      expect(() => getUrl()).toThrowError(
        /"getUrl" used its dependency "CONFIG"/,
      );
    });

    it("should not list it in the dependencies object", () => {
      const { registerFunction } = createContainer();
      const listDeps = registerFunction("listDeps", ["format"])<[], string[]>(
        (deps) => Object.keys(deps),
      );

      expect(listDeps()).toEqual([]);
    });
  });

  describe("dependencies object", () => {
    it("should be the same object on every call without overrides", () => {
      const { registerConfig, registerHook } = createContainer();
      registerConfig("CONFIG", { URL: "https://example.test" });
      const seen: unknown[] = [];
      const useProbe = registerHook("useProbe", ["CONFIG"])<[], void>((
        deps,
      ) => {
        seen.push(deps);
      });

      const hook = renderHook(() => useProbe());
      hook.rerender();

      expect(seen).toHaveLength(2);
      expect(seen[1]).toBe(seen[0]);
    });

    it("should be rebuilt after a new registration", () => {
      const { registerConfig, registerFunction } = createContainer();
      const getDeps = registerFunction("getDeps", ["CONFIG"])<[], any>(
        (deps) => deps,
      );
      const before = getDeps();

      registerConfig("CONFIG", { URL: "https://example.test" });

      expect(getDeps()).not.toBe(before);
      expect(getDeps().CONFIG.URL).toEqual("https://example.test");
    });

    it("should accept null as an override", () => {
      const { registerConfig, registerFunction } = createContainer();
      registerConfig("CONFIG", { URL: "https://example.test" });
      const getConfig = registerFunction("getConfig", ["CONFIG"])<[], unknown>(
        (deps) => deps.CONFIG,
      );

      expect(getConfig({ CONFIG: null })).toBeNull();
    });
  });

  describe("function arguments", () => {
    it("should inject the dependencies when an optional argument is omitted", () => {
      const { registerConfig, registerFunction } = createContainer();
      registerConfig("CONFIG", { SEPARATOR: "-" });
      const join = registerFunction("join", ["CONFIG"])<
        [first: string, second?: string],
        string
      >((first, second, deps) =>
        [first, second ?? "none"].join(deps.CONFIG.SEPARATOR),
      );

      expect(join("a")).toEqual("a-none");
      expect(join("a", "b")).toEqual("a-b");
      expect(join("a", "b", { CONFIG: { SEPARATOR: "+" } })).toEqual("a+b");
    });

    it("should pass every argument to a function without dependencies", () => {
      const { registerFunction } = createContainer();
      const sum = registerFunction(
        "sum",
        [],
      )<number[], number>((...numbers: any[]) =>
        numbers.reduce((total, n) => total + n, 0),
      );
      const withDefault = registerFunction(
        "withDefault",
        [],
      )<[value: number, factor?: number], number>(
        (value: number, factor = 2) => value * factor,
      );

      expect(sum(1, 2, 3)).toEqual(6);
      expect(withDefault(2)).toEqual(4);
      expect(withDefault(2, 5)).toEqual(10);
    });
  });

  describe("#withDeps", () => {
    it("should replace the given dependencies only", () => {
      const { registerConfig, registerFunction } = createContainer();
      registerConfig("CONFIG", { SEPARATOR: "-" });
      registerFunction(
        "upper",
        [],
      )<[value: string], string>((value) => value.toUpperCase());
      const join = registerFunction("join", ["CONFIG", "upper"])<
        [first: string, second?: string],
        string
      >((first, second, deps) =>
        [first, second ?? "none"].map(deps.upper).join(deps.CONFIG.SEPARATOR),
      );

      const joinWithPlus = join.withDeps({ CONFIG: { SEPARATOR: "+" } });

      expect(joinWithPlus("a", "b")).toEqual("A+B");
      expect(joinWithPlus("a")).toEqual("A+NONE");
      expect(join("a", "b")).toEqual("A-B");
    });

    it("should work with hooks", () => {
      const { registerFunction, registerHook } = createContainer();
      registerFunction("getLabel", [])<[], string>(() => "real");
      const useLabel = registerHook("useLabel", ["getLabel"])<[], string>(
        (deps) => deps.getLabel(),
      );
      const useTestLabel = useLabel.withDeps({ getLabel: () => "test" });

      expect(renderHook(() => useTestLabel()).result.current).toEqual("test");
    });
  });

  describe("isolated()", () => {
    it("should provide the given overrides", () => {
      const { registerFunction } = createContainer();
      registerFunction("format", [])<[value: string], string>((value) => value);
      const greet = registerFunction("greet", ["format"])<
        [name: string],
        string
      >((name, deps) => `Hello ${deps.format(name)}`);

      expect(
        greet(
          "Ada",
          isolated({ format: (value: string) => value.toUpperCase() }),
        ),
      ).toEqual("Hello ADA");
    });

    it("should not fall back to the container for the other dependencies", () => {
      const { registerFunction } = createContainer();
      registerFunction("format", [])<[value: string], string>((value) => value);
      registerFunction("log", [])<[value: string], void>(() => {});
      const greet = registerFunction("greet", ["format", "log"])<
        [name: string],
        string
      >((name, deps) => {
        deps.log(name);
        return deps.format(name);
      });

      expect(() =>
        greet.withDeps(isolated({ format: (value: string) => value }))("Ada"),
      ).toThrowError(
        /"greet" used its dependency "log", which was not overridden.*isolated\(\)/,
      );
    });

    it("should apply to components", () => {
      const { registerComponent, registerHook } = createContainer();
      registerHook("useName", [])<[], string>(() => "real");
      registerHook("useTitle", [])<[], string>(() => "real title");
      const Greeting = registerComponent("Greeting", ["useName", "useTitle"])<{
        withTitle?: boolean;
      }>(({ withTitle, __deps }) => (
        <p>
          {withTitle ? `${__deps.useTitle()} ` : ""}
          {__deps.useName()}
        </p>
      ));

      render(<Greeting __deps={isolated({ useName: () => "Ada" })} />);
      expect(screen.getByText("Ada")).toBeInTheDocument();
    });
  });

  describe("component names", () => {
    it("should use the registered name for an anonymous component", () => {
      const { registerComponent } = createContainer();
      const implementation = () => null;
      Object.defineProperty(implementation, "name", { value: "" });
      const UserProfile = registerComponent(
        "UserProfile",
        [],
      )<{}>(implementation);

      expect(UserProfile.displayName).toEqual("EyeOSee(UserProfile)");
      expect(UserProfile.name).toEqual("UserProfile");
      expect((implementation as React.FC).displayName).toEqual("UserProfile");
    });

    it("should keep the name of a named component", () => {
      const { registerComponent } = createContainer();
      function ProfileCard() {
        return null;
      }
      const UserProfile = registerComponent("UserProfile", [])<{}>(ProfileCard);

      expect(UserProfile.displayName).toEqual("EyeOSee(ProfileCard)");
    });
  });

  describe("when an item is registered again (hot reload)", () => {
    function setup() {
      const registry = createContainer();
      const { registerComponent, registerFunction, registerHook } = registry;

      registerFunction("getLabel", [])<[], string>(() => "label v1");
      registerHook("useSuffix", [])<[], string>(() => "suffix v1");

      registerComponent("Label", ["getLabel", "useSuffix"])<{}>(
        ({ __deps }) => {
          const [clicks, setClicks] = useState(0);
          return (
            <button data-testid="label" onClick={() => setClicks(clicks + 1)}>
              {__deps.getLabel()} / {__deps.useSuffix()} / label clicks {clicks}
            </button>
          );
        },
      );
      const App = registerComponent("App", ["Label"])<{}>(({ __deps }) => {
        const [clicks, setClicks] = useState(0);
        return (
          <div>
            <button data-testid="app" onClick={() => setClicks(clicks + 1)}>
              app clicks {clicks}
            </button>
            <__deps.Label />
          </div>
        );
      });

      render(<App />);
      fireEvent.click(screen.getByTestId("app"));
      fireEvent.click(screen.getByTestId("label"));

      return registry;
    }
    const text = (testId: string) => screen.getByTestId(testId).textContent;

    it("should render the new function and keep the component state", () => {
      const { registerFunction } = setup();
      expect(text("label")).toEqual("label v1 / suffix v1 / label clicks 1");

      act(() => {
        registerFunction("getLabel", [])<[], string>(() => "label v2");
      });

      expect(text("label")).toEqual("label v2 / suffix v1 / label clicks 1");
      expect(text("app")).toEqual("app clicks 1");
    });

    it("should remount only the components that call a new hook", () => {
      const { registerHook } = setup();

      act(() => {
        registerHook(
          "useSuffix",
          [],
        )<[], string>(() => {
          // A different number of hook calls than the previous version.
          const [suffix] = useState("suffix v2");
          return suffix;
        });
      });

      expect(text("label")).toEqual("label v1 / suffix v2 / label clicks 0");
      expect(text("app")).toEqual("app clicks 1");
    });

    it("should render the new component where the previous one was mounted", () => {
      const { registerComponent } = setup();

      act(() => {
        registerComponent(
          "Label",
          [],
        )<{}>(() => <button data-testid="label">label component v2</button>);
      });

      expect(text("label")).toEqual("label component v2");
      expect(text("app")).toEqual("app clicks 1");
    });
  });
});
