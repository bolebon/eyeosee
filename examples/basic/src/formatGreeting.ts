import { registerFunction } from "./eyeosee-container.gen";

export const formatGreeting = registerFunction(
  "formatGreeting",
  ["CONFIG"],
  ({ CONFIG }) =>
    (name: string) =>
      `${CONFIG.GREETING}, ${name}!`,
);
