import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import anchor from '@coral-xyz/anchor';
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import idl from '../../../target/idl/pango.json' with { type: 'json' };
import fixture from './fixtures/pyth-devnet.json' with { type: 'json' };

const programId = new PublicKey(idl.address);
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const tokenProgram = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const usdc = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const pangoUsd = new PublicKey('FAwCjbkUKabtZeoEKo1LvUso7sU9ceehz4bd6TAhbvTE');
const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], loader);
const elf = readFileSync(new URL('../../../target/deploy/pango.so', import.meta.url));
const coder = new anchor.BorshCoder(idl);
const mintSupply = 150_000_000n;
const sol = fixture.markets.SolUsd;
// Rewrites price/publish/prev_publish_time on the pinned verified update bytes.
function solAt(price, publishTime, prevPublishTime) {
  const data = Buffer.from(sol.data, 'base64');
  data.writeBigInt64LE(BigInt(price), 73);
  data.writeBigInt64LE(BigInt(publishTime), 93);
  data.writeBigInt64LE(BigInt(prevPublishTime), 101);
  return data;
}
const solUpdate = new PublicKey(sol.address);
const meta = (pubkey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });

function setAccount(svm, address, owner, data, executable = false) {
  svm.setAccount(address, { owner, data, executable, lamports: Number(svm.minimumBalanceForRentExemption(BigInt(data.length))), rentEpoch: 0 });
}

function loadUpgradeableProgram(svm, authority) {
  // UpgradeableLoaderState: ProgramData tag, slot, Some(authority), then SBF bytes.
  const header = Buffer.alloc(45);
  header.writeUInt32LE(3);
  header[12] = 1;
  authority.toBuffer().copy(header, 13);
  setAccount(svm, programData, loader, Buffer.concat([header, elf]));
  const program = Buffer.alloc(36);
  program.writeUInt32LE(2);
  programData.toBuffer().copy(program, 4);
  setAccount(svm, programId, loader, program, true);
}

function assertSuccess(result) {
  assert.ok(!(result instanceof FailedTransactionMetadata), result.toString());
}

function assertRejected(result, code) {
  assert.ok(result instanceof FailedTransactionMetadata, `expected custom error ${code}`);
  const error = result.err();
  assert.equal(error.index, 0);
  assert.equal(error.err().code, code, result.meta().logs().join('\n'));
}

function setup(mint = usdc) {
  const svm = new LiteSVM().withDefaultPrograms();
  const admin = Keypair.generate();
  const other = Keypair.generate();
  const keeper = Keypair.generate();
  const adminToken = Keypair.generate().publicKey;
  const otherToken = Keypair.generate().publicKey;
  const fader = Keypair.generate();
  const faderToken = Keypair.generate().publicKey;
  for (const signer of [admin, other, keeper, fader]) assertSuccess(svm.airdrop(signer.publicKey, 1_000_000_000n));
  loadUpgradeableProgram(svm, admin.publicKey);
  const mintData = Buffer.alloc(82);
  mintData.writeBigUInt64LE(mintSupply, 36);
  mintData[44] = 6;
  mintData[45] = 1;
  setAccount(svm, mint, tokenProgram, mintData);
  function makeToken(owner, amount) {
    const data = Buffer.alloc(165);
    mint.toBuffer().copy(data);
    owner.toBuffer().copy(data, 32);
    data.writeBigUInt64LE(BigInt(amount), 64);
    data[108] = 1;
    return data;
  }
  setAccount(svm, adminToken, tokenProgram, makeToken(admin.publicKey, 100_000_000));
  setAccount(svm, otherToken, tokenProgram, makeToken(other.publicKey, 20_000_000));
  setAccount(svm, faderToken, tokenProgram, makeToken(fader.publicKey, 30_000_000));
  setAccount(svm, solUpdate, new PublicKey(fixture.receiver), Buffer.from(sol.data, 'base64'));
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from('vault'), mint.toBuffer()], programId);
  const [simOracle] = PublicKey.findProgramAddressSync([Buffer.from('sim_oracle')], programId);
  const [vaultToken] = PublicKey.findProgramAddressSync([Buffer.from('vault_token'), vault.toBuffer()], programId);
  function send(name, keys, signer, args = {}) {
    const ix = new TransactionInstruction({ programId, keys, data: coder.instruction.encode(name, args) });
    const tx = new Transaction({ feePayer: signer.publicKey, recentBlockhash: svm.latestBlockhash() }).add(ix);
    tx.sign(signer);
    return svm.sendTransaction(tx);
  }
  const [position] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), other.publicKey.toBuffer(), Buffer.alloc(8)], programId);
  const nonceBytes = (nonce) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(nonce)); return b; };
  const fadeAddress = (nonce, faderKey = fader.publicKey) => PublicKey.findProgramAddressSync(
    [Buffer.from('fade'), position.toBuffer(), faderKey.toBuffer(), nonceBytes(nonce)], programId)[0];
  function setNow(unixSeconds) {
    const clock = svm.getClock();
    clock.unixTimestamp = BigInt(unixSeconds);
    svm.setClock(clock);
  }
  setNow(sol.publishTime);
  return {
    svm, admin, other, keeper, fader, adminToken, otherToken, faderToken, vault, vaultToken, position, setNow,
    init: (signer = admin) => send('initialize_vault', [
      meta(signer.publicKey, true, true), meta(programId), meta(programData), meta(mint),
      meta(vault, false, true), meta(vaultToken, false, true), meta(tokenProgram), meta(SystemProgram.programId),
    ], signer),
    manage: (name, amount, signer = admin, destination = adminToken) => send(name, [
      meta(signer.publicKey, true), meta(mint), meta(vault), meta(vaultToken, false, true),
      meta(destination, false, true), meta(tokenProgram),
    ], signer, { amount: new anchor.BN(amount) }),
    configure: (paused, volBps, signer = admin) => send('configure_perps', [
      meta(signer.publicKey, true), meta(vault, false, true),
    ], signer, { paused, vol_bps: Array.isArray(volBps) ? volBps : [volBps, volBps, volBps] }),
    open: (args, signer = other) => send('open_position', [
      meta(signer.publicKey, true, true), meta(mint), meta(vault, false, true),
      meta(vaultToken, false, true), meta(otherToken, false, true), meta(position, false, true),
      meta(args.priceUpdate ?? solUpdate), meta(tokenProgram), meta(SystemProgram.programId),
    ], signer, { args: {
      nonce: new anchor.BN(args.nonce ?? 0), market: args.market ?? { SolUsd: {} }, side: args.side, leverage: args.leverage,
      duration_index: args.durationIndex, collateral: new anchor.BN(args.collateral),
      limit_price: new anchor.BN(args.limitPrice), min_quantity_nanos: new anchor.BN(args.minQuantityNanos ?? 0),
    } }),
    settle: (signer = keeper, destination = otherToken, owner = other.publicKey, priceUpdate = solUpdate) => send('settle_position', [
      meta(owner), meta(mint), meta(vault, false, true), meta(vaultToken, false, true),
      meta(destination, false, true), meta(position, false, true), meta(priceUpdate), meta(tokenProgram),
    ], signer),
    close: (minPayout, signer = other, destination = otherToken, owner = other.publicKey) => send('close_position', [
      meta(signer.publicKey, true), meta(owner), meta(mint), meta(vault, false, true),
      meta(vaultToken, false, true), meta(destination, false, true), meta(position, false, true),
      meta(solUpdate), meta(tokenProgram),
    ], signer, { min_payout: new anchor.BN(minPayout) }),
    openFade: (nonce, shareBps, maxStake, signer = fader, source = faderToken) => send('open_fade', [
      meta(signer.publicKey, true, true), meta(mint), meta(vault), meta(vaultToken, false, true),
      meta(source, false, true), meta(position, false, true), meta(fadeAddress(nonce, signer.publicKey), false, true),
      meta(solUpdate), meta(tokenProgram), meta(SystemProgram.programId),
    ], signer, { nonce: new anchor.BN(nonce), share_bps: shareBps, max_stake: new anchor.BN(maxStake) }),
    claimFade: (nonce, signer = keeper, destination = faderToken, faderKey = fader.publicKey) => send('claim_fade', [
      meta(faderKey), meta(mint), meta(vault, false, true), meta(vaultToken, false, true),
      meta(destination, false, true), meta(position, false, true), meta(fadeAddress(nonce, faderKey), false, true),
      meta(tokenProgram),
    ], signer),
    simOracle,
    initSim: (authority, signer = admin) => send('init_sim_oracle', [
      meta(signer.publicKey, true, true), meta(programId), meta(programData), meta(simOracle, false, true),
      meta(SystemProgram.programId),
    ], signer, { authority }),
    setSim: (start, prices, signer = keeper) => send('set_sim_prices', [
      meta(signer.publicKey, true), meta(simOracle, false, true),
    ], signer, { start: new anchor.BN(start), prices: prices.map((p) => new anchor.BN(p)) }),
    fadeState: (nonce) => coder.accounts.decode('Fade', Buffer.from(svm.getAccount(fadeAddress(nonce)).data)),
    balance: (address) => Buffer.from(svm.getAccount(address).data).readBigUInt64LE(64),
    vaultState: () => coder.accounts.decode('Vault', Buffer.from(svm.getAccount(vault).data)),
    positionState: () => coder.accounts.decode('Position', Buffer.from(svm.getAccount(position).data)),
    updateSolBytes: (data) => svm.setAccount(solUpdate, { ...svm.getAccount(solUpdate), data }),
  };
}

test('initialize_vault requires the upgrade authority', () => {
  const env = setup();
  assertRejected(env.init(env.other), 6100);
  assert.equal(env.svm.getAccount(env.vault), null);
  assertSuccess(env.init());
  const state = coder.accounts.decode('Vault', Buffer.from(env.svm.getAccount(env.vault).data));
  assert.equal(state.admin.toBase58(), env.admin.publicKey.toBase58());
  assert.equal(state.mint.toBase58(), usdc.toBase58());
  assert.equal(state.total_locked.toNumber(), 0);
});

test('initialize_vault rejects a non-canonical mint', () => {
  const fake = Keypair.generate().publicKey;
  const env = setup(fake);
  assertRejected(env.init(), 6101);
  assert.equal(env.svm.getAccount(env.vault), null);
});

test('initialize_vault accepts the Pango devnet dollar as a second vault', () => {
  const env = setup(pangoUsd);
  assertSuccess(env.init());
  assert.equal(env.vaultState().mint.toBase58(), pangoUsd.toBase58());
});

test('positions bind their market: a BTC position cannot open on the SOL feed', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 60_000_000));
  assertSuccess(env.configure(false, [1_000, 1_000, 1_000]));
  assertRejected(env.open({
    market: { BtcUsd: {} }, side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 1_000_000_000_000,
  }), 6000);
  assert.equal(env.svm.getAccount(env.position), null);
});

test('configure_perps rejects any out-of-range market volatility', () => {
  const env = setup();
  assertSuccess(env.init());
  assertRejected(env.configure(false, [1_000, 1_000, 50_000]), 6202);
});

test('fund and withdraw move exact balances', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 60_000_000));
  assert.equal(env.balance(env.adminToken), 40_000_000n);
  assert.equal(env.balance(env.vaultToken), 60_000_000n);
  assertSuccess(env.manage('withdraw_vault', 20_000_000));
  assert.equal(env.balance(env.adminToken), 60_000_000n);
  assert.equal(env.balance(env.vaultToken), 40_000_000n);
});

test('withdrawals cannot spend reserved collateral', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 60_000_000));
  // Fixture models a future open reservation; no instruction sets total_locked yet.
  const raw = env.svm.getAccount(env.vault);
  const data = Buffer.from(raw.data);
  data.writeBigUInt64LE(40_000_000n, 72);
  env.svm.setAccount(env.vault, { ...raw, data });
  assertRejected(env.manage('withdraw_vault', 20_000_001), 6103);
  assert.equal(env.balance(env.vaultToken), 60_000_000n);
  assertSuccess(env.manage('withdraw_vault', 20_000_000));
  assert.equal(env.balance(env.vaultToken), 40_000_000n);
});

test('only the admin can withdraw, and only to an admin token account', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 60_000_000));
  assertRejected(env.manage('withdraw_vault', 1_000_000, env.other), 2001);
  const fakeAdminToken = Keypair.generate().publicKey;
  const tokenData = Buffer.alloc(165);
  usdc.toBuffer().copy(tokenData);
  env.other.publicKey.toBuffer().copy(tokenData, 32);
  tokenData.writeBigUInt64LE(0n, 64);
  tokenData[108] = 1;
  setAccount(env.svm, fakeAdminToken, tokenProgram, tokenData);
  assertRejected(env.manage('withdraw_vault', 1_000_000, env.admin, fakeAdminToken), 2015);
  assert.equal(env.balance(env.vaultToken), 60_000_000n);
});

test('fund_vault rejects a zero amount', () => {
  const env = setup();
  assertSuccess(env.init());
  assertRejected(env.manage('fund_vault', 0), 6102);
});

test('IDL publishes the vault errors with stable codes', () => {
  assert.deepEqual(
    idl.errors.filter(({ code }) => code >= 6100 && code <= 6103).map(({ code, name }) => [code, name]),
    [[6100, 'InvalidUpgradeAuthority'], [6101, 'InvalidMint'], [6102, 'InvalidAmount'], [6103, 'InsufficientAvailableBalance']],
  );
});

test('SOL Perps lifecycle: open, reserve, settle as keeper', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 100_000_000));
  assertSuccess(env.configure(false, 1_000));
  const openResult = env.open({
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 60_000_000, minQuantityNanos: 800_000_000,
  });
  assertSuccess(openResult);
  const p = env.positionState();
  assert.equal(p.entry_price.toNumber(), 59_256_639);
  assert.equal(p.floor.toNumber(), 47_405_311);
  assert.equal(p.cap.toNumber(), 94_810_622);
  assert.equal(p.quantity_nanos.toNumber(), 840_412_146);
  assert.equal(p.fee.toNumber(), 40_000);
  assert.equal(p.reserve.toNumber(), 39_840_000);
  assert.equal(p.expiry.toNumber(), sol.publishTime + 900);
  assert.equal(env.balance(env.vaultToken), 110_000_000n);
  assert.equal(env.balance(env.otherToken), 10_000_000n);
  const v = env.vaultState();
  assert.equal(v.total_locked.toNumber(), 39_840_000);
  assert.equal(v.side_locked[0].toNumber(), 39_840_000);
  assert.equal(v.side_locked[1].toNumber(), 0);
  // Reserved collateral cannot be withdrawn even by the admin.
  assertRejected(env.manage('withdraw_vault', 71_000_000), 6103);
  assert.equal(env.balance(env.vaultToken), 110_000_000n);
  // Not yet expired.
  assertRejected(env.settle(), 6008);
  env.svm.expireBlockhash();
  env.setNow(p.expiry.toNumber() + 10);
  assertSuccess(env.configure(true, 1_000));
  // Synthetic verified update: $65 covering expiry exactly.
  env.updateSolBytes(solAt(6_500_000_000n, p.expiry.toNumber(), p.expiry.toNumber() - 1));
  // Keeper must not redirect the payout.
  assertRejected(env.settle(env.keeper, env.adminToken), 2015);
  const settleResult = env.settle();
  assertSuccess(settleResult);
  assert.equal(env.balance(env.vaultToken), 95_213_210n);
  assert.equal(env.balance(env.otherToken), 24_786_790n);
  assert.equal(env.balance(env.adminToken), 0n);
  const after = env.vaultState();
  assert.equal(after.total_locked.toNumber(), 0);
  assert.equal(after.side_locked[0].toNumber(), 0);
  assert.equal(after.side_locked[1].toNumber(), 0);
  const done = env.positionState();
  assert.equal(done.settled, true);
  assert.equal(done.settlement_price.toNumber(), 65_000_000);
  assert.equal(done.payout.toNumber(), 14_786_790);
  env.svm.expireBlockhash();
  assertRejected(env.settle(), 6206);
  assert.equal(env.balance(env.vaultToken), 95_213_210n);
});

test('open_position rejects slippage and utilization violations atomically', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 60_000_000));
  assertSuccess(env.configure(false, 1_000));
  assertRejected(env.open({
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 59_000_000, minQuantityNanos: 0,
  }), 6204);
  // 39.84M reserve exceeds 40% of $70M post-open equity on the same side.
  assertRejected(env.open({
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 60_000_000, minQuantityNanos: 800_000_000,
  }), 6205);
  assert.equal(env.svm.getAccount(env.position), null);
  assert.equal(env.balance(env.otherToken), 20_000_000n);
  assertRejected(env.configure(false, 1_000, env.other), 2001);
});

test('open_position requires unpaused fresh volatility', () => {
  const env = setup();
  assertSuccess(env.init());
  const args = {
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 60_000_000, minQuantityNanos: 0,
  };
  assertRejected(env.open(args), 6200);
  assertSuccess(env.configure(false, 1_000));
  env.svm.expireBlockhash();
  env.setNow(sol.publishTime + 1_801);
  assertRejected(env.open(args), 6201);
});

test('close_position pays the on-chain mark minus fee to the owner only', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 100_000_000));
  assertSuccess(env.configure(false, 1_000));
  assertSuccess(env.open({
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 60_000_000, minQuantityNanos: 800_000_000,
  }));
  const p = env.positionState();
  env.setNow(sol.publishTime + 1);
  env.updateSolBytes(solAt(6_500_000_000n, sol.publishTime + 1, sol.publishTime));
  // Keeper cannot impersonate the owner.
  assertRejected(env.close(0, env.keeper), 6208);
  assertRejected(env.close(14_638_923), 6204);
  assert.equal(env.balance(env.vaultToken), 110_000_000n);
  assert.equal(env.vaultState().total_locked.toNumber(), 39_840_000);
  const closeResult = env.close(14_638_922);
  assertSuccess(closeResult);
  assert.equal(env.balance(env.vaultToken), 95_361_078n);
  assert.equal(env.balance(env.otherToken), 24_638_922n);
  const after = env.vaultState();
  assert.equal(after.total_locked.toNumber(), 0);
  assert.equal(after.side_locked[0].toNumber(), 0);
  const done = env.positionState();
  assert.equal(done.settled, true);
  assert.equal(done.closed_early, true);
  assert.equal(done.payout.toNumber(), 14_638_922);
  env.svm.expireBlockhash();
  assertRejected(env.settle(), 6206);
});

test('close_position rejects the last-minute cutoff', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 100_000_000));
  assertSuccess(env.configure(false, 1_000));
  assertSuccess(env.open({
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 60_000_000, minQuantityNanos: 800_000_000,
  }));
  const p = env.positionState();
  env.setNow(p.expiry.toNumber() - 60);
  assertRejected(env.close(0), 6209);
});

test('two Fade fills share the complement of the trader payout', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 100_000_000));
  assertSuccess(env.configure(false, 1_000));
  assertSuccess(env.open({
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 60_000_000, minQuantityNanos: 800_000_000,
  }));
  const p = env.positionState();
  env.setNow(sol.publishTime + 1);
  env.updateSolBytes(solAt(6_500_000_000n, sol.publishTime + 1, sol.publishTime));
  // No self-fade.
  assertRejected(env.openFade(0, 3_333, 100_000_000, env.other, env.otherToken), 6301);
  // Fader slippage bound.
  assertRejected(env.openFade(0, 3_333, 8_350_234), 6302);
  assert.equal(env.balance(env.faderToken), 30_000_000n);
  assertSuccess(env.openFade(0, 3_333, 100_000_000));
  assert.equal(env.fadeState(0).stake.toNumber(), 8_350_235);
  assert.equal(env.fadeState(0).premium.toNumber(), 4_928_437);
  // Only 6_667 bps left.
  assertRejected(env.openFade(1, 6_668, 100_000_000), 6300);
  assertSuccess(env.openFade(1, 6_667, 100_000_000));
  assert.equal(env.fadeState(1).stake.toNumber(), 16_702_976);
  assert.equal(env.fadeState(1).premium.toNumber(), 9_858_352);
  const mid = env.positionState();
  assert.equal(mid.filled_bps, 10_000);
  assert.equal(env.balance(env.vaultToken), 135_053_211n);
  assert.equal(env.balance(env.faderToken), 4_946_789n);
  assert.equal(env.vaultState().total_locked.toNumber(), 39_840_000);
  // Claims need a finalized position.
  assertRejected(env.claimFade(0), 6303);
  env.svm.expireBlockhash();
  env.setNow(p.expiry.toNumber());
  env.updateSolBytes(solAt(6_500_000_000n, p.expiry.toNumber(), p.expiry.toNumber() - 1));
  assertSuccess(env.configure(true, 1_000));
  assertSuccess(env.settle());
  assert.equal(env.balance(env.otherToken), 24_786_790n);
  assert.equal(env.balance(env.vaultToken), 120_266_421n);
  assert.equal(env.vaultState().total_locked.toNumber(), 25_053_210);
  assert.equal(env.positionState().fade_claims_locked.toNumber(), 25_053_210);
  assert.equal(env.vaultState().side_locked[0].toNumber(), 0);
  assertRejected(env.manage('withdraw_vault', 95_213_212), 6103);
  // Claims go only to the fader's token account.
  assertRejected(env.claimFade(0, env.keeper, env.adminToken), 2015);
  assertSuccess(env.claimFade(0));
  assert.equal(env.fadeState(0).payout.toNumber(), 8_350_234);
  assert.equal(env.vaultState().total_locked.toNumber(), 16_702_976);
  assert.equal(env.balance(env.vaultToken), 111_916_187n);
  env.svm.expireBlockhash();
  assertSuccess(env.claimFade(1));
  assert.equal(env.fadeState(1).payout.toNumber(), 16_702_975);
  assert.equal(env.balance(env.vaultToken), 95_213_212n);
  assert.equal(env.balance(env.faderToken), 29_999_998n);
  const done = env.positionState();
  assert.equal(done.fade_claims_locked.toNumber(), 0);
  assert.equal(done.claimed_bps, 10_000);
  assert.equal(env.vaultState().total_locked.toNumber(), 0);
  env.svm.expireBlockhash();
  assertRejected(env.claimFade(1), 6304);
});

test('Fade after an early close pays the same complement', () => {
  const env = setup();
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 100_000_000));
  assertSuccess(env.configure(false, 1_000));
  assertSuccess(env.open({
    side: { Long: {} }, leverage: 5, durationIndex: 0, collateral: 10_000_000,
    limitPrice: 60_000_000, minQuantityNanos: 800_000_000,
  }));
  env.setNow(sol.publishTime + 1);
  env.updateSolBytes(solAt(6_500_000_000n, sol.publishTime + 1, sol.publishTime));
  assertSuccess(env.openFade(0, 2_500, 100_000_000));
  assert.equal(env.fadeState(0).stake.toNumber(), 6_263_303);
  assertSuccess(env.close(0));
  assert.equal(env.balance(env.otherToken), 24_638_922n);
  assert.equal(env.positionState().fade_claims_locked.toNumber(), 6_300_269);
  env.svm.expireBlockhash();
  assertSuccess(env.claimFade(0));
  assert.equal(env.fadeState(0).payout.toNumber(), 6_300_269);
  assert.equal(env.balance(env.faderToken), 30_036_966n);
  assert.equal(env.balance(env.vaultToken), 95_324_112n);
  assert.equal(env.vaultState().total_locked.toNumber(), 0);
});

test('sim market: keeper-published prices open and settle a 2m round', () => {
  const env = setup();
  const t0 = sol.publishTime;
  assertSuccess(env.init());
  assertSuccess(env.manage('fund_vault', 95_000_000));
  assertSuccess(env.configure(false, 1_000));
  assertRejected(env.initSim(env.keeper.publicKey, env.other), 6100);
  assertSuccess(env.initSim(env.keeper.publicKey));
  assertRejected(env.setSim(t0 - 1, [60_000_000], env.other), 6400);
  assertRejected(env.setSim(t0 + 5, [60_000_000]), 6401);
  assertSuccess(env.setSim(t0 - 2, [59_000_000, 60_000_000, 60_000_000]));
  assertRejected(env.setSim(t0, [61_000_000]), 6401);
  const sim = { market: { SolSim: {} }, side: { Long: {} }, leverage: 10, durationIndex: 4, collateral: 10_000_000, limitPrice: 61_000_000 };
  assertRejected(env.open({ ...sim, durationIndex: 0 }), 6203);
  assertRejected(env.open({ ...sim, market: { SolUsd: {} }, priceUpdate: env.simOracle }), 6203);
  assertRejected(env.open({ ...sim, market: { SolUsd: {} }, durationIndex: 0, priceUpdate: env.simOracle }), 3007);
  assertRejected(env.open(sim), 3007);
  assertSuccess(env.open({ ...sim, priceUpdate: env.simOracle }));
  const p = env.positionState();
  assert.equal(p.entry_price.toNumber(), 60_000_000);
  assert.equal(p.expiry.toNumber(), t0 + 120);
  env.setNow(t0 + 125);
  assertRejected(env.settle(env.keeper, env.otherToken, env.other.publicKey, env.simOracle), 6009);
  const path = Array.from({ length: 64 }, () => 63_000_000);
  assertSuccess(env.setSim(t0 + 1, path));
  assertSuccess(env.setSim(t0 + 65, path.slice(0, 61)));
  env.svm.expireBlockhash();
  assertSuccess(env.settle(env.keeper, env.otherToken, env.other.publicKey, env.simOracle));
  const settled = env.positionState();
  assert.equal(settled.settlement_price.toNumber(), 63_000_000);
  assert.ok(settled.payout.toNumber() > 10_000_000);
});
