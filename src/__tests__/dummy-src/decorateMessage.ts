import { registerFunction } from "./container";

export const decorateMessage = registerFunction(
  "decorateMessage",
  ["CONFIG"],
  ({ CONFIG }) =>
    (message: string) =>
      `${CONFIG.DECORATION} ${message} ${CONFIG.DECORATION}`,
);
