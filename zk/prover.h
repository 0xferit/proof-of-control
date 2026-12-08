#ifndef WALLET_PROOF_ZK_PROVER_H_
#define WALLET_PROOF_ZK_PROVER_H_

#include <cstdint>
#include <vector>

#include "api.h"
#include "witness.h"

namespace wallet_proof {

/** Proves `in` without zk_prove's digest range check, as a prover that skips it could; returns
 * ZK_BAD_INPUT when no signature witness can be built, or ZK_PROVE_FAILED when the inputs fail
 * another of the circuit's checks, such as a key that does not hash to the address. */
ZkStatus prove_statement(const SignatureInputs& in, std::vector<uint8_t>& proof);

}

#endif
