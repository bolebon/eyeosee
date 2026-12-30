import { lazy, Suspense, useState } from "react";
import { registerComponent } from "./eyeosee-container.gen";

// The admin area is registered in its own container: see src/admin.
const Admin = lazy(() => import("./admin"));

export const App = registerComponent(
  "App",
  ["Greeting"],
  ({ Greeting }) =>
    function App() {
      const [name, setName] = useState("World");
      const [visits, setVisits] = useState(0);
      const [isAdminOpen, setIsAdminOpen] = useState(false);

      return (
        <main>
          <h1 data-testid="title">EyeOSee example</h1>
          <label>
            Name{" "}
            <input
              data-testid="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button data-testid="visit" onClick={() => setVisits(visits + 1)}>
            Visits: {visits}
          </button>
          <Greeting name={name} />
          <button data-testid="open-admin" onClick={() => setIsAdminOpen(true)}>
            Open the admin area
          </button>
          {isAdminOpen && (
            <Suspense fallback={<p>Loading the admin area...</p>}>
              <Admin />
            </Suspense>
          )}
        </main>
      );
    },
);
