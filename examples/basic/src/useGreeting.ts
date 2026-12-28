import { useMemo } from "react";
import { registerHook } from "./eyeosee-container.gen";

export const useGreeting = registerHook("useGreeting", ["formatGreeting"])<
  [name: string],
  string
>((name, deps) => {
  return useMemo(() => deps.formatGreeting(name), [name, deps]);
});
