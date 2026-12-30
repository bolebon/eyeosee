import { registerHook } from "./container";

export const useDecoratedMessage = registerHook(
  "useDecoratedMessage",
  ["decorateMessage"],
  ({ decorateMessage }) =>
    function useDecoratedMessage(message: string) {
      return decorateMessage(message);
    },
);
