import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { escrowStoreContract } from "../support/store-contract.ts";

escrowStoreContract("memory", () => new MemoryEscrowStore());
