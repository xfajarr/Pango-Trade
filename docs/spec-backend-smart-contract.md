# Pango — Spec & Implementation Plan: Smart Contract, Hedge, dan Backend

Status: **Draft v2 untuk review** · Senin 7 Des 2026, 15:00 WIB  
Deadline submission: **Rabu 9 Des 2026, 04:00 WIB** (Selasa 8 Des, 16:00 ET), sekitar 37 jam dari draft ini.  
Nama produk: **Pango** (sebelumnya Turbo). Domain: pangotrade.xyz.  
Sumber: `app/src/lib/pricing.ts`, `app/src/lib/durations.ts`, `app/src/state/turbo.tsx`, `app/src/lib/types.ts`, dokumen "Turbo — Kebutuhan Backend & Infra", docs Pyth, docs + SDK Phoenix (Rise).

Cara review: bagian bertanda **[REVIEW]** butuh persetujuan eksplisit. Bagian lain boleh langsung dieksekusi kalau tidak ada keberatan.

Perubahan dari v1: rename ke Pango; tiga environment (local, devnet, mainnet beta); hedge vault di Phoenix (mainnet) dan di Pango DevPerp (devnet); Fade on-chain dikeluarkan dari scope; jadwal disusun ulang dari Senin 15:00.

---

## 0. TL;DR

Pango menjual **leverage tanpa likuidasi sebelum expiry**. Secara teknis, setiap posisi adalah call/put spread yang fully collateralized. Vault menjadi lawan setiap trade, mengunci max payout penuh on-chain, lalu menetralkan risiko arah harganya dengan **hedge di venue perps**: Phoenix di mainnet, Pango DevPerp di devnet.

```
User:   connect → pilih trade → sign sekali → posisi tahan wick → expiry → payout otomatis
Vault:  kunci max payout on-chain → worker hedge net exposure di venue perps → untung dari fee + vol markup
```

| Masuk MVP (wajib) | Stretch (hanya kalau gate lolos) | Tidak dikerjakan sebelum deadline |
| --- | --- | --- |
| Program `pango`: initialize, set_vol, fund/withdraw vault, open, close, settle | Mainnet beta: Pango + hedge live di Phoenix (gate G3) | Fade on-chain |
| Black-Scholes fixed-point on-chain | Harga likuidasi pembanding dari margin math Phoenix | LP deposit/withdraw + share token |
| Validasi Pyth ketat | Tombol "Settle now" di UI | Settle bounty publik |
| Program `devperp`: venue hedge devnet dengan harga Pyth | | Multi-asset (ETH), durasi 30m |
| Worker: settle, indexer, vol, hedge, health | | Funding dan likuidasi di DevPerp |
| API: faucet, pyth proxy, activity/book/leaderboard/vault dari Postgres | | Audit, multisig |
| UI: open/close on-chain, posisi dari chain, panel Vault, link Explorer | | |

---

## 1. Keputusan desain

| # | Keputusan | Alasan | Alternatif yang ditolak |
| --- | --- | --- | --- |
| D1 | Pricing Black-Scholes **on-chain**, fixed-point | Tidak ada server quoter tepercaya; "angka di UI = angka yang dibayar program" bisa dibuktikan | Signed quote: lebih cepat dibuat, tapi butuh kunci quoter |
| D2 | **Rust adalah source of truth.** UI memakai `pricing.ts` (float) hanya untuk preview; tx membawa `min_q` dan `limit_price` | Tidak perlu port fixed-point kedua ke TypeScript. Golden test menjaga selisih float vs fixed-point < 0.01% | TS BigInt port bit-exact |
| D3 | Harga settlement = update Pyth unik untuk detik expiry: `prev_publish_time < expiry <= publish_time` | Field `prev_publish_time` dirancang Pyth untuk ini. Settler tidak bisa memilih harga terbaik | Window bebas 0–30 detik: settler bisa memilih harga dari puluhan update |
| D4 | Settle memakai `VerificationLevel::Full` | Jalur yang memindahkan uang; worker boleh multi-tx | Partial verification |
| D5 | Open juga wajib `Full`; user tanda tangan sekali lewat `signAllTransactions` | Konsisten dan aman. Fallback Partial hanya kalau spike membuktikan latensi > 10 detik | Sponsored feed account: update tiap 60 detik / deviasi 0.5%, terlalu basi untuk 15m 50x |
| D6 | Vault di-fund admin, **tanpa LP** sampai deadline | LP share + cooldown bukan bagian demo inti | LP dari awal |
| D7 | **Solvency tidak bergantung pada hedge.** Vault selalu mengunci max payout penuh on-chain. Hedge memakai treasury terpisah dan hanya menjaga P&L vault | Kalau hedge mati, semua user tetap terbayar. Model kepercayaan jelas | Dana hedge diambil dari vault: venue off-program memegang dana user |
| D8 | Venue hedge: **Phoenix di mainnet**, **Pango DevPerp di devnet** **[REVIEW: diputuskan user]** | Phoenix perps (`EtrnLz…cjWih`) dan Ember hanya ada di mainnet. Source-nya tertutup, jadi tidak bisa di-fork ke devnet. DevPerp memberi tx devnet nyata dengan uang devnet dan harga asli | Shadow mode (simulasi harga Phoenix tanpa eksekusi): tetap jadi fallback kalau gate DevPerp gagal |
| D9 | Kode hedge **satu**, venue lewat adapter `HedgeVenue` | Logika hedge yang dites di devnet sama dengan yang jalan di mainnet | Kode terpisah per environment |
| D10 | Test 1:1 dengan Phoenix memakai **binary Phoenix asli di LiteSVM** (`phoenix-rise-litesvm-test`, MIT) | Satu-satunya cara resmi menjalankan Phoenix perps di luar mainnet | Deploy ulang binary Phoenix ke devnet: program ID tertanam, tidak punya key, binary tidak open source |
| D11 | Close early diblok di 60 detik terakhir sebelum expiry | Menutup celah harga basi saat mark ≈ intrinsic | Tanpa cutoff |
| D12 | Wick survival dihitung off-chain dari candle 1 menit Coinbase, diberi label sumbernya | Program tidak melihat price path. Metrik tampilan, tidak memengaruhi uang | Pyth Benchmarks: upgrade setelah hackathon |
| D13 | Akun Position ditutup saat close/settle (rent kembali ke owner). Riwayat hidup di event + Postgres | Rent user tidak tertahan | Simpan akun selamanya |
| D14 | Pause tidak pernah memblokir `settle_position` | Dana user tidak boleh terjebak | Pause global |
| D15 | Satu worker always-on yang di-host (Railway/Fly), bukan laptop | Judging sampai 15 Des; posisi judge harus tetap settle dan ter-hedge | Laptop |
| D16 | Indexer polling `getSignaturesForAddress` di worker, bukan webhook | Lebih sedikit komponen; cursor menutup gap otomatis | Helius webhook ke Vercel |

---

## 2. Environment

| | Local | Devnet (demo publik) | Mainnet beta (stretch) |
| --- | --- | --- | --- |
| Program `pango` | LiteSVM | Deploy devnet | Deploy mainnet, kode sama, Config beda |
| USDC | Mint palsu | devUSDC + faucet | USDC asli `EPjFWdd5…TDt1v` |
| Oracle | Akun `PriceUpdateV2` di-mock | Pyth receiver devnet, **harga asli** dari Hermes | Pyth receiver mainnet |
| Venue hedge | Phoenix Eternal + Ember **asli** di LiteSVM (1:1) dan DevPerp | **Pango DevPerp** (harga Pyth asli) | **Phoenix perps** via Rise SDK |
| Limit per posisi | — | 10–1.000 USDC | **5–25 USDC** |
| Modal vault | Bebas | 1.000.000 devUSDC | **±1.500 USDC** |
| Treasury hedge | Fixture | 100.000 devUSDC di DevPerp | **±300 USDC** di Phoenix |
| Faucet | — | Ya | Tidak |

Pyth Core dan Pyth Core Compatible receiver berjalan di mainnet dan devnet dengan alamat yang sama (`rec5EK…v5LtFJ` / `rec2HH…2cRyHp`). Spike P0 memilih salah satu dan memakainya di semua environment.

---

## 3. Arsitektur

```mermaid
flowchart TB
  UI["Browser · Next.js<br/>wallet adapter"]
  subgraph API["Vercel API"]
    PROXY["/api/pyth/update"]
    FAUCET["/api/faucet · devnet"]
    READ["/api/activity · book · leaderboard<br/>/api/positions · /api/vault"]
  end
  subgraph SOL["Solana"]
    PANGO["Program pango<br/>Config · Vault · Position"]
    RECV["Pyth receiver<br/>PriceUpdateV2"]
  end
  subgraph WK["Worker · Railway/Fly"]
    SETTLE["settle · 5s"]
    INDEX["indexer · 3s"]
    VOL["vol · 10m"]
    HEDGE["hedge · 30s"]
    HEALTH["health · 1m"]
  end
  HERMES["Hermes<br/>PYTH_API_KEY"]
  DB[("Postgres · Neon")]
  subgraph VENUE["HedgeVenue"]
    DEVPERP["Pango DevPerp<br/>devnet"]
    PHX["Phoenix perps<br/>mainnet · Rise SDK"]
  end
  UI -->|"open / close"| PANGO
  UI -->|"post Pyth update"| RECV
  UI --> API
  PROXY --> HERMES
  READ --> DB
  PANGO -->|"baca harga"| RECV
  SETTLE -->|"post update · Full"| RECV
  SETTLE -->|"settle_position"| PANGO
  SETTLE --> HERMES
  VOL -->|"set_vol"| PANGO
  PANGO -.->|"events"| INDEX
  INDEX --> DB
  HEDGE --> VENUE
  HEDGE --> DB
```

Model kepercayaan:

| Pihak | Bisa | Tidak bisa |
| --- | --- | --- |
| Admin | Ubah parameter, pause open, fund/withdraw vault dalam batas invariant | Menyentuh collateral posisi terbuka, memblokir settle |
| Keeper (worker) | `set_vol` dalam batas, settle posisi siapa pun, trading di akun hedge | Memilih harga settlement (D3), mengarahkan payout ke wallet lain, menyentuh vault |
| Siapa pun | Settle posisi yang sudah expiry | Settle sebelum expiry atau dengan harga lain |
| Faucet server (devnet) | Mint devUSDC, kirim sedikit SOL devnet | Apa pun di program |

Input tepercaya yang tersisa: **volatility** dari keeper (dibatasi nilai dan laju perubahannya), dan **treasury hedge** yang dipegang tim. Keduanya harus disebut jujur di pitch.

### 3.1 Alur utama

```mermaid
sequenceDiagram
  autonumber
  actor T as Trader
  participant UI as Pango UI
  participant API as Vercel API
  participant PY as Pyth receiver
  participant P as Program pango
  participant W as Worker
  participant V as Venue hedge
  T->>UI: pilih aset, arah, durasi, leverage, jumlah
  UI->>API: GET /api/pyth/update
  API-->>UI: update harga terbaru
  T->>UI: sign sekali
  UI->>PY: post update (Full)
  UI->>P: open_position(min_q, limit_price)
  P->>P: hitung quote, kunci max_payout di vault
  P-->>W: event PositionOpened
  W->>V: rebalance hedge (net delta)
  Note over P,W: posisi berjalan, wick tidak bisa menutup posisi
  W->>PY: post update unik untuk detik expiry
  W->>P: settle_position
  P->>T: payout USDC ke wallet
  P-->>W: event PositionSettled
  W->>V: kurangi hedge
```

---

## 4. Program `pango`

### 4.1 Unit dan fixed-point

| Besaran | Tipe | Desimal | Contoh |
| --- | --- | --- | --- |
| USDC (collateral, fee, payout) | `u64` | 6 | 100 USDC = `100_000_000` |
| Harga USD per 1 aset | `u64` | 6 | SOL $150.25 = `150_250_000` |
| `q` (jumlah aset ekuivalen) | `u64` | 9 | 33.2 SOL = `33_200_000_000` |
| Volatility tahunan | `u32` | bps | 70% = `7000` |
| Matematika internal | `i128` | 18 (WAD) | |
| Waktu | `i64` | detik unix | |

Konversi Pyth: `price_6dp = price * 10^(exponent + 6)`, dipotong ke arah nol. Untuk SOL/BTC exponent `-8`. Harga ≤ 0 ditolak.

### 4.2 Pricing (port dari `pricing.ts`)

Leverage `L` adalah bilangan bulat `2..max_lev(durasi)`. Pembagian dibulatkan ke bawah kecuali disebut lain.

**Levels**

| | Floor | Cap |
| --- | --- | --- |
| Long | `S * (L - 1) / L` | `S * (L + 3) / L` |
| Short | `S * (L + 1) / L` | `max(S * (L - 3) / L, S / 10)` |

**Nilai spread, dinormalisasi terhadap S** (semua angka internal berorde 1, jadi BTC tidak overflow):

```
k      = strike / S                                 (WAD)
T      = duration_secs / 31_536_000                 (365 hari, sama dengan YEAR_MS)
v      = vol_bps / 10_000 * vol_markup(durasi)
d1     = (-ln k + v²T/2) / (v√T),   d2 = d1 - v√T
c(k)   = N(d1) - k·N(d2)                            call / S
p(k)   = c(k) - 1 + k                               put / S
long   unit_n = c(k_floor) - c(k_cap)
short  unit_n = p(k_floor) - p(k_cap)
unit   = S * unit_n                                 (USD per 1 aset)
```

`N(x)` memakai polinomial yang sama persis dengan `ncdf` di `pricing.ts` (koefisien 0.2316419, 0.3989423, 0.3193815, −0.3565638, 1.781478, −1.821256, 1.330274). `ln`, `exp`, `sqrt` diimplementasi sendiri di WAD, tanpa dependensi matematika eksternal.

**Quote saat open**

```
fee        = ceil(collateral * open_fee_bps / 10_000)          ke atas (untung vault)
q          = floor((collateral - fee) / unit)                  ke bawah (untung vault)
max_payout = ceil(q * |cap - floor|)                           ke atas (solvency)
```

**Payout saat expiry** (ke bawah, selalu ≤ `max_payout`):

```
long   payout = q * (clamp(S_T, floor, cap) - floor)
short  payout = q * (floor - clamp(S_T, cap, floor))
```

**Mark saat close early**: `q * unit_now * (1 - close_spread_bps/10_000)`, dengan `T = (expiry - now) / YEAR` dan vol markup sesuai durasi posisi. Di-clamp ke `max_payout`.

**Sanity guard**
- `unit_n > 1e-9` (WAD), kalau tidak `MathError`.
- `max_payout ≤ collateral × 6`. Sudah dicek dengan `pricing.ts` di semua kombinasi durasi × side × leverage × vol 10–300%: maksimum aktual **3.98×**.

**Durasi** (legacy 3d/7d tidak dibawa on-chain)

| Indeks | Durasi | Detik | Max leverage | Vol markup |
| --- | --- | --- | --- | --- |
| 0 | 15m | 900 | 50 | 1.30 |
| 1 | 1h | 3600 | 25 | 1.20 |
| 2 | 4h | 14400 | 20 | 1.15 |
| 3 | 1d | 86400 | 10 | 1.10 |

**Strategi parity**
1. `scripts/gen-vectors.ts` menjalankan `pricing.ts` pada ±500 kombinasi dan menulis `programs/pango/tests/vectors.json`.
2. Test Rust: floor/cap sama dalam 1 unit harga, `q` dan `max_payout` dalam toleransi relatif 1e-4, payout dengan `q` yang sama dalam 1 micro-USDC.
3. Edge case wajib: L = 2 dan L = max per durasi, short dengan cap terkena batas `S/10`, collateral minimum/maksimum, vol 10% dan 300%, `S_T` tepat di floor dan cap.

### 4.3 Akun

**Config** — PDA `["config"]`

| Field | Devnet | Mainnet beta | Keterangan |
| --- | --- | --- | --- |
| `admin`, `keeper` | | | Pubkey |
| `usdc_mint` | devUSDC | USDC | Tidak bisa diubah |
| `paused` | false | false | Memblokir open saja (D14) |
| `open_fee_bps` / `close_spread_bps` | 40 / 100 | 40 / 100 | 0.4% / 1% |
| `k_cap` | 3 | 3 | |
| `min_collateral` / `max_collateral` | 10 / 1.000 | **5 / 25** | USDC |
| `max_utilization_bps` | 8000 | **5000** | `total_locked ≤ util × vault_equity` |
| `max_side_bps` | 4000 | **3000** | Locked per (aset, side) |
| `open_max_age_s` | 15 | **10** | Umur maksimum harga untuk open/close **[REVIEW]** |
| `max_conf_bps` | 100 | 100 | `conf ≤ 1% × price` |
| `settle_window_s` | 60 | 60 | |
| `settle_fallback_delay_s` | 600 | 600 | Lihat 4.5 |
| `vol_max_age_s` | 1800 | 1800 | |
| `close_cutoff_s` | 60 | 60 | |
| `durations[4]` | tabel di atas | tabel di atas | `{secs, max_lev, vol_markup_bps}` |
| `assets[2]` | SOL, BTC | SOL, BTC | `{feed_id, vol_bps, vol_updated_at, enabled}` |
| `_reserved` | 64 byte | 64 byte | Ruang untuk Fade/LP nanti tanpa migrasi |

Feed ID (sama dengan `app/src/lib/server/prices.ts`): SOL `ef0d8b6f…c280b56d`, BTC `e62df6c8…4a415b43`.

**Vault** — PDA `["vault", usdc_mint]` + token account PDA `["vault_token", vault]`

| Field | Keterangan |
| --- | --- |
| `total_locked` | Σ `max_payout` posisi Open |
| `side_locked[2][2]` | Locked per aset per side |
| `open_positions`, `fees_collected` | Statistik |

`vault_equity = token_balance`. Collateral trader ikut di dalamnya karena collateral adalah bagian dari dana pembayar payout.

**Position** — PDA `["position", owner, nonce: u64]`, ±160 byte, rent ±0.002 SOL dibayar user dan kembali saat ditutup

| Field | | Field | |
| --- | --- | --- | --- |
| `owner` | Pubkey | `entry_price` | u64 |
| `nonce` | u64 (dipilih client) | `floor`, `cap` | u64 |
| `asset`, `side` | u8, u8 | `q`, `max_payout` | u64 |
| `lev` | u16 | `opened_at`, `expiry` | i64 |
| `duration_idx` | u8 | `vol_bps` | u32 (vol saat open, untuk hedge) |
| `collateral`, `fee` | u64 | `_reserved` | 32 byte |

### 4.4 Instruksi

| Instruksi | Signer | Args | Efek utama |
| --- | --- | --- | --- |
| `initialize` | admin | params Config | Buat Config, Vault, vault token account |
| `update_config` | admin | params parsial | Ubah parameter, keeper, pause. Feed ID dan mint tidak bisa diubah |
| `set_vol` | keeper | `asset`, `vol_bps` | Batas 1.000–30.000 bps; perubahan relatif maks 50% per update |
| `fund_vault` | admin | `amount` | Transfer USDC ke vault |
| `withdraw_vault` | admin | `amount` | Hanya kalau setelahnya `vault_equity × max_util ≥ total_locked` |
| `open_position` | user | `nonce, asset, side, lev, duration_idx, collateral, min_q, limit_price` | Lihat bawah |
| `close_position` | owner | `min_value` | Vault membeli balik di mark − 1% |
| `settle_position` | siapa pun | — | Bayar payout, lepas lock, tutup akun |

**`open_position`**
1. `!paused`, aset enabled, `duration_idx` valid, `2 ≤ lev ≤ max_lev`, collateral dalam batas.
2. Harga valid untuk open (4.5), vol tidak basi.
3. Slippage: long `S ≤ limit_price`, short `S ≥ limit_price`.
4. Quote (4.2); `q ≥ min_q`; sanity guard lolos.
5. Risk: `total_locked + max_payout ≤ max_util × (vault_equity + collateral)`, plus cek per side.
6. Transfer collateral ke vault, simpan Position, `expiry = now + secs`.
7. Update lock dan counter. Emit `PositionOpened`.

**`close_position`**
1. Signer = owner, `now < expiry - close_cutoff_s`.
2. Harga valid untuk open, vol tidak basi.
3. `value = min(mark, max_payout)`, `value ≥ min_value`.
4. Transfer ke ATA owner, lepas lock, tutup akun. Emit `PositionClosed`.

**`settle_position`**
1. `now ≥ expiry`.
2. Harga valid untuk settlement (4.5).
3. Hitung payout; transfer ke ATA owner (`init_if_needed`, dibayar settler).
4. Lepas lock, tutup akun (rent ke owner). Emit `PositionSettled`.

### 4.5 Aturan oracle

Semua jalur membaca `PriceUpdateV2` (crate `pyth-solana-receiver-sdk`). Akun ini hanya membuktikan ada harga terverifikasi untuk *suatu* feed di *suatu* waktu, jadi semua cek ini wajib.

| Cek | Open / Close | Settle |
| --- | --- | --- |
| `feed_id` sama dengan Config | ✓ | ✓ |
| `verification_level == Full` | ✓ (D5) | ✓ |
| `conf ≤ max_conf_bps × price`, `price > 0` | ✓ | ✓ |
| Waktu | `now - open_max_age_s ≤ publish_time ≤ now + 2` | Strict: `prev_publish_time < expiry ≤ publish_time ≤ expiry + 60` |
| Fallback | — | Hanya kalau `now ≥ expiry + 600`: `expiry ≤ publish_time ≤ expiry + 60` |

Docs Pyth menyebut `prev_publish_time` bisa sama dengan `publish_time` di slot yang agregasinya gagal, sehingga update strict mungkin tidak ada untuk detik tertentu. Worker selalu mencoba strict dulu. Fallback baru terbuka setelah 10 menit, jadi tidak ada insentif memakainya untuk memilih harga.

### 4.6 Invariant (harus dites)

1. `vault_equity ≥ total_locked` setelah setiap instruksi.
2. `payout ≤ max_payout` dan `close value ≤ max_payout`.
3. `total_locked == Σ max_payout` posisi Open.
4. Hanya `withdraw_vault` yang bisa mengurangi equity tanpa melepas lock, dan ia menolak kalau invariant 1 terlanggar.
5. Settle hanya sekali per posisi; payout selalu ke `position.owner`.

### 4.7 Event dan error

| Event | Field |
| --- | --- |
| `PositionOpened` | position, owner, asset, side, lev, duration_idx, collateral, fee, entry_price, floor, cap, q, max_payout, opened_at, expiry, vol_bps |
| `PositionClosed` | position, owner, price, publish_time, value |
| `PositionSettled` | position, owner, settle_price, publish_time, payout, used_fallback, settler |
| `VolUpdated` | asset, vol_bps |

Error: `Paused`, `AssetDisabled`, `InvalidDuration`, `InvalidLeverage`, `CollateralOutOfRange`, `WrongFeed`, `InsufficientVerification`, `StalePrice`, `PriceTooUncertain`, `InvalidPrice`, `SettlePriceOutsideWindow`, `VolStale`, `VolOutOfBounds`, `SlippageExceeded`, `UtilizationExceeded`, `SideCapExceeded`, `NotExpired`, `AlreadyExpired`, `CloseCutoff`, `NotOwner`, `MathError`. Setiap error dipetakan ke pesan manusia di UI.

---

## 5. Hedge

### 5.1 Konsep

Setiap posisi trader punya **delta**: berapa aset yang setara dengan exposure-nya saat ini. Contoh dari `pricing.ts`: long SOL 10x, $100, 1 jam, di $150 → floor $135, cap $195, delta **6.64 SOL**. Vault memegang sisi sebaliknya (short 6.64 SOL), jadi worker **long 6.64 SOL di venue perps**.

| SOL ke | Vault ke trader | Hedge | Net vault |
| --- | --- | --- | --- |
| $160 | −$66 | +$66 | ≈ 0, tetap pegang fee + vol markup |
| $140 | +$66 | −$66 | ≈ 0 |

Yang di-hedge hanya **net**: $10k long dan $8k short berarti hedge $2k. Delta berubah saat harga mendekati floor/cap dan saat waktu berjalan, jadi hedge di-rebalance.

```
pendapatan vault = fee open 0.4% + vol markup + spread close 1%
biaya vault      = fee venue (0.035%) + funding (mainnet) + slippage hedge
```

### 5.2 Target hedge

Per aset, setiap tick:

```
trader_delta(p) = ∂/∂S [ q × spreadValue(side, S, floor, cap, T_left, vol_cfg × markup) ]
                  (beda hingga ±0.01% S, memakai fungsi pricing.ts; short menghasilkan delta negatif)
target_hedge    = Σ trader_delta(p) untuk semua posisi Open          (dalam unit aset)
order           = target_hedge − posisi_hedge_saat_ini
```

Order dikirim hanya kalau `|order| × S ≥ max($10, 5% × |target_hedge| × S)`. Ini supaya tidak trading terus-menerus karena noise.

### 5.3 Interface venue

```ts
interface HedgeVenue {
  name: "phoenix" | "devperp";
  markPrice(asset: Asset): Promise<number>;
  position(asset: Asset): Promise<{ baseQty: number; entryPrice: number }>;
  account(): Promise<{ collateral: number; unrealizedPnl: number; initialMargin: number; maintenanceMargin: number }>;
  marketOrder(asset: Asset, side: "buy" | "sell", baseQty: number, limitPrice: number): Promise<{ signature: string; fillPrice: number; fee: number }>;
}
```

Implementasi: `PhoenixVenue` (Rise TS SDK `@ellipsis-labs/rise`), `DevPerpVenue` (client program devperp), `ShadowVenue` (fallback: harga dari orderbook Phoenix mainnet, tanpa eksekusi).

### 5.4 Batas keamanan hedge

| Batas | Devnet | Mainnet beta |
| --- | --- | --- |
| Notional hedge maks per aset | $200.000 | **$750** |
| Leverage efektif akun venue | ≤ 3x | ≤ 3x |
| Slippage guard per order | ±0.5% dari mark | ±0.5% dari mark |
| Kill switch | equity < 50% modal awal → reduce-only + alert | sama |
| Order per menit maks | 10 | 4 |

Kalau batas notional tercapai, sisa exposure **tidak di-hedge** (vault tetap solvent karena D7) dan panel Vault menunjukkan "partially hedged".

### 5.5 Phoenix (mainnet)

- SDK: `@ellipsis-labs/rise` (TS) untuk worker. `phoenix-rise` (Rust) hanya untuk test LiteSVM.
- Wallet hedge: satu keypair khusus, terpisah dari keeper settle.
- Onboarding: register trader account Phoenix, lalu deposit USDC (melalui Ember). **Spike P0 wajib mengecek apakah wallet baru butuh invite/whitelist** (API Phoenix punya endpoint `check wallet invite status`). Kalau butuh dan tidak bisa didapat tepat waktu, mainnet hedge memakai `ShadowVenue`.
- Order: market order dengan limit price; posisi dan margin dibaca dari trader-state Phoenix, bukan dihitung ulang sendiri.
- Bonus pitch: harga likuidasi pembanding di quote Pango ("di Phoenix posisi ini kena likuidasi di $X") dihitung dengan helper margin Rise.

### 5.6 Test 1:1 dengan Phoenix (local)

`phoenix-rise-litesvm-test` memuat binary Phoenix Eternal + Ember (diambil dari mainnet dengan `PHOENIX_MAINNET_BPF_PROGRAMS=1`), membuat market SOL/BTC, likuiditas spline, dan trader ber-USDC palsu. Test:
1. `PhoenixVenue` membuka, menambah, mengurangi, dan membalik posisi; hasil `position()` cocok dengan state Phoenix.
2. Rebalance loop pada skenario harga naik/turun menghasilkan net delta ≈ 0 (toleransi ambang 5.2).
3. Kill switch masuk mode reduce-only saat equity turun.

Catatan: fixture LiteSVM dijalankan dari Rust; worker TypeScript dites lewat adapter yang sama terhadap harness TS (`@ellipsis-labs/rise/test-fixtures`). Spike P0 memastikan jalur mana yang paling cepat disiapkan.

---

## 6. Program `devperp` (venue hedge devnet)

Tujuan: memberi worker venue perps nyata di devnet. Order tercatat sebagai tx yang bisa dibuka di Explorer, memakai uang devnet dan **harga Pyth asli**. Ini **bukan produk untuk user** dan bukan tiruan Phoenix secara penuh. Interface-nya mengikuti `HedgeVenue`, sehingga worker tidak tahu bedanya.

### 6.1 Sama dan beda dengan Phoenix

| | Phoenix (mainnet) | DevPerp (devnet) |
| --- | --- | --- |
| Harga | Orderbook + spline, mark price Phoenix | **Pyth asli** (receiver devnet, `Full`, umur ≤ 15 detik) |
| Fee taker | 0.035% | **0.035%** (sama) |
| Slippage | Kedalaman orderbook | Impact tetap 2 bps |
| Margin | Cross/isolated, leverage tiers | Cross sederhana, initial margin = notional / 10 |
| Funding | Ada | **Tidak ada** |
| Likuidasi | Ada | **Tidak ada**; order yang melanggar margin ditolak |
| Siapa boleh trading | Semua trader | **Hanya wallet hedge** (allowlist) |
| Counterparty | Trader lain | Treasury DevPerp yang di-fund admin dengan devUSDC |

Perbedaan ini ditulis di panel Vault devnet: "Devnet hedge venue: Pango DevPerp, harga Pyth asli, tanpa funding."

### 6.2 Akun

| Akun | Seeds | Field |
| --- | --- | --- |
| `PerpConfig` | `["perp_config"]` | admin, usdc_mint, allowed_trader, paused, taker_fee_micro (350), impact_bps (2), init_margin_bps (1000), maint_margin_bps (500) |
| `PerpMarket` | `["perp_market", asset]` | asset, feed_id, enabled, open_interest |
| `PerpTrader` | `["perp_trader", authority]` | authority, collateral (u64, 6 dp), positions[2] `{base_qty: i64 (9 dp), entry_price: u64 (6 dp), realized_pnl: i64}` |
| Treasury | token account PDA `["perp_treasury"]` | Collateral trader + dana counterparty |

### 6.3 Instruksi

| Instruksi | Signer | Efek |
| --- | --- | --- |
| `perp_initialize` | admin | Buat config + treasury |
| `perp_create_market` | admin | Market SOL/BTC dengan feed ID yang sama dengan Pango |
| `perp_fund_treasury` | admin | Tambah dana counterparty |
| `perp_deposit` | allowed_trader | USDC → collateral |
| `perp_withdraw` | allowed_trader | Hanya kalau setelahnya `equity ≥ initial_margin` |
| `perp_market_order` | allowed_trader | `asset, side, base_qty, limit_price` |

`perp_market_order`:
1. Harga Pyth valid (feed cocok, Full, umur ≤ 15 detik, conf ≤ 1%).
2. `fill = S × (1 ± impact_bps)`; buy ≤ `limit_price`, sell ≥ `limit_price`.
3. `fee = |base_qty| × fill × taker_fee_micro / 1e6`, dipotong dari collateral.
4. Update posisi: menambah → entry rata-rata tertimbang; mengurangi → realisasi PnL ke collateral; membalik → realisasi penuh lalu buka sisa di harga fill.
5. Setelahnya `equity ≥ initial_margin` untuk semua posisi (mark = harga Pyth di tx ini untuk aset yang ditransaksikan; aset lain memakai harga terakhir yang disimpan di `PerpMarket`). Kalau tidak, order ditolak.
6. Emit `PerpFilled {asset, side, base_qty, fill_price, fee, position_after}`.

Ukuran: target ≤ 6 jam kerja, termasuk test LiteSVM. **Gate G2b**: kalau belum jalan di devnet Selasa 12:00, worker devnet pindah ke `ShadowVenue` dan DevPerp dibuang.

---

## 7. Backend dan worker

### 7.1 Worker (satu proses Node/TypeScript)

| Job | Interval | Yang dilakukan |
| --- | --- | --- |
| Settle | 5 detik | Position Open dengan `expiry ≤ now - 3`: ambil update Hermes `/v2/updates/price/{expiry}`, post `Full` dengan `PythSolanaReceiver` (`closeUpdateAccounts: true`), panggil `settle_position`. Retry dengan backoff; fallback setelah 10 menit |
| Indexer | 3 detik | `getSignaturesForAddress` (program `pango` dan `devperp`) → `getTransaction` → parse event Anchor → upsert Postgres (key `(signature, event_index)`) → simpan cursor |
| Wick | saat `PositionSettled` | Candle 1 menit Coinbase dari `opened_at` sampai `expiry` → metrik 7.3 |
| Vol | 10 menit | Candle 1 jam Coinbase 7 hari → `realizedVol` (sama dengan app; fallback SOL 70%, BTC 45% kalau < 5%) → `set_vol`, di-clamp 50% |
| Hedge | 30 detik | 5.2 → order lewat `HedgeVenue` → simpan ke `hedge_orders` dan `hedge_snapshots` |
| Health | 1 menit | Saldo SOL keeper & wallet hedge, utilisasi vault, posisi telat settle > 60 detik, umur vol, equity venue. Alert ke Discord/Telegram |

Satu proses per environment, dipilih lewat `PANGO_CLUSTER=devnet|mainnet`.

### 7.2 API (Vercel)

| Route | Status | Perubahan |
| --- | --- | --- |
| `GET /api/prices` | ada | Set `PYTH_API_KEY` supaya Hermes dipakai; Coinbase cadangan tampilan saja |
| `GET /api/pyth/update?asset=` | baru | Proxy Hermes latest update supaya API key tidak ke browser |
| `POST /api/faucet` | baru (devnet) | 500 devUSDC + 0.05 SOL kalau saldo < 0.02. 1×/24 jam per wallet, 5×/24 jam per IP |
| `GET /api/activity`, `/api/book`, `/api/leaderboard` | ada | Sumber pindah ke Postgres. **Bentuk response tetap** (`Activity`, `BookPosition`, `LeaderRow`) |
| `GET /api/positions?owner=` | baru | Posisi + riwayat wallet, wick metrics, tx signature |
| `GET /api/vault` | baru | Equity, total locked, utilisasi, exposure per aset, posisi hedge, P&L vault vs hedge, nama venue, 20 order hedge terakhir dengan link Explorer |
| `POST /api/events` | ada | **Dihapus** di mode on-chain |

### 7.3 Postgres (Neon)

| Tabel | Isi |
| --- | --- |
| `events` | cluster, signature, event_index, slot, block_time, program, type, data (jsonb) |
| `positions` | semua field Position + status, close_value, settle_price, settle_publish_time, payout, open/close/settle signature |
| `wicks` | position, worst_price, crossed_floor, perp_would_liquidate, floor_crossings, source (`coinbase_1m`) |
| `hedge_orders` | cluster, venue, asset, side, base_qty, fill_price, fee, signature, reason (`rebalance` / `reduce_only`) |
| `hedge_snapshots` | per menit: asset, target_hedge, hedge_position, vault_exposure_usd, venue_equity |
| `faucet_claims` | wallet, ip_hash, amount, signature, claimed_at |
| `cursor` | key, value |
| `leaderboard` (view) | per wallet: pnl, roi, trades, win_rate, avg_lev, wicks |

Semua tabel punya kolom `cluster` supaya devnet dan mainnet bisa memakai satu database. Angka mentah disimpan sebagai `bigint`.

Metrik wick (konsisten dengan `turbo.tsx` sekarang):
- `perp_would_liquidate`: harga terburuk melewati `perpLiq(side, entry, lev)`.
- `crossed_floor`: harga terburuk melewati floor.
- `wick_survived` = `crossed_floor` **dan** harga settlement di sisi profit dari floor.
- `floor_crossings`: berapa kali harga bergerak dari aman ke melewati floor.

### 7.4 Environment dan secret

| Variabel | Dipakai oleh | Catatan |
| --- | --- | --- |
| `PANGO_CLUSTER` | worker, API | `devnet` / `mainnet` |
| `PYTH_API_KEY` | API, worker | Hermes butuh key sejak upgrade Pyth Core (Agu 2026) |
| `NEXT_PUBLIC_RPC_URL`, `HELIUS_RPC_URL` | UI, API, worker | Helius (gratis dari sponsor hackathon) |
| `DATABASE_URL` | API, worker | |
| `KEEPER_KEYPAIR` | worker | SOL untuk fee saja |
| `HEDGE_KEYPAIR` | worker | Pemilik akun venue hedge |
| `FAUCET_KEYPAIR` | API (devnet) | Mint authority devUSDC |
| `NEXT_PUBLIC_PROGRAM_ID`, `NEXT_PUBLIC_USDC_MINT`, `DEVPERP_PROGRAM_ID` | semua | Per cluster |
| `PHOENIX_API_URL` | worker (mainnet) | `https://perp-api.phoenix.trade` |
| `ALERT_WEBHOOK_URL` | worker | |

Tidak ada secret di repo. Di mainnet, `HEDGE_KEYPAIR` hanya memegang treasury hedge (±$300) dan SOL fee.

---

## 8. Kontrak frontend (ringkas)

1. `turbo.tsx` dipecah menjadi adapter dengan interface yang sama: `paperAdapter` (mode demo, tetap ada) dan `chainAdapter`. Cluster dipilih lewat env + toggle devnet/mainnet di UI.
2. Quote preview dari `pricing.ts`, tapi **vol diambil dari Config on-chain** supaya preview sama dengan yang dibayar program.
3. Open: update dari `/api/pyth/update` → tx `PythSolanaReceiver` + `open_position` (`min_q` = preview × 99.5%, `limit_price` = harga ± 0.5%) → satu kali sign → toast pending/confirmed/failed + link Explorer.
4. Posisi dari `/api/positions`, cadangan `getProgramAccounts` (memcmp owner).
5. Faucet (devnet) memanggil `/api/faucet`.
6. **Panel Vault** dari `/api/vault`: exposure vs hedge per aset, P&L vault, venue, link tx hedge.
7. Mainnet: banner "Beta, maks $25 per posisi".

---

## 9. Testing dan acceptance criteria

| Level | Alat | Cakupan minimum |
| --- | --- | --- |
| Unit matematika | `cargo test` | ln/exp/sqrt/ncdf; golden vectors dari `pricing.ts` |
| Program `pango` | LiteSVM, `PriceUpdateV2` di-mock | Semua cek 4.4 dan 4.5, termasuk kasus gagal; invariant 4.6 setelah urutan acak open/close/settle |
| Program `devperp` | LiteSVM | Tambah/kurang/balik posisi, fee, PnL, tolak order melanggar margin, tolak trader non-allowlist |
| Hedge | LiteSVM + Phoenix asli (5.6) | Rebalance, kill switch, batas notional |
| CU | log test | open dan close < 400k CU |
| Devnet E2E | `scripts/e2e.ts` | faucet → open 15m → close satu posisi → expiry → settle otomatis → hedge naik lalu turun → event di Postgres |
| Manual | Phantom/Solflare | Alur demo dari wallet baru, devnet dan mainnet |

Kasus gagal wajib: feed salah, update Partial, harga basi, conf lebar, settle sebelum expiry, settle dengan `prev_publish_time ≥ expiry`, settle di luar window, settle dua kali, close oleh non-owner, close dalam 60 detik terakhir, utilisasi penuh, side cap penuh, vol basi, slippage.

**Definition of done devnet**: wallet baru bisa faucet → open → melihat posisi → posisi ter-settle otomatis → payout masuk wallet → tx open, settle, dan hedge DevPerp terlihat di Explorer → activity, leaderboard, dan panel Vault terisi dari Postgres → wick metric muncul di Portfolio.

**Definition of done mainnet beta**: semua di atas dengan USDC asli dan limit beta, hedge tercatat sebagai order Phoenix asli, checklist 10 lolos.

---

## 10. Checklist sebelum mainnet beta

- [ ] Semua test program lolos, termasuk invariant dan kasus gagal.
- [ ] E2E devnet lolos minimal 20 posisi tanpa intervensi manual.
- [ ] Config mainnet sesuai tabel 4.3; dicek ulang dengan script baca Config setelah `initialize`.
- [ ] Pause diuji di mainnet (open ditolak, settle tetap jalan).
- [ ] Upgrade authority dan admin di hardware wallet / keypair offline, bukan di server.
- [ ] Akun Phoenix wallet hedge aktif, deposit kecil berhasil, order kecil manual berhasil.
- [ ] Batas hedge mainnet (5.4) aktif; kill switch diuji.
- [ ] Biaya deploy siap: ±3–5 SOL (cek ukuran `.so` setelah build), plus SOL fee keeper.
- [ ] Banner beta + disclaimer di UI.

---

## 11. Rencana eksekusi

Asumsi: **minimal tiga jalur paralel** (Contract, Backend/Hedge, Frontend). Dengan satu orang, rencana ini tidak muat; potong sesuai urutan di 11.2. Jam dalam WIB.

### 11.1 Jadwal

| Fase | Waktu | Output | Jalur |
| --- | --- | --- | --- |
| P0 Spike | Sen 15:00–19:00 | Anchor workspace (`programs/pango`, `programs/devperp`); program kosong di devnet; post update Pyth `Full` historis di devnet dan cek rule strict pada 20 timestamp; latensi open dari browser; cek onboarding/invite Phoenix untuk wallet baru; fixture LiteSVM Phoenix bisa jalan | Contract + Backend |
| P1 Matematika | Sen 17:00–23:00 | Modul fixed-point, golden vectors lolos, angka CU | Contract |
| P2 Program `pango` | Sen 21:00 – Sel 06:00 | Instruksi MVP, event, test. Deploy devnet, `initialize`, devUSDC, fund vault | Contract |
| P3 Worker + API | Sen 19:00 – Sel 10:00 | Settle, indexer, vol, health di-host; Postgres; faucet; pyth proxy; API dari Postgres | Backend |
| P4 Program `devperp` | Sel 06:00–12:00 | Instruksi 6.3 + test, deploy devnet, fund treasury | Contract |
| P5 Hedge | Sel 08:00–14:00 | `HedgeVenue` + `DevPerpVenue` + `ShadowVenue` + `PhoenixVenue`; loop hedge di devnet; test Phoenix di LiteSVM | Backend |
| P6 Frontend | Sel 06:00–16:00 | `chainAdapter`, open/close, posisi dari chain, faucet, panel Vault, wick receipt | Frontend |
| P7 Mainnet beta | Sel 16:00–22:00 | Hanya kalau G3 lolos: checklist 10, deploy, fund, hedge Phoenix live | Contract + Backend |
| P8 Freeze & submit | Sel 20:00 – Rab 03:00 | Submit versi awal 20:00 (masih bisa diedit), seed posisi nyata, video, README, submit final paling lambat 03:00 | Semua |

### 11.2 Gate dan urutan pemotongan

| Gate | Kapan | Syarat | Kalau gagal |
| --- | --- | --- | --- |
| G0 | Sen 19:00 | Post `Full` di devnet berhasil, rule strict terbukti | Open pakai Partial; settle tetap Full |
| G1 | Sen 23:00 | Golden vectors lolos, CU < 400k | Kurangi presisi `ln`/`exp`, atau signed quote (D1 dibalik) |
| G2 | Sel 06:00 | Open + settle via script di devnet | **Plan B**: UI tetap paper; program ditunjukkan lewat test dan tx devnet, dijelaskan jujur. Hedge dan mainnet dibatalkan |
| G2b | Sel 12:00 | DevPerp jalan di devnet | Devnet hedge pakai `ShadowVenue`, DevPerp dibuang |
| G3 | Sel 16:00 | E2E devnet dari browser lolos | Mainnet beta dibatalkan; Phoenix tampil lewat `ShadowVenue` + test LiteSVM |
| G4 | Sel 22:00 | Feature freeze | Hanya bug fix setelah ini |

Kalau tertinggal, potong dengan urutan ini: **mainnet beta → DevPerp (ganti Shadow) → test Phoenix LiteSVM → close early → wick metric**. Loop inti devnet tidak pernah dipotong.

---

## 12. Risiko

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| CU Black-Scholes terlalu besar | Open gagal | Ukur di P1; normalisasi terhadap S; fallback signed quote (G1) |
| Posting Pyth `Full` lambat di browser | Harga basi, UX buruk | Ukur di P0; fallback Partial untuk open (G0) |
| Stale price saat open (sampai 10–15 detik) | Edge kecil untuk trader | Vol markup, slippage guard; disebut sebagai known limitation |
| Vol dikontrol keeper | Trust assumption | Batas nilai + batas perubahan; disebut jujur |
| Wallet baru butuh invite Phoenix | Mainnet hedge tertunda | Cek di P0; fallback `ShadowVenue` |
| Bug hedge menguras treasury mainnet | Kehilangan ±$300 | Batas notional $750, leverage ≤ 3x, kill switch, order rate limit |
| Program mainnet belum diaudit | Dana user | Limit $25/posisi, vault ±$1.500, pause, checklist 10, label beta |
| Worker mati selama judging | Posisi tidak settle, hedge basi | Host terkelola + alert; settle permissionless; solvency tidak bergantung hedge (D7) |
| Devnet RPC bermasalah saat demo | Demo gagal | Helius RPC, priority fee, retry blockhash; posisi demo dibuka sebelum rekaman |
| Scope terlalu besar untuk 37 jam | Tidak ada yang selesai | Gate keras + urutan pemotongan 11.2 |

---

## 13. Pertanyaan untuk reviewer

1. Siapa memegang jalur Contract, Backend/Hedge, dan Frontend? Kalau kurang dari tiga orang, mainnet beta sebaiknya langsung dicoret.
2. Limit mainnet beta (5–25 USDC per posisi, vault ±1.500 USDC, treasury hedge ±300 USDC) oke? Siapa yang menyediakan dananya, plus ±3–5 SOL untuk deploy?
3. `open_max_age_s` 15 detik (devnet) dan 10 detik (mainnet) oke?
4. `PYTH_API_KEY`, Neon, Railway/Fly, dan Helius sudah ada?
5. Wallet hedge Phoenix: siapa yang mengurus onboarding (dan invite, kalau dibutuhkan)?
6. Wick metric dari Coinbase 1m dapat diterima untuk hackathon?
