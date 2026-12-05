import { type Hex, toHex } from "viem";
import { normalize, packetToBytes } from "viem/ens";

// The DNS wire form resolvers take as the name argument of setText and friends.
export const dnsName = (name: string): Hex => toHex(packetToBytes(normalize(name)));
