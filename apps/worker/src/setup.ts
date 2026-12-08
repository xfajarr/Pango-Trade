import anchor from '@coral-xyz/anchor';
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import { MINTS, pangoProgramId, simOracleAddress, vaultAddress, vaultTokenAddress } from '@pango/sdk';
import { allVolBps } from './vol.ts';
import { connection, keypair, log, pango } from './env.ts';

const admin = keypair('PANGO_ADMIN');
const faucet = keypair('PANGO_FAUCET');
const mintKey = keypair('PANGO_USD_MINT');
const { program } = pango(admin);
const FUND_USD = 500_000n * 1_000_000n;

if (!mintKey.publicKey.equals(MINTS.pangoUsd)) throw new Error('PANGO_USD_MINT does not match the SDK mint');

if (!(await connection.getAccountInfo(MINTS.pangoUsd))) {
  await createMint(connection, admin, faucet.publicKey, null, 6, mintKey);
  log('created pangoUSD mint', { mint: MINTS.pangoUsd.toBase58(), authority: faucet.publicKey.toBase58() });
}

const [programData] = PublicKey.findProgramAddressSync(
  [pangoProgramId.toBuffer()],
  new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111'),
);
for (const mint of [MINTS.pangoUsd, MINTS.circleUsdc]) {
  const vault = vaultAddress(mint);
  if (await connection.getAccountInfo(vault)) continue;
  const sig = await program.methods.initializeVault().accountsPartial({
    admin: admin.publicKey, program: pangoProgramId, programData, mint, vault,
    vaultToken: vaultTokenAddress(vault), tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
  }).rpc();
  log('initialized vault', { mint: mint.toBase58(), vault: vault.toBase58(), sig });
}

const vault = vaultAddress(MINTS.pangoUsd);
const vaultToken = vaultTokenAddress(vault);
const balance = (await connection.getTokenAccountBalance(vaultToken)).value.amount;
if (BigInt(balance) < FUND_USD) {
  const adminToken = await getOrCreateAssociatedTokenAccount(connection, admin, MINTS.pangoUsd, admin.publicKey);
  await mintTo(connection, admin, MINTS.pangoUsd, adminToken.address, faucet, FUND_USD);
  const sig = await program.methods.fundVault(new anchor.BN(FUND_USD.toString())).accountsPartial({
    admin: admin.publicKey, mint: MINTS.pangoUsd, vault, vaultToken, adminToken: adminToken.address,
    tokenProgram: TOKEN_PROGRAM_ID,
  }).rpc();
  log('funded pangoUSD vault', { usd: Number(FUND_USD / 1_000_000n), sig });
}

const vols = await allVolBps();
for (const mint of [MINTS.pangoUsd, MINTS.circleUsdc]) {
  const sig = await program.methods.configurePerps(false, vols).accountsPartial({
    admin: admin.publicKey, vault: vaultAddress(mint),
  }).rpc();
  log('configured vault', { mint: mint.toBase58(), vols, sig });
}

if (!(await connection.getAccountInfo(simOracleAddress()))) {
  const upgrader = keypair('PANGO_UPGRADE_AUTHORITY');
  const sig = await pango(upgrader).program.methods.initSimOracle(admin.publicKey).accountsPartial({
    admin: upgrader.publicKey, program: pangoProgramId, programData, simOracle: simOracleAddress(),
    systemProgram: SystemProgram.programId,
  }).rpc();
  log('initialized sim oracle', { oracle: simOracleAddress().toBase58(), authority: admin.publicKey.toBase58(), sig });
}
