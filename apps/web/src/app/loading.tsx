import { Loader } from "../components/loader.tsx";

export default function Loading() {
  return (
    <main id="main" className="loader-stage" style={{ minHeight: "100svh" }}>
      <Loader />
    </main>
  );
}
