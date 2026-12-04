// Publishes the seller promises on Sepolia ENSv2: gives epitropos.eth a resolver if it has none,
// creates weather.epitropos.eth and stale.epitropos.eth, and writes their text records, including
// the ENSIP-26 agent-context and agent-endpoint[mcp] that let other agents find the MCP server.
// Dry run (prints the plan, sends nothing):
//   bun --env-file=<path to .env> scripts/publish-promise.ts
// Send (Prabal only):
//   RUN_LIVE=1 bun --env-file=<path to .env> scripts/publish-promise.ts --send
// Needs SEPOLIA_PRIVATE_KEY, SEPOLIA_RPC_URL, SELLER_ACCOUNT_ID, APP_URL; SELLER_BASE_URL defaults
// to APP_URL + "/seller".
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  type Hex,
  http,
  keccak256,
  parseAbi,
  stringToHex,
  toHex,
  zeroAddress,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { labelhash, normalize, packetToBytes } from "viem/ens";
import { buildRecords, escrowRecords, type NameRecords, PARENT } from "./ens-records.ts";
import { need } from "./env.ts";
import stale from "./promises/stale.json";
import weather from "./promises/weather.json";

// Sepolia ENSv2 deployment, from https://docs.ens.domains/learn/deployments ("Sepolia (ENSv2)"),
// each confirmed to hold code with eth_getCode on 2 Dec 2026.
const ETH_REGISTRY = "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4";
const VERIFIABLE_FACTORY = "0xda70306c98e97ece36f997a21368e53298572991";
const PERMISSIONED_RESOLVER_IMPL = "0x115eb53f0c60696633855f90b138178fb40b2b2c";
// VERIFY: ensjs 5.4.0 lists 0x0822d199699f0a9D378617817a1439663234a126 for this one instead.
const USER_REGISTRY_IMPL = "0x9bd8a88719068d09ecee662f36c0e3856708366a";

const ALL_ROLES = BigInt(`0x${"1".repeat(64)}`);
const ROLE_SET_RESOLVER = 1n << 24n;
const REGISTERED = 2;

const registryAbi = parseAbi([
  "function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))",
  "function getResolver(string label) view returns (address)",
  "function getSubregistry(string label) view returns (address)",
  "function setResolver(uint256 anyId, address resolver)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256 tokenId)",
]);
const factoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
]);
const grantsAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
]);
const userRegistryInitAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants)",
]);
const resolverAbi = parseAbi([
  "function setText(bytes name, string key, string value)",
  "function multicall(bytes[] data) returns (bytes[])",
]);

const send = process.argv.includes("--send");
if (send && process.env.RUN_LIVE !== "1")
  throw new Error("set RUN_LIVE=1 with --send to write on Sepolia");

const appUrl = need("APP_URL");
const sellerBase = process.env.SELLER_BASE_URL || `${appUrl.replace(/\/$/, "")}/seller`;
const env = { payTo: need("SELLER_ACCOUNT_ID"), sellerBase };
const names: NameRecords[] = [
  escrowRecords(appUrl),
  buildRecords(weather, env),
  buildRecords(stale, env),
];

const rawKey = need("SEPOLIA_PRIVATE_KEY");
const account = privateKeyToAccount((rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`) as Hex);
const transport = http(need("SEPOLIA_RPC_URL"), { timeout: 20_000 });
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account });

const dnsName = (name: string): Hex => toHex(packetToBytes(normalize(name)));
const parentLabel = PARENT.split(".")[0] as string;
const parentId = BigInt(labelhash(parentLabel));
const freshSalt = (kind: string) =>
  BigInt(keccak256(stringToHex(`${kind}:${account.address}:${Date.now()}`)));

const log = (msg: string) => console.log(msg);

const write = async (what: string, req: Parameters<typeof wallet.writeContract>[0]) => {
  if (!send) {
    log(`[dry] ${what}`);
    return null;
  }
  const hash = await wallet.writeContract(req);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  log(`${what}: https://sepolia.etherscan.io/tx/${hash}`);
  return hash;
};

// Deploys a proxy and returns its address; the simulation tells the address before sending.
const deploy = async (what: string, impl: Hex, data: Hex): Promise<Hex> => {
  const args = [impl, freshSalt(what), data] as const;
  const sim = await pub.simulateContract({
    account,
    address: VERIFIABLE_FACTORY,
    abi: factoryAbi,
    functionName: "deployProxy",
    args,
  });
  await write(`deploy ${what} at ${sim.result}`, sim.request);
  return sim.result;
};

const state = await pub.readContract({
  address: ETH_REGISTRY,
  abi: registryAbi,
  functionName: "getState",
  args: [parentId],
});
if (
  state.status !== REGISTERED ||
  state.latestOwner.toLowerCase() !== account.address.toLowerCase()
) {
  throw new Error(`${PARENT} is not registered to the SEPOLIA_PRIVATE_KEY wallet`);
}
log(
  `${PARENT} owned by ${account.address}, expires ${new Date(Number(state.expiry) * 1000).toISOString()}`,
);

let resolver = (await pub.readContract({
  address: ETH_REGISTRY,
  abi: registryAbi,
  functionName: "getResolver",
  args: [parentLabel],
})) as Hex;
if (resolver === zeroAddress) {
  const init = encodeFunctionData({
    abi: grantsAbi,
    functionName: "initialize",
    args: [[{ account: account.address, roleBitmap: ALL_ROLES }], []],
  });
  resolver = await deploy("resolver", PERMISSIONED_RESOLVER_IMPL, init);
  await write(`set resolver of ${PARENT}`, {
    account,
    chain: sepolia,
    address: ETH_REGISTRY,
    abi: registryAbi,
    functionName: "setResolver",
    args: [parentId, resolver],
  });
} else {
  log(`${PARENT} resolver ${resolver}`);
}

let subregistry = (await pub.readContract({
  address: ETH_REGISTRY,
  abi: registryAbi,
  functionName: "getSubregistry",
  args: [parentLabel],
})) as Hex;
if (subregistry === zeroAddress) {
  const init = encodeFunctionData({
    abi: userRegistryInitAbi,
    functionName: "initialize",
    args: [[{ account: account.address, roleBitmap: ALL_ROLES }]],
  });
  subregistry = await deploy("subregistry", USER_REGISTRY_IMPL, init);
  await write(`set subregistry of ${PARENT}`, {
    account,
    chain: sepolia,
    address: ETH_REGISTRY,
    abi: registryAbi,
    functionName: "setSubregistry",
    args: [parentId, subregistry],
  });
} else {
  log(`${PARENT} subregistry ${subregistry}`);
}

// Subnames point at the parent's resolver, which holds every record under its own roles.
for (const n of names.filter((x) => x.name !== PARENT)) {
  const label = n.name.split(".")[0] as string;
  const sub = send
    ? await pub.readContract({
        address: subregistry,
        abi: registryAbi,
        functionName: "getState",
        args: [BigInt(labelhash(label))],
      })
    : null;
  if (sub?.status === REGISTERED) {
    log(`${n.name} already exists`);
    continue;
  }
  await write(`create ${n.name}`, {
    account,
    chain: sepolia,
    address: subregistry,
    abi: registryAbi,
    functionName: "register",
    args: [
      label,
      account.address,
      zeroAddress,
      resolver,
      ROLE_SET_RESOLVER | (ROLE_SET_RESOLVER << 128n),
      state.expiry,
    ],
  });
}

const calls = names.flatMap((n) =>
  n.texts.map((t) =>
    encodeFunctionData({
      abi: resolverAbi,
      functionName: "setText",
      args: [dnsName(n.name), t.key, t.value],
    }),
  ),
);
for (const n of names) for (const t of n.texts) log(`  ${n.name}  ${t.key} = ${t.value}`);
await write(`write ${calls.length} text records`, {
  account,
  chain: sepolia,
  address: resolver,
  abi: resolverAbi,
  functionName: "multicall",
  args: [calls],
});

if (send) {
  for (const n of names) {
    const v = await pub.getEnsText({
      name: normalize(n.name),
      key: n.texts[1]?.key ?? "agent-endpoint[web]",
    });
    log(`read back ${n.name} agent-endpoint[web] = ${v ?? "(empty)"}`);
  }
  const mcp = await pub.getEnsText({ name: normalize(PARENT), key: "agent-endpoint[mcp]" });
  log(`read back ${PARENT} agent-endpoint[mcp] = ${mcp ?? "(empty)"}`);
}
