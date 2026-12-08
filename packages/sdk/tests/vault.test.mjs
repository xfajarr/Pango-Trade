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
const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], loader);
const elf = readFileSync(new URL('../../../target/deploy/pango.so', import.meta.url));
const coder = new anchor.BorshCoder(idl);
const mintSupply = 120_000_000n;
const sol = fixture.markets.SolUsd;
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
  for (const signer of [admin, other, keeper]) assertSuccess(svm.airdrop(signer.publicKey, 1_000_000_000n));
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
  setAccount(svm, solUpdate, new PublicKey(fixture.receiver), Buffer.from(sol.data, 'base64'));
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from('vault'), mint.toBuffer()], programId);
  const [vaultToken] = PublicKey.findProgramAddressSync([Buffer.from('vault_token'), vault.toBuffer()], programId);
  function send(name, keys, signer, args = {}) {
    const ix = new TransactionInstruction({ programId, keys, data: coder.instruction.encode(name, args) });
    const tx = new Transaction({ feePayer: signer.publicKey, recentBlockhash: svm.latestBlockhash() }).add(ix);
    tx.sign(signer);
    return svm.sendTransaction(tx);
  }
  const [position] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), other.publicKey.toBuffer(), Buffer.alloc(8)], programId);
  function setNow(unixSeconds) {
    const clock = svm.getClock();
    clock.unixTimestamp = BigInt(unixSeconds);
    svm.setClock(clock);
  }
  setNow(sol.publishTime);
  return {
    svm, admin, other, keeper, adminToken, otherToken, vault, vaultToken, position, setNow,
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
    ], signer, { paused, vol_bps: volBps }),
    open: (args, signer = other) => send('open_position', [
      meta(signer.publicKey, true, true), meta(mint), meta(vault, false, true),
      meta(vaultToken, false, true), meta(otherToken, false, true), meta(position, false, true),
      meta(solUpdate), meta(tokenProgram), meta(SystemProgram.programId),
    ], signer, { args: {
      nonce: new anchor.BN(args.nonce ?? 0), side: args.side, leverage: args.leverage,
      duration_index: args.durationIndex, collateral: new anchor.BN(args.collateral),
      limit_price: new anchor.BN(args.limitPrice), min_quantity_nanos: new anchor.BN(args.minQuantityNanos ?? 0),
    } }),
    settle: (signer = keeper, destination = otherToken, owner = other.publicKey) => send('settle_position', [
      meta(owner), meta(mint), meta(vault, false, true), meta(vaultToken, false, true),
      meta(destination, false, true), meta(position, false, true), meta(solUpdate), meta(tokenProgram),
    ], signer),
    close: (minPayout, signer = other, destination = otherToken, owner = other.publicKey) => send('close_position', [
      meta(signer.publicKey, true), meta(owner), meta(mint), meta(vault, false, true),
      meta(vaultToken, false, true), meta(destination, false, true), meta(position, false, true),
      meta(solUpdate), meta(tokenProgram),
    ], signer, { min_payout: new anchor.BN(minPayout) }),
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
  const data = Buffer.from(sol.data, 'base64');
  data.writeBigInt64LE(6_500_000_000n, 73);
  data.writeBigInt64LE(BigInt(p.expiry.toNumber()), 93);
  data.writeBigInt64LE(BigInt(p.expiry.toNumber() - 1), 101);
  env.updateSolBytes(data);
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
  const data = Buffer.from(sol.data, 'base64');
  data.writeBigInt64LE(6_500_000_000n, 73);
  data.writeBigInt64LE(BigInt(sol.publishTime + 1), 93);
  data.writeBigInt64LE(BigInt(sol.publishTime), 101);
  env.updateSolBytes(data);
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
