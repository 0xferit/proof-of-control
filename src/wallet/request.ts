import { fail, ok, type Result } from "../protocol";
import { describeWalletError } from "./errors";

/** The part of an EIP-1193 provider this tool uses. */
export type Eip1193Provider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
};

const ALLOWED_METHODS = [
  "eth_requestAccounts",
  "eth_accounts",
  "eth_chainId",
  "personal_sign",
  "wallet_requestPermissions",
  "wallet_revokePermissions",
] as const;

/** The only wallet methods this tool ever calls; nothing here can send a transaction. */
export type AllowedMethod = (typeof ALLOWED_METHODS)[number];

export type WalletProblem = {
  kind: "rejected" | "unauthorized" | "unsupported" | "locked" | "other";
  code?: number;
};

/**
 * The single place the page talks to a wallet. Refuses any method outside the allowlist, so a
 * transaction or approval request cannot be added without changing this list.
 */
export async function walletRequest(
  provider: Eip1193Provider,
  method: AllowedMethod,
  params?: unknown[],
): Promise<Result<unknown, WalletProblem>> {
  if (!ALLOWED_METHODS.includes(method)) {
    throw new Error(`wallet method ${method} is not allowed`);
  }
  try {
    return ok(await provider.request(params === undefined ? { method } : { method, params }));
  } catch (error) {
    return fail(describeWalletError(error));
  }
}
