use crate::spread::config::WAD;

const LN_2: i128 = 693_147_180_559_945_309;
const TAIL_CUTOFF: i128 = 8 * WAD;
const N_CDF_SCALE: i128 = 231_641_900_000_000_000;
const DENSITY_SCALE: i128 = 398_942_300_000_000_000;
const N_COEFFS: [i128; 5] = [
    1_330_274_429_000_000_000,
    -1_821_255_978_000_000_000,
    1_781_477_937_000_000_000,
    -356_563_782_000_000_000,
    319_381_530_000_000_000,
];

pub(super) fn mul(a: i128, b: i128) -> i128 {
    a * b / WAD
}
fn div(a: i128, b: i128) -> i128 {
    a * WAD / b
}

fn ln(mut x: i128) -> i128 {
    let mut scale = 0;
    while x < 3 * WAD / 4 {
        x *= 2;
        scale -= LN_2;
    }
    while x > 3 * WAD / 2 {
        x /= 2;
        scale += LN_2;
    }
    // Atanh series after range reduction to [0.75, 1.5].
    let z = div(x - WAD, x + WAD);
    let z2 = mul(z, z);
    let mut term = z;
    let mut sum = z;
    for n in 1..16 {
        term = mul(term, z2);
        sum += term / (2 * n + 1);
    }
    2 * sum + scale
}

fn exp_negative(x: i128) -> i128 {
    // x is in [-32, 0]. Taylor at x/64, then six squarings.
    let x = x / 64;
    let mut term = WAD;
    let mut sum = WAD;
    for n in 1..=18 {
        term = mul(term, x) / n;
        sum += term;
    }
    for _ in 0..6 {
        sum = mul(sum, sum);
    }
    sum
}

fn ncdf(x: i128) -> i128 {
    if x <= -TAIL_CUTOFF {
        return 0;
    }
    if x >= TAIL_CUTOFF {
        return WAD;
    }
    let t = div(WAD, WAD + mul(N_CDF_SCALE, x.abs()));
    let mut p = 0;
    for coeff in N_COEFFS {
        p = coeff + mul(t, p);
    }
    let density = mul(DENSITY_SCALE, exp_negative(-mul(x, x) / 2));
    let tail = mul(density, mul(t, p));
    if x > 0 {
        WAD - tail
    } else {
        tail
    }
}

pub(super) fn call(k: i128, vol_root_t: i128) -> i128 {
    if k <= WAD / 16 {
        return WAD - k;
    }
    if k >= 16 * WAD {
        return 0;
    }
    let d1 = div(-ln(k) + mul(vol_root_t, vol_root_t) / 2, vol_root_t);
    let d2 = d1 - vol_root_t;
    ncdf(d1) - mul(k, ncdf(d2))
}
