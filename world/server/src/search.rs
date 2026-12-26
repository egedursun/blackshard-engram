pub fn fold(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            'İ' | 'I' | 'ı' | 'i' | 'î' | 'Î' => out.push('i'),
            'Ş' | 'ş' => out.push('s'),
            'Ğ' | 'ğ' => out.push('g'),
            'Ü' | 'ü' | 'û' | 'Û' => out.push('u'),
            'Ö' | 'ö' => out.push('o'),
            'Ç' | 'ç' => out.push('c'),
            'Â' | 'â' => out.push('a'),
            other => out.extend(other.to_lowercase()),
        }
    }
    out
}

pub fn words(text: &str) -> Vec<String> {
    fold(text)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

pub fn query_fits(text: &str) -> bool {
    text.chars().count() <= crate::rules::SEARCH_CHARS_MAX && words(text).len() <= crate::rules::SEARCH_WORDS_MAX
}

pub fn match_query(text: &str) -> Option<String> {
    let words = words(text);
    if words.is_empty() {
        return None;
    }
    Some(words.iter().map(|w| format!("\"{w}\"*")).collect::<Vec<_>>().join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turkish_letters_fold_to_their_plain_forms_in_both_cases() {
        assert_eq!(fold("İSTANBUL ışığı Şeker ÇAĞRI Ödül Üzüm"), "istanbul isigi seker cagri odul uzum");
        assert_eq!(fold("KIRMIZI"), fold("kırmızı"));
        assert_eq!(fold("Iğdır"), "igdir");
    }

    #[test]
    fn a_query_becomes_prefix_terms_and_punctuation_cannot_reach_fts() {
        assert_eq!(match_query("  Şarkı  söyle! "), Some("\"sarki\"* \"soyle\"*".into()));
        assert_eq!(match_query("\" OR * NEAR("), Some("\"or\"* \"near\"*".into()));
        assert_eq!(match_query("  ?! "), None);
    }
}
