import type { WalletProblem } from "./request";

/** EIP-1193 and JSON-RPC error codes a wallet answers with. */
export const PROVIDER_ERROR_CODES = {
  userRejected: 4001,
  unauthorized: 4100,
  unsupportedMethod: 4200,
  methodNotFound: -32601,
} as const;

const { userRejected, unauthorized, unsupportedMethod, methodNotFound } = PROVIDER_ERROR_CODES;

/** Maps an EIP-1193 error object to the problem a person can act on. */
export function describeWalletError(error: unknown): WalletProblem {
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "number"
      ? error.code
      : undefined;
  switch (code) {
    case userRejected:
      return { kind: "rejected", code };
    case unauthorized:
      return { kind: "unauthorized", code };
    case unsupportedMethod:
    case methodNotFound:
      return { kind: "unsupported", code };
    default:
      return code === undefined ? { kind: "other" } : { kind: "other", code };
  }
}
