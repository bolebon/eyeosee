import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { containerInitializerFactory } from "../core/container-initializer-factory";

class ErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { message?: string }
> {
  state: { message?: string } = {};

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render() {
    return this.state.message !== undefined ? (
      <p>Caught: {this.state.message}</p>
    ) : (
      this.props.children
    );
  }
}

describe("ContainerInitializer", () => {
  it("should render the fallback, then the children once initialized", async () => {
    let finishInit!: () => void;
    const initialization = new Promise<void>((resolve) => {
      finishInit = resolve;
    });
    const ContainerInitializer = containerInitializerFactory(
      () => initialization,
    );

    render(
      <ContainerInitializer fallback={<p>Initializing...</p>}>
        <p>Ready</p>
      </ContainerInitializer>,
    );

    expect(screen.getByText("Initializing...")).toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();

    finishInit();

    await waitFor(() => {
      expect(screen.getByText("Ready")).toBeInTheDocument();
    });
    expect(screen.queryByText("Initializing...")).not.toBeInTheDocument();
  });

  describe("when the initialization fails", () => {
    const initError = new Error("Failed to load a module");

    it("should hand the error to the nearest error boundary", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const ContainerInitializer = containerInitializerFactory(() =>
        Promise.reject(initError),
      );

      render(
        <ErrorBoundary>
          <ContainerInitializer fallback={<p>Initializing...</p>}>
            <p>Ready</p>
          </ContainerInitializer>
        </ErrorBoundary>,
      );

      await waitFor(() => {
        expect(
          screen.getByText("Caught: Failed to load a module"),
        ).toBeInTheDocument();
      });
      expect(screen.queryByText("Initializing...")).not.toBeInTheDocument();
      expect(screen.queryByText("Ready")).not.toBeInTheDocument();
      consoleError.mockRestore();
    });

    it("should call onError once with the error", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const onError = vi.fn();
      const ContainerInitializer = containerInitializerFactory(() =>
        Promise.reject(initError),
      );

      render(
        <ErrorBoundary>
          <ContainerInitializer
            fallback={<p>Initializing...</p>}
            onError={onError}
          >
            <p>Ready</p>
          </ContainerInitializer>
        </ErrorBoundary>,
      );

      await waitFor(() => {
        expect(screen.getByText(/^Caught:/)).toBeInTheDocument();
      });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(initError);
      consoleError.mockRestore();
    });

    it("should also catch an initializer that throws synchronously", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const ContainerInitializer = containerInitializerFactory(() => {
        throw initError;
      });

      render(
        <ErrorBoundary>
          <ContainerInitializer fallback={<p>Initializing...</p>}>
            <p>Ready</p>
          </ContainerInitializer>
        </ErrorBoundary>,
      );

      await waitFor(() => {
        expect(
          screen.getByText("Caught: Failed to load a module"),
        ).toBeInTheDocument();
      });
      consoleError.mockRestore();
    });
  });
});
