import { registerFunction } from "./admin-container.gen";

export const formatRole = registerFunction(
  "formatRole",
  [],
  () => (role: string) => `Role: ${role}`,
);
