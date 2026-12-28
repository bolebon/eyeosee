import { registerFunction } from "./eyeosee-container.gen";

export const formatGreeting = registerFunction("formatGreeting", ["CONFIG"])<
  [name: string],
  string
>((name, deps) => {
  return `${deps.CONFIG.GREETING}, ${name}!`;
});
