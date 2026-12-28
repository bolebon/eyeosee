import { useState } from "react";
import { registerComponent } from "./eyeosee-container.gen";

export const App = registerComponent(
  "App",
  ["Greeting"],
  ({ Greeting }) =>
    function App() {
      const [name, setName] = useState("World");
      const [visits, setVisits] = useState(0);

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
        </main>
      );
    },
);
