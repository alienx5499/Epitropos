import { Loader } from "../../components/loader.tsx";
import { SiteHeader } from "../../components/site-chrome.tsx";

export default function LedgerLoading() {
  return (
    <>
      <SiteHeader current="ledger" />
      <main id="main" className="loader-stage">
        <Loader label="Reading the ledger…" />
      </main>
    </>
  );
}
