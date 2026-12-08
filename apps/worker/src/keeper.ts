import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { createRequire } from 'node:module';
import { Transaction, type PublicKey, type TransactionInstruction } from '@solana/web3.js';
import anchor from '@coral-xyz/anchor';
import { MINTS, PYTH_FEEDS, SIM_MARKET, marketOf, simMove, simOracleAddress, simScenarioAt, vaultAddress, vaultTokenAddress, type Market } from '@pango/sdk';
import { allVolBps } from './vol.ts';
import { connection, keypair, log, pango, required } from './env.ts';

const { PythSolanaReceiver } = createRequire(import.meta.url)('@pythnetwork/pyth-solana-receiver') as typeof import('@pythnetwork/pyth-solana-receiver');
const admin = keypair('PANGO_ADMIN');
const { provider, program } = pango(admin);
const receiver = new PythSolanaReceiver({ connection, wallet: provider.wallet as never });
const HERMES_URL = process.env.HERMES_URL ?? 'https://hermes.pyth.network';
const PYTH_API_KEY = required('PYTH_API_KEY');
const VOL_REFRESH_SECONDS = 600;
const MAX_EXPIRY_DELAY_SECONDS = 60;
const SIM_ORACLE = simOracleAddress();
const SIM_BATCH = 64;
const mintOfVault = new Map([MINTS.pangoUsd, MINTS.circleUsdc].map((m) => [vaultAddress(m).toBase58(), m]));

type HermesUpdate = { binary: { data: string[] }; parsed: { price: { publish_time: number }; metadata: { prev_publish_time: number } }[] };

async function expiryUpdate(market: Market, expiry: number): Promise<string | null> {
  for (let t = expiry; t <= expiry + MAX_EXPIRY_DELAY_SECONDS; t++) {
    const res = await fetch(`${HERMES_URL}/v2/updates/price/${t}?ids[]=${PYTH_FEEDS[market].id}&encoding=base64&parsed=true`, {
      headers: { authorization: `Bearer ${PYTH_API_KEY}` },
    });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`Hermes ${res.status} at ${t}: ${await res.text()}`);
    const u = (await res.json()) as HermesUpdate;
    const p = u.parsed[0];
    if (p.metadata.prev_publish_time < expiry && expiry <= p.price.publish_time) return u.binary.data[0];
  }
  return null;
}

const send = (instructions: TransactionInstruction[]) => provider.sendAndConfirm(new Transaction().add(...instructions));

const ataIx = (owner: PublicKey, mint: PublicKey) => {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  return { ata, ix: createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, owner, mint) };
};

async function refreshVol() {
  const now = Math.floor(Date.now() / 1000);
  for (const mint of mintOfVault.values()) {
    const vault = await program.account.vault.fetch(vaultAddress(mint));
    if (now - vault.volUpdatedAt.toNumber() < VOL_REFRESH_SECONDS) continue;
    const vols = await allVolBps();
    const sig = await program.methods.configurePerps(vault.paused, vols).accountsPartial({ admin: admin.publicKey, vault: vaultAddress(mint) }).rpc();
    log('vol refreshed', { mint: mint.toBase58(), vols, sig });
  }
}

async function livePrice(market: Market) {
  const info = await connection.getAccountInfo(PYTH_FEEDS[market].account, 'confirmed');
  if (!info) throw new Error(`no Pyth account for ${market}`);
  return Number(info.data.readBigInt64LE(73)) * 10 ** info.data.readInt32LE(89);
}

async function simLatest() {
  const info = await connection.getAccountInfo(SIM_ORACLE, 'confirmed');
  return info ? Number(info.data.readBigInt64LE(40)) : null;
}

const simBase = new Map<number, number>();
const CHAIN_CLOCK_LAG_SECONDS = 3;
let simCursor = 0;

async function publishSim() {
  const onChain = await simLatest();
  if (onChain === null) return;
  const now = Math.floor(Date.now() / 1000) - CHAIN_CLOCK_LAG_SECONDS;
  let start = Math.max(onChain + 1, simCursor + 1, now - 300);
  while (start <= now) {
    const times = Array.from({ length: Math.min(SIM_BATCH, now - start + 1) }, (_, i) => start + i);
    const prices = [];
    for (const t of times) {
      const { cycle } = simScenarioAt(t);
      if (!simBase.has(cycle)) simBase.set(cycle, await livePrice('SolUsd'));
      prices.push(new anchor.BN(Math.round(simBase.get(cycle)! * (1 + simMove(t)) * 1e6)));
    }
    await program.methods.setSimPrices(new anchor.BN(start), prices)
      .accountsPartial({ authority: admin.publicKey, simOracle: SIM_ORACLE }).rpc();
    start += times.length;
    simCursor = start - 1;
  }
  for (const c of simBase.keys()) if (c < simScenarioAt(now).cycle - 2) simBase.delete(c);
}

async function settleSim(position: PublicKey, p: { owner: PublicKey; vault: PublicKey; expiry: anchor.BN }, mint: PublicKey) {
  const latest = await simLatest();
  if (latest === null || latest < p.expiry.toNumber()) return;
  const { ata, ix } = ataIx(p.owner, mint);
  const settle = await program.methods.settlePosition().accountsPartial({
    owner: p.owner, mint, vault: p.vault, vaultToken: vaultTokenAddress(p.vault), ownerToken: ata,
    position, priceUpdate: SIM_ORACLE, tokenProgram: TOKEN_PROGRAM_ID,
  }).instruction();
  log('settled', { position: position.toBase58(), market: SIM_MARKET, sig: await send([ix, settle]) });
}

async function settleDue() {
  const now = Math.floor(Date.now() / 1000);
  const positions = await program.account.position.all();
  for (const { publicKey, account: p } of positions) {
    if (p.settled || p.expiry.toNumber() > now - 2) continue;
    const mint = mintOfVault.get(p.vault.toBase58());
    if (!mint) continue;
    const market = marketOf(p.market);
    try {
      if (market === SIM_MARKET) {
        await settleSim(publicKey, p, mint);
        continue;
      }
      const data = await expiryUpdate(market, p.expiry.toNumber());
      if (!data) { log('no covering Pyth update yet', { position: publicKey.toBase58(), market }); continue; }
      const { ata, ix } = ataIx(p.owner, mint);
      const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
      await builder.addPostPriceUpdates([data]);
      await builder.addPriceConsumerInstructions(async (account: (feedId: string) => PublicKey) => [
        { instruction: ix, signers: [], computeUnits: 30_000 },
        {
          computeUnits: 200_000,
          instruction: await program.methods.settlePosition().accountsPartial({
            owner: p.owner, mint, vault: p.vault, vaultToken: vaultTokenAddress(p.vault), ownerToken: ata,
            position: publicKey, priceUpdate: account(`0x${PYTH_FEEDS[market].id}`), tokenProgram: TOKEN_PROGRAM_ID,
          }).instruction(),
          signers: [],
        },
      ]);
      const sigs = [];
      for (const { tx, signers } of await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000, tightComputeBudget: true })) {
        tx.sign([admin, ...(signers ?? [])]);
        const sig = await connection.sendTransaction(tx);
        await connection.confirmTransaction(sig, 'confirmed');
        sigs.push(sig);
      }
      log('settled', { position: publicKey.toBase58(), market, sigs });
    } catch (e) {
      log('settle failed', { position: publicKey.toBase58(), error: String(e), logs: (e as { logs?: string[] }).logs?.slice(-6) });
    }
  }
}

async function claimFades() {
  const fades = (await program.account.fade.all()).filter((f) => !f.account.claimed);
  for (const { publicKey, account: f } of fades) {
    const p = await program.account.position.fetch(f.position);
    const mint = mintOfVault.get(p.vault.toBase58());
    if (!p.settled || !mint) continue;
    try {
      const { ata, ix } = ataIx(f.fader, mint);
      const claim = await program.methods.claimFade().accountsPartial({
        fader: f.fader, mint, vault: p.vault, vaultToken: vaultTokenAddress(p.vault), faderToken: ata,
        position: f.position, fade: publicKey, tokenProgram: TOKEN_PROGRAM_ID,
      }).instruction();
      log('fade claimed', { fade: publicKey.toBase58(), sig: await send([ix, claim]) });
    } catch (e) {
      log('claim failed', { fade: publicKey.toBase58(), error: String(e) });
    }
  }
}

async function every(seconds: number, name: string, job: () => Promise<void>) {
  for (;;) {
    try { await job(); } catch (e) { log(`${name} failed`, { error: String(e) }); }
    await new Promise((r) => setTimeout(r, seconds * 1000));
  }
}

log('keeper started', { admin: admin.publicKey.toBase58() });
every(60, 'vol', refreshVol);
every(5, 'settle', async () => { await settleDue(); await claimFades(); });
every(2, 'sim', publishSim);
