import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, renderHook, screen } from "@testing-library/react";
import { Container, ContainerItemType } from "../core/container";
import {
  registerComponentFactory,
  registerHookFactory,
  registerFunctionFactory,
  registerConfigFactory,
} from "../core/registration-helpers";

describe("Core", () => {
  const container = new Container<{
    CONFIG: { DECORATION: string };
    decorateMessage: (message: string) => string;
    useDecoratedMessage: (message: string) => string;
    MessageDecorator: React.ComponentType<{ message: string }>;
    PropsProbe: React.ComponentType<{ first?: string; second?: string }>;
  }>();

  const registerConfig = registerConfigFactory(container);
  const registerComponent = registerComponentFactory(container);
  const registerHook = registerHookFactory(container);
  const registerFunction = registerFunctionFactory(container);

  const config = registerConfig("CONFIG", {
    DECORATION: "**",
  });
  const decorateMessage = registerFunction("decorateMessage", ["CONFIG"])<
    [message: string],
    string
  >((message, deps) => {
    return `${deps.CONFIG.DECORATION} ${message} ${deps.CONFIG.DECORATION}`;
  });
  const useDecoratedMessage = registerHook("useDecoratedMessage", [
    "decorateMessage",
  ])<[message: string], string>((message, deps) => {
    return deps.decorateMessage(message);
  });
  const MessageDecorator = registerComponent("MessageDecorator", [
    "useDecoratedMessage",
  ])<{ message: string }>(({ message, __deps }) => {
    const decoratedMessage = __deps.useDecoratedMessage(message);

    return <p>{decoratedMessage}</p>;
  });

  describe("#registerConfig", () => {
    it("should return the config with metadata", () => {
      expect(config.DECORATION).toEqual("**");
      expect(config.__containerItemMetadata).toEqual({
        name: "CONFIG",
        type: ContainerItemType.CONFIG,
      });
    });

    it("should keep the metadata out of the config keys", () => {
      expect(Object.keys(config)).toEqual(["DECORATION"]);
      expect({ ...config }).toEqual({ DECORATION: "**" });
    });
  });

  describe("#registerFunction", () => {
    it("should return a function with metadata", () => {
      expect(decorateMessage.__containerItemMetadata).toEqual({
        name: "decorateMessage",
        type: ContainerItemType.FUNCTION,
      });
    });
  });

  describe("#registerHook", () => {
    it("should return a hook with metadata", () => {
      expect(useDecoratedMessage.__containerItemMetadata).toEqual({
        name: "useDecoratedMessage",
        type: ContainerItemType.HOOK,
      });
    });
  });

  describe("#registerComponent", () => {
    it("should return a component with metadata", () => {
      expect(MessageDecorator.__containerItemMetadata).toEqual({
        name: "MessageDecorator",
        type: ContainerItemType.COMPONENT,
      });
    });
  });

  it("should inject dependencies in every items", () => {
    render(<MessageDecorator message="Hello, world!" />);

    expect(screen.getByText("** Hello, world! **")).toBeInTheDocument();
  });

  it("should allow to override dependencies", () => {
    render(
      <MessageDecorator
        message="Hello, world!"
        __deps={{
          useDecoratedMessage: (message) => {
            return `## ${message} ##`;
          },
        }}
      />,
    );

    expect(screen.getByText("## Hello, world! ##")).toBeInTheDocument();

    const hook = renderHook(() =>
      useDecoratedMessage("Hello, world!", {
        decorateMessage: (message) => `%% ${message} %%`,
      }),
    );

    expect(hook.result.current).toEqual("%% Hello, world! %%");
  });

  describe("component props", () => {
    type Props = { first?: string; second?: string };
    const received: Array<Props & { __deps: unknown }> = [];
    const PropsProbe = registerComponent("PropsProbe", ["CONFIG"])<Props>((
      props,
    ) => {
      received.push(props);
      const { __deps, ...rest } = props;
      return <p data-testid="props-probe">{JSON.stringify(rest)}</p>;
    });
    const renderedProps = () => screen.getByTestId("props-probe").textContent;

    it("should pass a prop that appears after the first render", () => {
      const view = render(<PropsProbe first="a" />);
      expect(renderedProps()).toEqual('{"first":"a"}');

      view.rerender(<PropsProbe first="a" second="b" />);
      expect(renderedProps()).toEqual('{"first":"a","second":"b"}');
    });

    it("should pass props when their names change but their values do not", () => {
      const view = render(<PropsProbe first="a" />);

      view.rerender(<PropsProbe second="a" />);
      expect(renderedProps()).toEqual('{"second":"a"}');
    });

    it("should not make React warn when the number of props changes", () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const view = render(<PropsProbe first="a" />);

      view.rerender(<PropsProbe first="a" second="b" />);
      view.rerender(<PropsProbe />);

      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it("should keep the same dependencies object between renders", () => {
      received.length = 0;
      const override = { DECORATION: "##" };
      const view = render(
        <PropsProbe first="a" __deps={{ CONFIG: override }} />,
      );

      view.rerender(<PropsProbe first="b" __deps={{ CONFIG: override }} />);
      expect(received).toHaveLength(2);
      expect(received[1].__deps).toBe(received[0].__deps);

      view.rerender(
        <PropsProbe first="b" __deps={{ CONFIG: { DECORATION: "%%" } }} />,
      );
      expect(received[2].__deps).not.toBe(received[0].__deps);
      expect(received[2].__deps).toEqual({ CONFIG: { DECORATION: "%%" } });
    });
  });
});
