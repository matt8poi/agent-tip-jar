import fs from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  parseEther,
} from "viem";
import { base } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";

/**
 * Swap a small amount of Base Mainnet ETH -> USDC via official Uniswap V3 SwapRouter02.
 *
 * Dry-run quote only (no key required):
 *   node scripts/swap-eth-to-usdc.mjs
 *
 * Execute swap (swaps 0.0002 ETH by default, ~2% slippage floor):
 *   PAYER_PRIVATE_KEY=0x... node scripts/swap-eth-to-usdc.mjs --execute
 *
 * Optional env vars:
 *   ETH_AMOUNT=0.0002
 *   RECIPIENT=0x...   (defaults to signer's own address)
 */

const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const SWAP_ROUTER_02 = "0x2626664c2603336E57B271c5C0b26F421741e481";
const QUOTER_V2 = "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a";
const POOL_FEE = 500; // 0.05% WETH/USDC pool on Base

const QUOTER_ABI = [
  {
    name: "quoteExactInputSingle",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "fee", type: "uint24" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "sqrtPriceX96After", type: "uint160" },
      { name: "initializedTicksCrossed", type: "uint32" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
];

const ROUTER_ABI = [
  {
    name: "exactInputSingle",
    type: "function",
    stateMutability: "payable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "fee", type: "uint24" },
          { name: "recipient", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "amountOutMinimum", type: "uint256" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
];

const ERC20_ABI = [
  {
    name: "balanceOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
];

async function main() {
  const execute = process.argv.includes("--execute");
  const ethAmountStr = process.env.ETH_AMOUNT || "0.0002";
  const amountIn = parseEther(ethAmountStr);

  const publicClient = createPublicClient({
    chain: base,
    transport: http(process.env.BASE_RPC_URL || "https://mainnet.base.org"),
  });

  const { result } = await publicClient.simulateContract({
    address: QUOTER_V2,
    abi: QUOTER_ABI,
    functionName: "quoteExactInputSingle",
    args: [
      {
        tokenIn: WETH,
        tokenOut: USDC,
        amountIn,
        fee: POOL_FEE,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });

  const quotedOut = result[0];
  const minOut = (quotedOut * 98n) / 100n; // 2% slippage protection

  console.log(`Uniswap V3 Quote (Base Mainnet, 0.05% WETH/USDC pool):`);
  console.log(`  Sell:         ${ethAmountStr} ETH`);
  console.log(`  Expected Out: $${formatUnits(quotedOut, 6)} USDC`);
  console.log(`  Min Out (2%): $${formatUnits(minOut, 6)} USDC`);

  if (!execute) {
    console.log(
      `\nDry run only. To execute:\n  PAYER_PRIVATE_KEY=0x... ETH_AMOUNT=${ethAmountStr} node scripts/swap-eth-to-usdc.mjs --execute`
    );
    return;
  }

  let rawKey = (process.env.PAYER_PRIVATE_KEY || "").trim();
  if (!rawKey && process.env.WALLET_FILE) {
    const parsed = JSON.parse(fs.readFileSync(process.env.WALLET_FILE, "utf8"));
    rawKey = String(parsed.privateKey || "").trim();
  }
  if (!rawKey) {
    console.error(
      "\nError: Set PAYER_PRIVATE_KEY=0x... or WALLET_FILE=/path/to/.wallet.json when using --execute."
    );
    process.exit(1);
  }
  const privateKey = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;
  const account = privateKeyToAccount(privateKey);
  const recipient = process.env.RECIPIENT || account.address;

  const ethBal = await publicClient.getBalance({ address: account.address });
  if (ethBal <= amountIn) {
    console.error(
      `Insufficient ETH balance (${formatEther(ethBal)} ETH) to swap ${ethAmountStr} ETH + gas.`
    );
    process.exit(1);
  }

  const walletClient = createWalletClient({
    account,
    chain: base,
    transport: http(process.env.BASE_RPC_URL || "https://mainnet.base.org"),
  });

  console.log(`\nSending swap tx from ${account.address} -> recipient ${recipient}...`);
  const txHash = await walletClient.writeContract({
    address: SWAP_ROUTER_02,
    abi: ROUTER_ABI,
    functionName: "exactInputSingle",
    value: amountIn,
    args: [
      {
        tokenIn: WETH,
        tokenOut: USDC,
        fee: POOL_FEE,
        recipient,
        amountIn,
        amountOutMinimum: minOut,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });

  console.log(`Tx submitted: https://basescan.org/tx/${txHash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  console.log(`Confirmed in block ${receipt.blockNumber} (status: ${receipt.status})`);

  const [newEth, newUsdc] = await Promise.all([
    publicClient.getBalance({ address: account.address }),
    publicClient.readContract({
      address: USDC,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [recipient],
    }),
  ]);

  console.log(`Updated balances:`);
  console.log(`  Signer ETH:     ${formatEther(newEth)} ETH`);
  console.log(`  Recipient USDC: $${formatUnits(newUsdc, 6)} USDC`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
