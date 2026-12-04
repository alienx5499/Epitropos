import { REPUTATION_KEY } from "@epitropos/escrow";
import {
  decodeFunctionResult,
  encodeFunctionData,
  formatEther,
  type Hex,
  keccak256,
  type PublicClient,
  stringToHex,
  toHex,
  zeroAddress,
} from "viem";
import { labelhash, normalize, packetToBytes } from "viem/ens";
import { PAYMENT_PREFERENCE_KEY, paymentPreference } from "./ens-payment.ts";
import { type NameRecords, PARENT } from "./ens-records.ts";
import {
  ALL_ROLES,
  factoryAbi,
  REGISTERED,
  REQUIRED_SELECTORS,
  ROLE_SET_RESOLVER,
  ROLE_SET_TEXT,
  registryAbi,
  resolverAbi,
  resolverInitAbi,
  userRegistryInitAbi,
  SEPOLIA_V2 as V2,
} from "./ens-v2.ts";

export type Rpc = Pick<
  PublicClient,
  | "getCode"
  | "readContract"
  | "call"
  | "estimateGas"
  | "getGasPrice"
  | "waitForTransactionReceipt"
  | "getEnsText"
>;
export type Signer = { address: Hex; send: (tx: { to: Hex; data: Hex }) => Promise<Hex> };
export type Seller = { records: NameRecords; asset: string };
export type PublishInput = {
  rpc: Rpc;
  signer: Signer;
  send: boolean;
  agent: Hex;
  escrow: NameRecords;
  sellers: Seller[];
  log: (line: string) => void;
};
export type PlannedTx = { n: number; what: string; to: Hex; gas: bigint | null };

const dns = (name: string): Hex => toHex(packetToBytes(normalize(name)));
const label = (name: string) => name.split(".")[0] as string;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const textCalls = (n: NameRecords): Hex[] =>
  n.texts.map((t) =>
    encodeFunctionData({
      abi: resolverAbi,
      functionName: "setText",
      args: [dns(n.name), t.key, t.value],
    }),
  );

// Wording for a redeploy is fixed because the fix is always the same: refresh the addresses.
const redeployed = (what: string) =>
  new Error(
    `${what}. Sepolia ENSv2 was probably redeployed (contracts-v2 issue 511): refresh the ` +
      "addresses and ABIs from https://docs.ens.domains/learn/deployments and scripts/ens-v2.ts",
  );

const preflight = async (rpc: Rpc, owner: Hex) => {
  const targets = [
    ["ETH registry", V2.ethRegistry, REQUIRED_SELECTORS.registry],
    ["verifiable factory", V2.verifiableFactory, REQUIRED_SELECTORS.factory],
    [
      "permissioned resolver implementation",
      V2.permissionedResolverImpl,
      REQUIRED_SELECTORS.resolver,
    ],
    ["user registry implementation", V2.userRegistryImpl, REQUIRED_SELECTORS.userRegistry],
    ["universal resolver", V2.universalResolver, []],
  ] as const;
  for (const [what, address, selectors] of targets) {
    const code = await rpc.getCode({ address });
    if (!code || code === "0x") throw redeployed(`${what} ${address} has no code`);
    for (const s of selectors) {
      if (!code.includes(s.id.slice(2))) throw redeployed(`${what} no longer has ${s.sig}`);
    }
  }
  const state = await rpc.readContract({
    address: V2.ethRegistry,
    abi: registryAbi,
    functionName: "getState",
    args: [BigInt(labelhash(label(PARENT)))],
  });
  if (state.status !== REGISTERED) throw redeployed(`${PARENT} is not registered`);
  if (!same(state.latestOwner, owner)) {
    throw new Error(`${PARENT} is owned by ${state.latestOwner}, not by the signer ${owner}`);
  }
  return state;
};

// Plans every transaction; with `send` it also sends them in order. One code path, so the dry
// run lists exactly what a send would do.
export const publish = async (d: PublishInput): Promise<PlannedTx[]> => {
  const { rpc, signer, log } = d;
  const state = await preflight(rpc, signer.address);
  log(
    `${PARENT} owned by ${signer.address}, expires ${new Date(Number(state.expiry) * 1000).toISOString()}`,
  );
  log(
    `Every seller subname stays owned by ${signer.address}; none is transferred to a seller. ` +
      `Agent ${d.agent} gets setText on ${REPUTATION_KEY} only: no other key, no address ` +
      "record, no registry role.",
  );
  const plan: PlannedTx[] = [];

  const tx = async (what: string, to: Hex, data: Hex) => {
    const n = plan.length + 1;
    if (d.send) {
      const hash = await signer.send({ to, data });
      const receipt = await rpc.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`${what} reverted: ${hash}`);
      log(`${n}. ${what}: https://sepolia.etherscan.io/tx/${hash}`);
      plan.push({ n, what, to, gas: receipt.gasUsed });
      return;
    }
    // Later steps act on contracts an earlier step deploys, so they cannot be estimated yet.
    const gas = await rpc.estimateGas({ account: signer.address, to, data }).catch(() => null);
    log(
      `${n}. ${what}\n     to ${to}  gas ${gas === null ? "not estimable before earlier steps" : gas}`,
    );
    plan.push({ n, what, to, gas });
  };

  const deploy = async (what: string, impl: Hex, init: Hex): Promise<Hex> => {
    const salt = BigInt(keccak256(stringToHex(`${what}:${signer.address}:${Date.now()}`)));
    const data = encodeFunctionData({
      abi: factoryAbi,
      functionName: "deployProxy",
      args: [impl, salt, init],
    });
    // A call before sending tells the proxy address, which the next steps need.
    const out = await rpc.call({ account: signer.address, to: V2.verifiableFactory, data });
    const address = decodeFunctionResult({
      abi: factoryAbi,
      functionName: "deployProxy",
      data: out.data as Hex,
    });
    await tx(`deploy ${what} at ${address}`, V2.verifiableFactory, data);
    return address;
  };

  const grants = [{ account: signer.address, roleBitmap: ALL_ROLES }] as const;
  const newResolver = (what: string) =>
    deploy(
      what,
      V2.permissionedResolverImpl,
      encodeFunctionData({ abi: resolverInitAbi, functionName: "initialize", args: [grants, []] }),
    );

  const parentLabel = label(PARENT);
  const parentId = BigInt(labelhash(parentLabel));
  const lookup = (fn: "getResolver" | "getSubregistry", at: Hex, l: string) =>
    rpc.readContract({
      address: at,
      abi: registryAbi,
      functionName: fn,
      args: [l],
    }) as Promise<Hex>;

  let parentResolver = await lookup("getResolver", V2.ethRegistry, parentLabel);
  if (parentResolver === zeroAddress) {
    parentResolver = await newResolver("parent resolver");
    await tx(
      `set resolver of ${PARENT}`,
      V2.ethRegistry,
      encodeFunctionData({
        abi: registryAbi,
        functionName: "setResolver",
        args: [parentId, parentResolver],
      }),
    );
  } else log(`${PARENT} resolver ${parentResolver}`);

  let subregistry = await lookup("getSubregistry", V2.ethRegistry, parentLabel);
  if (subregistry === zeroAddress) {
    subregistry = await deploy(
      "subregistry",
      V2.userRegistryImpl,
      encodeFunctionData({ abi: userRegistryInitAbi, functionName: "initialize", args: [grants] }),
    );
    await tx(
      `set subregistry of ${PARENT}`,
      V2.ethRegistry,
      encodeFunctionData({
        abi: registryAbi,
        functionName: "setSubregistry",
        args: [parentId, subregistry],
      }),
    );
  } else log(`${PARENT} subregistry ${subregistry}`);

  const multicall = (calls: Hex[]) =>
    encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] });

  await tx(
    `write ${d.escrow.texts.length} records of ${PARENT}`,
    parentResolver,
    multicall(textCalls(d.escrow)),
  );

  // The agent may set only the reputation text key. A grant covers a key on every name its
  // resolver serves, so each seller gets its own resolver to keep the agent off the others.
  const reputationSetter = encodeFunctionData({
    abi: resolverAbi,
    functionName: "setText",
    args: ["0x00", REPUTATION_KEY, ""],
  });
  const sellerResolvers = new Map<string, Hex>();
  for (const s of d.sellers) {
    const name = s.records.name;
    const l = label(name);
    const subCode = await rpc.getCode({ address: subregistry });
    const existing =
      subCode && subCode !== "0x" ? await lookup("getResolver", subregistry, l) : zeroAddress;
    let resolver = existing;
    if (existing === zeroAddress) {
      resolver = await newResolver(`resolver of ${name}`);
      await tx(
        `create ${name}`,
        subregistry,
        encodeFunctionData({
          abi: registryAbi,
          functionName: "register",
          args: [
            l,
            signer.address,
            zeroAddress,
            resolver,
            ROLE_SET_RESOLVER | (ROLE_SET_RESOLVER << 128n),
            state.expiry,
          ],
        }),
      );
    } else log(`${name} exists, resolver ${existing}`);
    sellerResolvers.set(name, resolver);
    const preference = encodeFunctionData({
      abi: resolverAbi,
      functionName: "setData",
      args: [dns(name), PAYMENT_PREFERENCE_KEY, paymentPreference(s.asset)],
    });
    await tx(
      `write ${s.records.texts.length} text records and ${PAYMENT_PREFERENCE_KEY} of ${name}`,
      resolver,
      multicall([...textCalls(s.records), preference]),
    );
    await tx(
      `let agent ${d.agent} set ${REPUTATION_KEY} on ${name}`,
      resolver,
      encodeFunctionData({
        abi: resolverAbi,
        functionName: "grantSetterRoles",
        args: [reputationSetter, d.agent],
      }),
    );
  }

  const gas = plan.reduce((sum, p) => sum + (p.gas ?? 0n), 0n);
  const price = await rpc.getGasPrice().catch(() => null);
  log(
    `${plan.length} transactions, ${gas} gas${d.send ? " used" : " estimable"}` +
      (price ? `, about ${formatEther(gas * price)} ETH at ${price} wei per gas` : ""),
  );
  if (d.send) await verify(d, sellerResolvers);
  return plan;
};

// Reads back through the public resolver path, so a broken link shows up here and not in the demo.
const verify = async (d: PublishInput, sellerResolvers: Map<string, Hex>) => {
  for (const [name, resolver] of sellerResolvers) {
    const v = await d.rpc.getEnsText({ name: normalize(name), key: "eth.epitropos.promise" });
    d.log(`read back ${name} promise = ${v ?? "(empty)"}`);
    const granted = await d.rpc
      .readContract({
        address: resolver,
        abi: resolverAbi,
        functionName: "hasRoles",
        args: [BigInt(keccak256(stringToHex(REPUTATION_KEY))), ROLE_SET_TEXT, d.agent],
      })
      .catch(() => null);
    d.log(`agent holds setText on ${REPUTATION_KEY} for ${name}: ${granted ?? "unknown"}`);
  }
  const mcp = await d.rpc.getEnsText({ name: normalize(PARENT), key: "agent-endpoint[mcp]" });
  d.log(`read back ${PARENT} agent-endpoint[mcp] = ${mcp ?? "(empty)"}`);
};
