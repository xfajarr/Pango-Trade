import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import anchor from '@coral-xyz/anchor';
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import idl from '../../../target/idl/pango.json' with { type: 'json' };
import fixture from './fixtures/pyth-devnet.json' with { type: 'json' };

const programId = new PublicKey(idl.address);
const receiver = new PublicKey(fixture.receiver);
const programPath = fileURLToPath(new URL('../../../target/deploy/pango.so', import.meta.url));
const coder = new anchor.BorshInstructionCoder(idl);

function readPrice(market, accountMarket, { owner = receiver, age = 0, corruptDiscriminator = false, expiry } = {}) {
  const snapshot = fixture.markets[accountMarket];
  const address = new PublicKey(snapshot.address);
  const data = Buffer.from(snapshot.data, 'base64');
  if (corruptDiscriminator) data[0] ^= 0xff;

  const svm = new LiteSVM();
  svm.addProgramFromFile(programId, programPath);
  const clock = svm.getClock();
  // Keep the published account bytes intact and make staleness deterministic.
  clock.unixTimestamp = BigInt(snapshot.publishTime + age);
  svm.setClock(clock);
  svm.setAccount(address, { data, owner, lamports: snapshot.lamports, executable: false, rentEpoch: 0 });

  const payer = Keypair.generate();
  const funding = svm.airdrop(payer.publicKey, 1_000_000_000n);
  assert.ok(!(funding instanceof FailedTransactionMetadata), funding.toString());
  const ix = new TransactionInstruction({
    programId,
    keys: [{ pubkey: address, isSigner: false, isWritable: false }],
    data: expiry === undefined
      ? coder.encode('read_price', { market: { [market]: {} } })
      : coder.encode('read_expiry_price', { market: { [market]: {} }, expiry: new anchor.BN(expiry) }),
  });
  const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: svm.latestBlockhash() }).add(ix);
  tx.sign(payer);
  return svm.sendTransaction(tx);
}

function assertPrice(result, expectedMicroUsd) {
  assert.ok(!(result instanceof FailedTransactionMetadata), result.toString());
  const returned = result.returnData();
  assert.equal(new PublicKey(returned.programId()).toBase58(), programId.toBase58());
  const data = Buffer.from(returned.data());
  assert.equal(data.length, 8);
  assert.equal(data.readBigUInt64LE(), BigInt(expectedMicroUsd));
}

for (const [market, snapshot] of Object.entries(fixture.markets)) {
  test(`reads the real Devnet ${market} snapshot in the SVM`, () => {
    assertPrice(readPrice(market, market), snapshot.expectedMicroUsd);
  });
}

const sol = fixture.markets.SolUsd;

test('reads the exact historical SOL update after a delayed settlement', () => {
  assertPrice(readPrice('SolUsd', 'SolUsd', { age: 3600, expiry: sol.publishTime }), sol.expectedMicroUsd);
});

test('rejects a later update that does not bracket expiry', () => {
  assertRejected(readPrice('SolUsd', 'SolUsd', { age: 3600, expiry: sol.publishTime - 1 }), 6009, 'ExpiryNotCovered');
});

function assertRejected(result, code, name) {
  assert.ok(result instanceof FailedTransactionMetadata, `expected ${name} (${code})`);
  const error = result.err();
  assert.equal(error.index, 0);
  assert.equal(error.err().code, code, result.meta().logs().join('\n'));
  assert.ok(result.meta().logs().some((log) => log.includes(`Error Code: ${name}.`)));
}

test('rejects a genuine Pyth BTC account when SOL is requested', () => {
  assertRejected(readPrice('SolUsd', 'BtcUsd'), 6000, 'WrongFeed');
});

test('rejects a valid SOL payload under a non-Pyth owner', () => {
  assertRejected(readPrice('SolUsd', 'SolUsd', { owner: SystemProgram.programId }), 3007, 'AccountOwnedByWrongProgram');
});

test('rejects the wrong account discriminator even under the Pyth owner', () => {
  assertRejected(readPrice('SolUsd', 'SolUsd', { corruptDiscriminator: true }), 3002, 'AccountDiscriminatorMismatch');
});

test('rejects a genuine SOL update once 61 seconds old', () => {
  assertRejected(readPrice('SolUsd', 'SolUsd', { age: 61 }), 6002, 'StalePrice');
});
