import { ContainerInitializer } from "./admin-container.gen";
import { AdminPanel } from "./AdminPanel";

// The entry point of the admin area. The application loads it lazily, and it
// initializes the container of the admin area before rendering it.
export default function Admin() {
  return (
    <ContainerInitializer fallback={<p>Loading the admin container...</p>}>
      <AdminPanel />
    </ContainerInitializer>
  );
}
