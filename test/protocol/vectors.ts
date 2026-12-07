import type { Address } from "../../src/protocol";

export type EvmVector = { address: Address; message: string; signature: string };

export const EVM_VECTORS: EvmVector[] = [
  {
    address: "0x2c7536E3605D9C16a7a3D7b1898e529396a65c23",
    message: "Hello World",
    signature:
      "0x6f267aa61dda3067280942299172e2b9f6b4252b492e7c0343ecce6e7edfe0b24110a805ba6777e4303501ea9dfae133855f4ee2e34fd0444bb23d11f296eef31c",
  },
  {
    address: "0x2c7536E3605D9C16a7a3D7b1898e529396a65c23",
    message: "",
    signature:
      "0x8a68b4e66cd2b575338e16069d7b65f6f67c7ceae8945dccf8cb7bdb06278d933dd9c888f3444ca4698464079a067ad3cfffe96d493b8ecf56885169d0fdfe7d1b",
  },
  {
    address: "0x2c7536E3605D9C16a7a3D7b1898e529396a65c23",
    message: "I\u2665SF",
    signature:
      "0x87f6856afaa7684bc6ecccef96246c155da984e7889dbdda1ae59940bdab8e676cd3055bd38ac073cd5710e3040f1ed08073ca026266caeb097213d52665c4c01b",
  },
  {
    address: "0x2c7536E3605D9C16a7a3D7b1898e529396a65c23",
    message:
      "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    signature:
      "0xad754486091e6e028d2e8f448eb4189f410d55f569e483341a40570827f372387f07d1ebbb5b383acdf2c7df2990ddc9d8a97c1ec4f9316dec25198a0b39096c1b",
  },
  {
    address: "0x2c7536E3605D9C16a7a3D7b1898e529396a65c23",
    message: "line one\nline two",
    signature:
      "0xc6f46473f9540785c91ac4a1b38b234ef73a080b0024280d0212cad10ccb95d55a362c4a6157257008980df20e0f2c36e6dcdb2a8dded3011cf0540650b1f8161b",
  },
  {
    address: "0x14791697260E4c9A71f18484C9f997B308e59325",
    message: "Hello World",
    signature:
      "0xe0ed34fbbe927a58267ce2e8067a611c69869e20e731bc99187a8bc97058664c16de07f7660f06ce0985d1d8e063726783033fda59b307897f26a21392d62b3a1c",
  },
  {
    address: "0x14791697260E4c9A71f18484C9f997B308e59325",
    message: "",
    signature:
      "0xf93927710a3a451d0a5e5c00013078156e6e1de125513ef855322bb7cd82f8464973d0cf7adc5809004833afc97f5eb98ab3ed5a8a5ad38b2d4e10e071b36faf1b",
  },
  {
    address: "0x14791697260E4c9A71f18484C9f997B308e59325",
    message: "I\u2665SF",
    signature:
      "0x1a1e7282458701fcc86d4b60c6146592aa90cbf8a52b2fd9d0cf915531000b1708863e43ae5edf42c5bbd4f9e3baa170a93916b93f38029002be1956b7a62c801b",
  },
  {
    address: "0x14791697260E4c9A71f18484C9f997B308e59325",
    message: "line one\nline two",
    signature:
      "0x8af866a11858ccbecb6970b30c563b5f9f64c66db8f4e5c1e979d9eadd04e7c776d24c9bd3b789f3b49469abbecf7f7b52d2014f2d5171d96b141e37e4e5cbd01c",
  },
  {
    address: "0x71562b71999873DB5b286dF957af199Ec94617F7",
    message: "Hello World",
    signature:
      "0xd7db20cd42a77970613309895bf641826626b1feca6b14bbae02e5ec5fff04c314e4989121d3599c50501db2ea3e85f54c83f28acba80fca470bf17681ee97151c",
  },
  {
    address: "0x71562b71999873DB5b286dF957af199Ec94617F7",
    message: "",
    signature:
      "0x984b697c88cb16bd76313129a5e7f536f1317a0446627aa13f6d948560b0a4d92593a934aff4b387320cf0596d9e6a553d12fd4c06cae1f39ccbe3406c4135021b",
  },
  {
    address: "0x71562b71999873DB5b286dF957af199Ec94617F7",
    message: "I\u2665SF",
    signature:
      "0x2ff8ff4b49c46d2934351c5c7230e2d9330fe10c311f37eb7c56dbbd98ddd3050706c6f0d872d3e7792e6bdae35721ceecdbaf06349dd561348b5e55f8a1c92a1b",
  },
  {
    address: "0x71562b71999873DB5b286dF957af199Ec94617F7",
    message: "line one\nline two",
    signature:
      "0x87d117ae1e0e24c0f1d59a4cbde5e585cfc6097355a7d678ec835d2eb56a423827f191294d3d93ba4d3a3bcfa9c008a521a8e68b3dff95d2b50f84aec5bce4e01b",
  },
];

export const GOLDEN = {
  createdAt: 1796637000,
  address: "0x2c7536E3605D9C16a7a3D7b1898e529396a65c23",
  message:
    "proof.example wants you to sign in with your Ethereum account:\n0x2c7536E3605D9C16a7a3D7b1898e529396a65c23\n\nProof of wallet control for Alice's Bakery (name not verified). Reason: Before a payment. This is not a login or a payment and cannot move funds.\n\nURI: https://proof.example\nVersion: 1\nChain ID: 1\nNonce: 00112233445566778899aabbccddeeff\nIssued At: 2026-12-07T09:50:00Z\nExpiration Time: 2026-12-08T09:50:00Z",
  signature:
    "0xa74964e1619a15e4bc1861fa1fa73007b1fbf503af169f1f24f8858ba620b9e97045b966b04272f7fba6b63b51e9626e10d70261488934f38bfceb0ab192742d1b",
} as const;
