import { useMemo } from "react";
import { registerHook } from "./eyeosee-container.gen";

export const useGreeting = registerHook(
  "useGreeting",
  ["formatGreeting"],
  ({ formatGreeting }) =>
    function useGreeting(name: string) {
      return useMemo(() => formatGreeting(name), [name]);
    },
);
