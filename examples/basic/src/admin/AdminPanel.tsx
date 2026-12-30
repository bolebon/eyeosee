import { registerComponent } from "./admin-container.gen";
// An item of another container is not a dependency: it is imported and used
// like any other value.
import { formatGreeting } from "../formatGreeting";

export const AdminPanel = registerComponent(
  "AdminPanel",
  ["formatRole"],
  ({ formatRole }) =>
    function AdminPanel() {
      return (
        <section>
          <p data-testid="admin-greeting">{formatGreeting("admin")}</p>
          <p data-testid="admin-role">{formatRole("owner")}</p>
        </section>
      );
    },
);
