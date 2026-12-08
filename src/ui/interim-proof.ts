import { type ProofVerifier, recoverAddressOfDigest, toChecksumAddress } from "../protocol";

/** Checks a 65 byte wallet signature carried in an answer's proof slot. */
export const verifySignatureAsProof: ProofVerifier = ({ digest, address, proof }) => {
  const recovered = recoverAddressOfDigest(digest, proof);
  return recovered.ok && recovered.value === toChecksumAddress(address);
};
