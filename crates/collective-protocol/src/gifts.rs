use serde::{Deserialize, Serialize};

use crate::api::Balance;

pub const GIFT_CODE_PREFIX: &str = "BSG";
pub const GIFT_CODE_CHARS: usize = 20;
pub const GIFT_CODE_GROUP: usize = 5;
pub const GIFT_CODE_BYTES: usize = 13;
pub const GIFT_CODE_HINT: usize = 4;

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GF32_POLYNOMIAL: u8 = 0b10_0101;

pub mod paths {
    pub const REDEEM: &str = "/v1/gift-codes/redeem";

    pub fn copy_redeem(id: &str) -> String {
        format!("{}/{id}/gift-codes/redeem", crate::api::paths::COPIES)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GiftRedeem {
    pub code: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GiftRedeemed {
    pub credits_micro: i64,
    pub balance: Balance,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shape {
    Empty,
    Partial,
    BadCharacter,
    TooLong,
    WrongCheck,
    Valid(String),
}

fn times(mut a: u8, mut b: u8) -> u8 {
    let mut out = 0;
    while b != 0 {
        if b & 1 == 1 {
            out ^= a;
        }
        b >>= 1;
        a <<= 1;
        if a & 0b10_0000 != 0 {
            a ^= GF32_POLYNOMIAL;
        }
    }
    out
}

fn value_of(symbol: u8) -> Option<u8> {
    let symbol = match symbol.to_ascii_uppercase() {
        b'O' => b'0',
        b'I' | b'L' => b'1',
        other => other,
    };
    ALPHABET.iter().position(|a| *a == symbol).map(|i| i as u8)
}

pub fn check_symbol(data: &[u8]) -> u8 {
    let mut weight = 1u8;
    let mut sum = 0u8;
    for v in data {
        weight = times(weight, 2);
        sum ^= times(weight, *v);
    }
    ALPHABET[sum as usize]
}

fn canonical(values: &[u8]) -> String {
    let body: Vec<u8> = values.iter().map(|v| ALPHABET[*v as usize]).collect();
    let groups: Vec<&str> = body.chunks(GIFT_CODE_GROUP).map(|g| std::str::from_utf8(g).unwrap_or_default()).collect();
    format!("{GIFT_CODE_PREFIX}-{}-{}", groups.join("-"), check_symbol(values) as char)
}

pub fn gift_code_from_bytes(bytes: [u8; GIFT_CODE_BYTES]) -> String {
    let mut bits: u128 = 0;
    for b in bytes {
        bits = (bits << 8) | u128::from(b);
    }
    let spare = GIFT_CODE_BYTES * 8 - GIFT_CODE_CHARS * 5;
    let values: Vec<u8> = (0..GIFT_CODE_CHARS).rev().map(|i| ((bits >> (spare + i * 5)) & 31) as u8).collect();
    canonical(&values)
}

pub fn shape(text: &str) -> Shape {
    let mut cleaned: Vec<u8> = Vec::with_capacity(text.len());
    for c in text.chars().filter(|c| !separator(*c)) {
        if !c.is_ascii() {
            return Shape::BadCharacter;
        }
        cleaned.push(c.to_ascii_uppercase() as u8);
    }
    if cleaned.is_empty() {
        return Shape::Empty;
    }
    let prefix = GIFT_CODE_PREFIX.as_bytes();
    if cleaned.len() <= prefix.len() && prefix.starts_with(&cleaned) {
        return Shape::Partial;
    }
    if cleaned.starts_with(prefix) {
        if cleaned.len() == GIFT_CODE_CHARS + 1 {
            if let Shape::Valid(code) = evaluate(&cleaned) {
                return Shape::Valid(code);
            }
        }
        return evaluate(&cleaned[prefix.len()..]);
    }
    evaluate(&cleaned)
}

fn separator(c: char) -> bool {
    c.is_whitespace() || matches!(c, '-' | '_' | '\u{2010}'..='\u{2015}' | '\u{2212}' | '\u{200B}' | '\u{FEFF}')
}

fn evaluate(body: &[u8]) -> Shape {
    let mut values = Vec::with_capacity(body.len());
    for b in body {
        match value_of(*b) {
            Some(v) => values.push(v),
            None => return Shape::BadCharacter,
        }
    }
    match values.len() {
        n if n < GIFT_CODE_CHARS + 1 => Shape::Partial,
        n if n > GIFT_CODE_CHARS + 1 => Shape::TooLong,
        _ => {
            let (data, check) = values.split_at(GIFT_CODE_CHARS);
            if ALPHABET[check[0] as usize] == check_symbol(data) {
                Shape::Valid(canonical(data))
            } else {
                Shape::WrongCheck
            }
        }
    }
}

pub fn normalize_gift_code(text: &str) -> Option<String> {
    match shape(text) {
        Shape::Valid(code) => Some(code),
        _ => None,
    }
}

pub fn hint_of(canonical: &str) -> String {
    let data: String = canonical.strip_prefix(GIFT_CODE_PREFIX).unwrap_or(canonical).chars().filter(|c| *c != '-').take(GIFT_CODE_CHARS).collect();
    data.chars().skip(GIFT_CODE_CHARS - GIFT_CODE_HINT).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seeds() -> [[u8; GIFT_CODE_BYTES]; 4] {
        [[0; GIFT_CODE_BYTES], [0xff; GIFT_CODE_BYTES], [0xa5; GIFT_CODE_BYTES], std::array::from_fn(|i| i as u8 + 1)]
    }

    fn symbols(code: &str) -> Vec<u8> {
        code.strip_prefix(GIFT_CODE_PREFIX).unwrap().bytes().filter(|b| *b != b'-').collect()
    }

    fn rebuild(symbols: &[u8]) -> String {
        format!("{GIFT_CODE_PREFIX}{}", String::from_utf8(symbols.to_vec()).unwrap())
    }

    #[test]
    fn a_gift_code_is_twenty_symbols_in_groups_of_five_and_one_check_symbol() {
        let code = gift_code_from_bytes(seeds()[3]);
        let parts: Vec<&str> = code.split('-').collect();
        assert_eq!(parts.len(), 6, "{code}");
        assert_eq!(parts[0], GIFT_CODE_PREFIX);
        assert!(parts[1..5].iter().all(|p| p.len() == GIFT_CODE_GROUP), "{code}");
        assert_eq!(parts[5].len(), 1);
        assert!(code.bytes().filter(|b| *b != b'-').all(|b| !b"ILOU".contains(&b)), "no I, L, O or U: {code}");
        assert_eq!(normalize_gift_code(&code).as_deref(), Some(code.as_str()));
        let bits = code.bytes().filter(|b| *b != b'-').count().saturating_sub(GIFT_CODE_PREFIX.len() + 1) * 5;
        assert_eq!(bits, 100, "about a hundred bits of randomness");
        assert!(GIFT_CODE_BYTES * 8 >= bits);
    }

    #[test]
    fn different_randomness_gives_different_codes() {
        let codes: std::collections::HashSet<String> = seeds().iter().map(|s| gift_code_from_bytes(*s)).collect();
        assert_eq!(codes.len(), seeds().len());
        let zero = gift_code_from_bytes([0; GIFT_CODE_BYTES]);
        let spare = GIFT_CODE_BYTES * 8 - GIFT_CODE_CHARS * 5;
        let mut lowest = [0u8; GIFT_CODE_BYTES];
        lowest[GIFT_CODE_BYTES - 1] = 1 << spare;
        assert_ne!(gift_code_from_bytes(lowest), zero, "the lowest bit that is used still changes the code");
        let mut unused = [0u8; GIFT_CODE_BYTES];
        unused[GIFT_CODE_BYTES - 1] = (1 << spare) - 1;
        assert_eq!(gift_code_from_bytes(unused), zero, "only the spare bits below the hundred are dropped");
    }

    #[test]
    fn a_code_reads_back_however_it_is_typed_or_pasted() {
        let code = gift_code_from_bytes(seeds()[2]);
        let bare: String = symbols(&code).iter().map(|b| *b as char).collect();
        for typed in [code.to_lowercase(), code.replace('-', " "), code.replace('-', ""), bare.clone(), format!("  {}\n", bare.to_lowercase()), bare.replace('0', "O").replace('1', "I"), bare.replace('1', "l"), format!("bsg {bare}"), code.replace('-', "_"), code.replace('-', "\u{2013}"), code.replace('-', "\u{00A0}"), format!("\u{FEFF}{code}\u{200B}")] {
            assert_eq!(normalize_gift_code(&typed).as_deref(), Some(code.as_str()), "{typed:?}");
        }
    }

    #[test]
    fn the_check_symbol_catches_every_single_typo_and_every_swap() {
        for seed in seeds() {
            let code = gift_code_from_bytes(seed);
            let good = symbols(&code);
            for at in 0..good.len() {
                for &other in ALPHABET.iter() {
                    if other == good[at] {
                        continue;
                    }
                    let mut typo = good.clone();
                    typo[at] = other;
                    assert_eq!(shape(&rebuild(&typo)), Shape::WrongCheck, "one wrong symbol at {at}");
                }
                for later in at + 1..good.len() {
                    if good[at] == good[later] {
                        continue;
                    }
                    let mut swapped = good.clone();
                    swapped.swap(at, later);
                    assert_eq!(shape(&rebuild(&swapped)), Shape::WrongCheck, "a swap of {at} and {later}");
                }
            }
        }
    }

    #[test]
    fn half_typed_foreign_and_overlong_input_is_told_apart() {
        let code = gift_code_from_bytes(seeds()[3]);
        assert_eq!(shape(""), Shape::Empty);
        assert_eq!(shape(" - "), Shape::Empty);
        assert_eq!(shape("bs"), Shape::Partial);
        assert_eq!(shape("BSG-"), Shape::Partial);
        assert_eq!(shape(&code[..12]), Shape::Partial);
        assert_eq!(shape(&code[..code.len() - 1]), Shape::Partial);
        assert_eq!(shape(&format!("{code}X")), Shape::TooLong);
        assert_eq!(shape("BSG-UUUUU"), Shape::BadCharacter, "U is not in the alphabet");
        assert_eq!(shape("BSG-12*45"), Shape::BadCharacter);
        assert_eq!(shape("BSG-1234\u{131}"), Shape::BadCharacter, "a dotless i is not read as a one");
        assert_eq!(shape("BSG-1234\u{130}"), Shape::BadCharacter);
        assert_eq!(shape("BSC-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA"), Shape::TooLong, "a credit key is not a gift code");
    }

    #[test]
    fn the_hint_is_the_last_four_symbols_before_the_check() {
        let code = gift_code_from_bytes(seeds()[3]);
        let data = &symbols(&code)[..GIFT_CODE_CHARS];
        assert_eq!(hint_of(&code).as_bytes(), &data[GIFT_CODE_CHARS - GIFT_CODE_HINT..]);
    }

    #[test]
    fn redemption_keeps_its_wire_shape() {
        assert_eq!(serde_json::to_string(&GiftRedeem { code: "BSG-X".into() }).unwrap(), r#"{"code":"BSG-X"}"#);
        assert_eq!(paths::copy_redeem("ab"), "/v1/copies/ab/gift-codes/redeem");
        let redeemed: GiftRedeemed = serde_json::from_str(r#"{"credits_micro":5000000,"balance":{"balance_micro":5000000,"reserved_micro":0,"available_micro":5000000}}"#).unwrap();
        assert_eq!((redeemed.credits_micro, redeemed.balance.available_micro, redeemed.balance.gift_micro), (5_000_000, 5_000_000, 0), "a server that doesn't split out gift credit reads as none");
        let split: Balance = serde_json::from_str(r#"{"balance_micro":9000000,"reserved_micro":3000000,"available_micro":6000000,"purchased_micro":4000000,"gift_micro":2000000,"gift_reserved_micro":3000000}"#).unwrap();
        assert_eq!((split.purchased_micro, split.gift_micro, split.gift_reserved_micro), (4_000_000, 2_000_000, 3_000_000), "free gift and the gift holding a storage guarantee come apart");
        assert_eq!(redeemed.balance.gift_reserved_micro, 0, "an older server reads as none held");
    }

    #[cfg(feature = "vectors")]
    #[test]
    fn the_shared_vectors_hold() {
        for v in crate::vectors::gift_codes().unwrap() {
            let bytes: [u8; GIFT_CODE_BYTES] = hex::decode(&v.bytes).unwrap().try_into().unwrap();
            assert_eq!(gift_code_from_bytes(bytes), v.code);
            assert_eq!(hint_of(&v.code), v.hint);
            for typed in &v.typed {
                assert_eq!(normalize_gift_code(typed).as_deref(), Some(v.code.as_str()), "{typed}");
            }
            for wrong in &v.wrong {
                assert_eq!(shape(wrong), Shape::WrongCheck, "{wrong}");
            }
        }
    }
}
