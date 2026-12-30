import { useEffect, useRef, useState } from "react";
import type { FC, PropsWithChildren, ReactNode } from "react";

export type ContainerInitializerProps = PropsWithChildren<{
  fallback: ReactNode;
  /** Called once if the container fails to initialize. */
  onError?: (error: unknown) => void;
}>;

type InitState =
  | { status: "pending" }
  | { status: "ready" }
  | { status: "error"; error: unknown };

export function containerInitializerFactory(initFn: () => Promise<void>) {
  const ContainerInitializer: FC<ContainerInitializerProps> = ({
    children,
    fallback,
    onError,
  }) => {
    const [state, setState] = useState<InitState>({ status: "pending" });
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;

    useEffect(() => {
      let cancelled = false;

      // `Promise.resolve().then(initFn)` also catches a synchronous throw.
      Promise.resolve()
        .then(initFn)
        .then(
          () => {
            if (!cancelled) {
              setState({ status: "ready" });
            }
          },
          (error: unknown) => {
            if (!cancelled) {
              onErrorRef.current?.(error);
              setState({ status: "error", error });
            }
          },
        );

      return () => {
        cancelled = true;
      };
    }, []);

    if (state.status === "error") {
      // Rethrow while rendering so the nearest error boundary handles it,
      // instead of showing the fallback forever.
      throw state.error;
    }

    return state.status === "ready" ? children : fallback;
  };

  return ContainerInitializer;
}
