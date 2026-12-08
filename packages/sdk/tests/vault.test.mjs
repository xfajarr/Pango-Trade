import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import anchor from '@coral-xyz/anchor';
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import idl from '../../../target/idl/pango.json' with { type: 'json' };

const programId = new PublicKey(idl.address);
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const tokenProgram = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const usdc = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], loader);
const elf = readFileSync(new URL('../../../target/deploy/pango.so', import.meta.url));
const coder = new anchor.BorshCoder(idl);
const mintSupply = 100_000_000n;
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
  const adminToken = Keypair.generate().publicKey;
  for (const signer of [admin, other]) assertSuccess(svm.airdrop(signer.publicKey, 1_000_000_000n));
  loadUpgradeableProgram(svm, admin.publicKey);
  const mintData = Buffer.alloc(82);
  mintData.writeBigUInt64LE(mintSupply, 36);
  mintData[44] = 6;
  mintData[45] = 1;
  setAccount(svm, mint, tokenProgram, mintData);
  const tokenData = Buffer.alloc(165);
  mint.toBuffer().copy(tokenData);
  admin.publicKey.toBuffer().copy(tokenData, 32);
  tokenData.writeBigUInt64LE(mintSupply, 64);
  tokenData[108] = 1;
  setAccount(svm, adminToken, tokenProgram, tokenData);
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from('vault'), mint.toBuffer()], programId);
  const [vaultToken] = PublicKey.findProgramAddressSync([Buffer.from('vault_token'), vault.toBuffer()], programId);
  function send(name, keys, signer, args = {}) {
    const ix = new TransactionInstruction({ programId, keys, data: coder.instruction.encode(name, args) });
    const tx = new Transaction({ feePayer: signer.publicKey, recentBlockhash: svm.latestBlockhash() }).add(ix);
    tx.sign(signer);
    return svm.sendTransaction(tx);
  }
  return {
    svm, admin, other, adminToken, vault, vaultToken,
    init: (signer = admin) => send('initialize_vault', [
      meta(signer.publicKey, true, true), meta(programId), meta(programData), meta(mint),
      meta(vault, false, true), meta(vaultToken, false, true), meta(tokenProgram), meta(SystemProgram.programId),
    ], signer),
    manage: (name, amount, signer = admin, destination = adminToken) => send(name, [
      meta(signer.publicKey, true), meta(mint), meta(vault), meta(vaultToken, false, true),
      meta(destination, false, true), meta(tokenProgram),
    ], signer, { amount: new anchor.BN(amount) }),
    balance: (address) => Buffer.from(svm.getAccount(address).data).readBigUInt64LE(64),
  };
}

test('initialize_vault requires the upgrade authority', () => {
  const env = setup();
  assertRejected(env.init(env.other), 6100);
  assert.equal(env.svm.getAccount(env.vault), null);
  assertSuccess(env.init());
  const state = coder.accounts.decode('Vault', env.svm.getAccount(env.vault).data);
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
