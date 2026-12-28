import React, { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { Container, ContainerItemType } from "../core/container";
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
    container,
    registerConfig: registerConfigFactory(container),
    registerComponent: registerComponentFactory(container),
    registerHook: registerHookFactory(container),
    registerFunction: registerFunctionFactory(container),
  };
}

function createMessageDecorator() {
  const registry = createContainer();
  const { registerConfig, registerComponent, registerFunction, registerHook } =
    registry;

  const config = registerConfig("CONFIG", { DECORATION: "**" });
  const decorateMessage = registerFunction(
    "decorateMessage",
    ["CONFIG"],
    ({ CONFIG }) =>
      (message: string): string =>
        `${CONFIG.DECORATION} ${message} ${CONFIG.DECORATION}`,
  );
  const useDecoratedMessage = registerHook(
    "useDecoratedMessage",
    ["decorateMessage"],
    ({ decorateMessage }) =>
      function useDecoratedMessage(message: string): string {
        return decorateMessage(message);
      },
  );
  const MessageDecorator = registerComponent(
    "MessageDecorator",
    ["useDecoratedMessage"],
    ({ useDecoratedMessage }) =>
      function MessageDecorator({ message }: { message: string }) {
        return <p>{useDecoratedMessage(message)}</p>;
      },
  );

  return {
    ...registry,
    config,
    decorateMessage,
    useDecoratedMessage,
    MessageDecorator,
  };
}

describe("Container", () => {
  describe("#registerConfig", () => {
    it("should return the config with metadata", () => {
      const { config } = createMessageDecorator();

      expect(config.DECORATION).toEqual("**");
      expect(config.__containerItemMetadata).toEqual({
        name: "CONFIG",
        type: ContainerItemType.CONFIG,
      });
    });

    it("should keep the metadata out of the config keys", () => {
      const { config } = createMessageDecorator();

      expect(Object.keys(config)).toEqual(["DECORATION"]);
      expect({ ...config }).toEqual({ DECORATION: "**" });
    });
  });

  describe("#registerFunction", () => {
    it("should return a function with metadata", () => {
      const { decorateMessage } = createMessageDecorator();

      expect(decorateMessage.__containerItemMetadata).toEqual({
        name: "decorateMessage",
        type: ContainerItemType.FUNCTION,
      });
      expect(decorateMessage.name).toEqual("decorateMessage");
    });

    it("should call the implementation with its dependencies", () => {
      const { decorateMessage } = createMessageDecorator();

      expect(decorateMessage("Hello")).toEqual("** Hello **");
    });

    it("should pass every argument to the implementation", () => {
      const { registerFunction } = createContainer();
      const sum = registerFunction(
        "sum",
        [],
        () =>
          (first: number, second = 10, ...others: number[]) =>
            [first, second, ...others].reduce((total, n) => total + n, 0),
      );

      expect(sum(1)).toEqual(11);
      expect(sum(1, 2)).toEqual(3);
      expect(sum(1, 2, 3, 4)).toEqual(10);
    });

    it("should create the implementation once, when it is first used", () => {
      const { registerConfig, registerFunction } = createContainer();
      const factory = vi.fn(
        ({ CONFIG }: any) =>
          () =>
            CONFIG.VALUE as string,
      );
      const getValue = registerFunction("getValue", ["CONFIG"], factory);
      expect(factory).not.toHaveBeenCalled();

      // Registered after the function: the order of registration is free.
      registerConfig("CONFIG", { VALUE: "value" });

      expect(getValue()).toEqual("value");
      expect(getValue()).toEqual("value");
      expect(factory).toHaveBeenCalledTimes(1);
    });
  });

  describe("#registerHook", () => {
    it("should return a hook with metadata", () => {
      const { useDecoratedMessage } = createMessageDecorator();

      expect(useDecoratedMessage.__containerItemMetadata).toEqual({
        name: "useDecoratedMessage",
        type: ContainerItemType.HOOK,
      });
    });

    it("should call the implementation with its dependencies", () => {
      const { useDecoratedMessage } = createMessageDecorator();

      const hook = renderHook(() => useDecoratedMessage("Hello"));

      expect(hook.result.current).toEqual("** Hello **");
    });
  });

  describe("#registerComponent", () => {
    it("should return a component with metadata", () => {
      const { MessageDecorator } = createMessageDecorator();

      expect(MessageDecorator.__containerItemMetadata).toEqual({
        name: "MessageDecorator",
        type: ContainerItemType.COMPONENT,
      });
    });

    it("should name the component after its registration", () => {
      const { MessageDecorator } = createMessageDecorator();

      expect(MessageDecorator.name).toEqual("MessageDecorator");
      expect(MessageDecorator.displayName).toEqual("EyeOSee(MessageDecorator)");
    });

    it("should render the implementation with its dependencies", () => {
      const { MessageDecorator } = createMessageDecorator();

      render(<MessageDecorator message="Hello, world!" />);

      expect(screen.getByText("** Hello, world! **")).toBeInTheDocument();
    });

    describe("props", () => {
      function createPropsProbe() {
        const { registerComponent } = createContainer();

        return registerComponent(
          "PropsProbe",
          [],
          () =>
            function PropsProbe(props: { first?: string; second?: string }) {
              const [renders] = useState(() => ({ count: 0 }));
              renders.count++;

              return (
                <p data-testid="props-probe">
                  {JSON.stringify(props)} / render {renders.count}
                </p>
              );
            },
        );
      }
      const renderedProps = () => screen.getByTestId("props-probe").textContent;

      it("should pass a prop that appears after the first render", () => {
        const PropsProbe = createPropsProbe();
        const view = render(<PropsProbe first="a" />);
        expect(renderedProps()).toEqual('{"first":"a"} / render 1');

        view.rerender(<PropsProbe first="a" second="b" />);
        expect(renderedProps()).toEqual(
          '{"first":"a","second":"b"} / render 2',
        );
      });

      it("should pass props when their names change but their values do not", () => {
        const PropsProbe = createPropsProbe();
        const view = render(<PropsProbe first="a" />);

        view.rerender(<PropsProbe second="a" />);
        expect(renderedProps()).toEqual('{"second":"a"} / render 2');
      });

      it("should not make React warn", () => {
        const PropsProbe = createPropsProbe();
        const consoleError = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});
        const view = render(<PropsProbe first="a" />);

        view.rerender(<PropsProbe first="a" second="b" />);
        view.rerender(<PropsProbe />);

        expect(consoleError).not.toHaveBeenCalled();
        consoleError.mockRestore();
      });
    });
  });

  describe("#withDeps", () => {
    it("should create a function with the given dependencies", () => {
      const { decorateMessage } = createMessageDecorator();

      const decorateWithDashes = decorateMessage.withDeps({
        CONFIG: { DECORATION: "--" },
      });

      expect(decorateWithDashes("Hello")).toEqual("-- Hello --");
      expect(decorateMessage("Hello")).toEqual("** Hello **");
    });

    it("should create a hook with the given dependencies", () => {
      const { useDecoratedMessage } = createMessageDecorator();

      const useTestMessage = useDecoratedMessage.withDeps({
        decorateMessage: (message: string) => `%% ${message} %%`,
      });

      expect(renderHook(() => useTestMessage("Hello")).result.current).toEqual(
        "%% Hello %%",
      );
    });

    it("should create a component with the given dependencies", () => {
      const { MessageDecorator } = createMessageDecorator();

      const TestMessageDecorator = MessageDecorator.withDeps({
        useDecoratedMessage: (message: string) => `## ${message} ##`,
      });
      render(<TestMessageDecorator message="Hello, world!" />);

      expect(screen.getByText("## Hello, world! ##")).toBeInTheDocument();
    });

    it("should take the other dependencies from the container", () => {
      const { registerConfig, registerFunction } = createContainer();
      registerConfig("CONFIG", { SEPARATOR: "-" });
      registerFunction(
        "upper",
        [],
        () => (value: string) => value.toUpperCase(),
      );
      const join = registerFunction(
        "join",
        ["CONFIG", "upper"],
        ({ CONFIG, upper }) =>
          (...values: string[]) =>
            values.map(upper).join(CONFIG.SEPARATOR),
      );

      expect(join.withDeps({ CONFIG: { SEPARATOR: "+" } })("a", "b")).toEqual(
        "A+B",
      );
    });

    it("should accept null as a dependency", () => {
      const { registerConfig, registerFunction } = createContainer();
      registerConfig("CONFIG", { VALUE: "value" });
      const getConfig = registerFunction(
        "getConfig",
        ["CONFIG"],
        ({ CONFIG }) =>
          () =>
            CONFIG,
      );

      expect(getConfig.withDeps({ CONFIG: null })()).toBeNull();
    });
  });

  describe("when a dependency is not registered", () => {
    it("should let the factory read it without using it", () => {
      const { registerFunction } = createContainer();
      const greet = registerFunction(
        "greet",
        ["format", "log"],
        ({ format, log }) =>
          (name: string) =>
            name === "" ? log(format(name)) : `Hello ${name}`,
      );

      expect(greet("Ada")).toEqual("Hello Ada");
    });

    it("should explain what is missing when it is called", () => {
      const { registerFunction } = createContainer();
      const greet = registerFunction(
        "greet",
        ["format"],
        ({ format }) =>
          (name: string) =>
            format(name),
      );

      expect(() => greet("Ada")).toThrowError(
        /"greet" used its dependency "format", which is not registered in the container.*initContainer\(\)/,
      );
    });

    it("should explain what is missing when one of its properties is read", () => {
      const { registerFunction } = createContainer();
      const getUrl = registerFunction(
        "getUrl",
        ["CONFIG"],
        ({ CONFIG }) =>
          () =>
            CONFIG.URL,
      );

      expect(() => getUrl()).toThrowError(
        /"getUrl" used its dependency "CONFIG"/,
      );
    });

    it("should not list it in the dependencies", () => {
      const { registerFunction } = createContainer();
      const listDependencies = registerFunction(
        "listDependencies",
        ["format"],
        (dependencies) => () => Object.keys(dependencies),
      );

      expect(listDependencies()).toEqual([]);
    });

    it("should use it once it is registered", () => {
      const { registerFunction } = createContainer();
      const greet = registerFunction(
        "greet",
        ["format"],
        ({ format }) =>
          (name: string) =>
            `Hello ${format(name)}`,
      );
      expect(() => greet("Ada")).toThrowError();

      registerFunction(
        "format",
        [],
        () => (name: string) => name.toUpperCase(),
      );

      expect(greet("Ada")).toEqual("Hello ADA");
    });
  });

  describe("when items depend on each other", () => {
    it("should resolve them when they are called", () => {
      const { registerFunction } = createContainer();
      const isEven = registerFunction(
        "isEven",
        ["isOdd"],
        ({ isOdd }) =>
          (n: number): boolean =>
            n === 0 ? true : isOdd(n - 1),
      );
      registerFunction(
        "isOdd",
        ["isEven"],
        ({ isEven }) =>
          (n: number): boolean =>
            n === 0 ? false : isEven(n - 1),
      );

      expect(isEven(10)).toBe(true);
      expect(isEven(7)).toBe(false);
    });
  });

  describe("isolated()", () => {
    it("should provide the given dependencies", () => {
      const { registerFunction } = createContainer();
      registerFunction("format", [], () => (value: string) => value);
      const greet = registerFunction(
        "greet",
        ["format"],
        ({ format }) =>
          (name: string) =>
            `Hello ${format(name)}`,
      );

      expect(
        greet.withDeps(
          isolated({ format: (value: string) => value.toUpperCase() }),
        )("Ada"),
      ).toEqual("Hello ADA");
    });

    it("should not take the other dependencies from the container", () => {
      const { registerFunction } = createContainer();
      registerFunction("format", [], () => (value: string) => value);
      registerFunction("log", [], () => (_value: string) => {});
      const greet = registerFunction(
        "greet",
        ["format", "log"],
        ({ format, log }) =>
          (name: string) => {
            log(name);
            return format(name);
          },
      );

      expect(() =>
        greet.withDeps(isolated({ format: (value: string) => value }))("Ada"),
      ).toThrowError(
        /"greet" used its dependency "log", which was not overridden.*isolated\(\)/,
      );
    });

    it("should apply to components", () => {
      const { registerComponent, registerHook } = createContainer();
      registerHook("useName", [], () => () => "real");
      registerHook("useTitle", [], () => () => "real title");
      const Greeting = registerComponent(
        "Greeting",
        ["useName", "useTitle"],
        ({ useName, useTitle }) =>
          function Greeting({ withTitle }: { withTitle?: boolean }) {
            const name = useName();
            return <p>{withTitle ? `${useTitle()} ${name}` : name}</p>;
          },
      );
      const TestGreeting = Greeting.withDeps(
        isolated({ useName: () => "Ada" }),
      );

      render(<TestGreeting />);

      expect(screen.getByText("Ada")).toBeInTheDocument();
    });
  });

  describe("when an item is registered again (hot reload)", () => {
    function setup() {
      const registry = createContainer();
      const {
        registerComponent,
        registerConfig,
        registerFunction,
        registerHook,
      } = registry;
      const effects: string[] = [];

      registerConfig("CONFIG", { PREFIX: "config v1" });
      registerFunction(
        "getLabel",
        ["CONFIG"],
        ({ CONFIG }) =>
          () =>
            `${CONFIG.PREFIX} / label v1`,
      );
      registerHook(
        "useLabel",
        ["getLabel"],
        ({ getLabel }) =>
          function useLabel() {
            const [label, setLabel] = useState("");
            // Runs once per mount: `getLabel` is not a reactive value.
            useEffect(() => {
              effects.push(getLabel());
              setLabel(getLabel());
            }, []);
            return label;
          },
      );
      registerComponent(
        "Label",
        ["useLabel"],
        ({ useLabel }) =>
          function Label() {
            const [clicks, setClicks] = useState(0);
            return (
              <button data-testid="label" onClick={() => setClicks(clicks + 1)}>
                {useLabel()} / label clicks {clicks}
              </button>
            );
          },
      );
      // Imported once, before the reloads, like a module that is not reloaded.
      const App = registerComponent(
        "App",
        ["Label"],
        ({ Label }) =>
          function App() {
            const [clicks, setClicks] = useState(0);
            return (
              <div>
                <button data-testid="app" onClick={() => setClicks(clicks + 1)}>
                  app clicks {clicks}
                </button>
                <Label />
              </div>
            );
          },
      );

      render(<App />);
      fireEvent.click(screen.getByTestId("app"));
      fireEvent.click(screen.getByTestId("label"));

      return { ...registry, effects };
    }
    const text = (testId: string) => screen.getByTestId(testId).textContent;

    it("should render the initial items", () => {
      setup();

      expect(text("label")).toEqual("config v1 / label v1 / label clicks 1");
      expect(text("app")).toEqual("app clicks 1");
    });

    it("should use a new function, and remount the components that run it", () => {
      const { registerFunction, effects } = setup();

      act(() => {
        registerFunction("getLabel", [], () => () => "label v2");
      });

      // The effect ran again with the new function: the component remounted.
      expect(effects).toEqual(["config v1 / label v1", "label v2"]);
      expect(text("label")).toEqual("label v2 / label clicks 0");
      expect(text("app")).toEqual("app clicks 1");
    });

    it("should use a new config", () => {
      const { registerConfig } = setup();

      act(() => {
        registerConfig("CONFIG", { PREFIX: "config v2" });
      });

      expect(text("label")).toEqual("config v2 / label v1 / label clicks 0");
      expect(text("app")).toEqual("app clicks 1");
    });

    it("should use a new hook that calls other hooks", () => {
      const { registerHook } = setup();

      act(() => {
        registerHook("useLabel", [], () => () => "hook v2");
      });

      expect(text("label")).toEqual("hook v2 / label clicks 0");
      expect(text("app")).toEqual("app clicks 1");
    });

    it("should render a new component where the previous one was mounted", () => {
      const { registerComponent } = setup();

      act(() => {
        registerComponent(
          "Label",
          [],
          () =>
            function Label() {
              return <button data-testid="label">label component v2</button>;
            },
        );
      });

      expect(text("label")).toEqual("label component v2");
      expect(text("app")).toEqual("app clicks 1");
    });
  });
});
