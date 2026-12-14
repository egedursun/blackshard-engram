use std::collections::HashMap;

use super::*;

fn at(step: usize) -> Vec<f32> {
    let angle = step as f32 * std::f32::consts::PI / 8000.0;
    let mut v = vec![0f32; DIM];
    v[0] = angle.cos();
    v[1] = angle.sin();
    v
}

fn spread() -> Vec<Vec<f32>> {
    (0..question_order().len()).map(at).collect()
}

#[test]
fn a_chunk_takes_the_fields_of_its_five_nearest_examples_without_repeats() {
    let order = question_order();
    assert_eq!(order.len(), 1968);
    let examples = Examples::build(&spread(), &HashMap::new());
    assert_eq!(examples.len(), 1968, "every question is one example");
    let tags = examples.tags(&at(0));
    let expected: Vec<u16> = union(order.iter().take(NEAREST).filter_map(|q| schema::field_of(&q.id)));
    assert_eq!(tags, expected);
    assert!(!tags.is_empty() && tags.len() < NEAREST, "neighbouring questions share a field, so the tags do not repeat");
    assert!(tags.windows(2).all(|w| w[0] < w[1]));
}

#[test]
fn an_answer_stands_for_its_question_even_when_it_spans_several_chunks() {
    let order = question_order();
    let first = schema::field_of(&order[0].id).unwrap();
    let far = 1500;
    assert!(order[far - 3..=far + 3].iter().all(|q| schema::field_of(&q.id) != Some(first)));
    let before = Examples::build(&spread(), &HashMap::new());
    assert!(!before.tags(&at(far)).contains(&first));
    let answers = HashMap::from([(order[0].id.clone(), vec![at(far), at(far)])]);
    let after = Examples::build(&spread(), &answers);
    assert_eq!(after.len(), 1968, "an answer in several chunks is still one example");
    assert!(after.tags(&at(far)).contains(&first));
}

#[test]
fn a_vector_survives_the_index_round_trip_and_a_wrong_length_is_rejected() {
    let v = at(37);
    assert_eq!(from_text(&to_text(&v)), Some(v));
    assert_eq!(from_text(&to_text(&[1.0, 2.0])), None);
    assert_eq!(from_text("not base64!"), None);
    assert_eq!(stamp(None), "");
}
