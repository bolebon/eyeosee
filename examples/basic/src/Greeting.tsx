import { useState } from "react";
import { registerComponent } from "./eyeosee-container.gen";

type GreetingProps = {
  name: string;
};

export const Greeting = registerComponent("Greeting", [
  "useGreeting",
])<GreetingProps>(({ name, __deps }) => {
  const greeting = __deps.useGreeting(name);
  const [waves, setWaves] = useState(0);

  return (
    <section>
      <p data-testid="greeting">{greeting}</p>
      <button data-testid="wave" onClick={() => setWaves(waves + 1)}>
        Waves: {waves}
      </button>
    </section>
  );
});
