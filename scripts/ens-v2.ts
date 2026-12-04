import { type Hex, parseAbi, toFunctionSelector } from "viem";

// Sepolia ENSv2 deployment, from https://docs.ens.domains/learn/deployments ("Sepolia (ENSv2)").
// The ABIs below are the ones these deployed bytecodes carry (checked by selector in preflight),
// which differ from contracts-v2 main: here setText takes a DNS-encoded name and roles are
// granted with grantSetterRoles. If ENS redeploys (contracts-v2 issue 511), refresh both.
export const SEPOLIA_V2 = {
  ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
  verifiableFactory: "0xda70306c98e97ece36f997a21368e53298572991",
  permissionedResolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c",
  // VERIFY: ensjs 5.4.0 lists 0x0822d199699f0a9D378617817a1439663234a126 for this one instead.
  userRegistryImpl: "0x9bd8a88719068d09ecee662f36c0e3856708366a",
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
} as const satisfies Record<string, Hex>;

export const ALL_ROLES = BigInt(`0x${"1".repeat(64)}`);
export const ROLE_SET_RESOLVER = 1n << 24n;
export const ROLE_SET_TEXT = 1n << 4n;
export const REGISTERED = 2;

export const registryAbi = parseAbi([
  "function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))",
  "function getResolver(string label) view returns (address)",
  "function getSubregistry(string label) view returns (address)",
  "function setResolver(uint256 anyId, address resolver)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256 tokenId)",
]);
export const factoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
]);
export const resolverInitAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
]);
export const userRegistryInitAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants)",
]);
export const resolverAbi = parseAbi([
  "function setText(bytes name, string key, string value)",
  "function setData(bytes name, string key, bytes value)",
  "function multicall(bytes[] data) returns (bytes[])",
  "function grantSetterRoles(bytes setter, address account)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
]);

// Selectors the script relies on; each must appear in the deployed bytecode of its contract.
const selectorsOf = (sigs: string[]) => sigs.map((s) => ({ sig: s, id: toFunctionSelector(s) }));
export const REQUIRED_SELECTORS = {
  resolver: selectorsOf([
    "initialize((address,uint256)[],bytes[])",
    "setText(bytes,string,string)",
    "setData(bytes,string,bytes)",
    "grantSetterRoles(bytes,address)",
    "multicall(bytes[])",
  ]),
  registry: selectorsOf([
    "register(string,address,address,address,uint256,uint64)",
    "setResolver(uint256,address)",
    "setSubregistry(uint256,address)",
    "getState(uint256)",
  ]),
  userRegistry: selectorsOf(["initialize((address,uint256)[])"]),
  factory: selectorsOf(["deployProxy(address,uint256,bytes)"]),
} as const;
