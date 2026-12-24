use serde_json::Value;

use super::body::{paced, scene, Scene};

fn clip() -> Vec<u8> {
    (0..10_000u32).map(|i| (i % 251) as u8).collect()
}

async fn ask(sc: &Scene, method: reqwest::Method, path: &str, range: Option<&str>) -> (u16, reqwest::header::HeaderMap, Vec<u8>) {
    let mut request =
        sc.w.http
            .request(method, sc.w.url(path))
            .header("cookie", format!("engram_world={}", sc.cookie));
    if let Some(range) = range {
        request = request.header("range", range);
    }
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    (status, headers, response.bytes().await.unwrap().to_vec())
}

fn header(headers: &reqwest::header::HeaderMap, name: &str) -> String {
    headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("").to_string()
}

async fn served_like_a_media_file(sc: &Scene, path: &str, bytes: &[u8]) {
    let len = bytes.len();
    let (status, headers, body) = ask(sc, reqwest::Method::GET, path, None).await;
    assert_eq!(status, 200);
    assert_eq!(header(&headers, "accept-ranges"), "bytes");
    assert_eq!(header(&headers, "content-length"), len.to_string());
    assert_eq!(body, bytes);

    let (status, headers, body) = ask(sc, reqwest::Method::GET, path, Some("bytes=0-99")).await;
    assert_eq!(status, 206);
    assert_eq!(header(&headers, "content-range"), format!("bytes 0-99/{len}"));
    assert_eq!(header(&headers, "content-length"), "100");
    assert_eq!(body, &bytes[..100]);

    let (status, headers, body) = ask(sc, reqwest::Method::GET, path, Some("bytes=9000-")).await;
    assert_eq!(status, 206);
    assert_eq!(header(&headers, "content-range"), format!("bytes 9000-{}/{len}", len - 1));
    assert_eq!(body, &bytes[9000..]);

    let (status, _, body) = ask(sc, reqwest::Method::GET, path, Some("bytes=-10")).await;
    assert_eq!((status, body.as_slice()), (206, &bytes[len - 10..]));

    let (status, headers, body) = ask(sc, reqwest::Method::GET, path, Some(&format!("bytes={len}-"))).await;
    assert_eq!(status, 416);
    assert_eq!(header(&headers, "content-range"), format!("bytes */{len}"));
    assert!(body.is_empty());

    let (status, headers, body) = ask(sc, reqwest::Method::HEAD, path, None).await;
    assert_eq!(status, 200);
    assert_eq!(header(&headers, "content-length"), len.to_string());
    assert_eq!(header(&headers, "accept-ranges"), "bytes");
    assert!(body.is_empty());

    let (status, headers, _) = ask(sc, reqwest::Method::HEAD, path, Some("bytes=10-19")).await;
    assert_eq!((status, header(&headers, "content-range")), (206, format!("bytes 10-19/{len}")));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_attached_video_is_served_in_byte_ranges_so_it_can_play_and_seek() {
    let sc = scene(paced(20)).await;
    let bytes = clip();
    let uploaded =
        sc.w.http
            .post(sc.w.url("/api/attachments?name=klip.mp4"))
            .header("cookie", format!("engram_world={}", sc.cookie))
            .header("content-type", "video/mp4")
            .body(bytes.clone())
            .send()
            .await
            .unwrap();
    assert_eq!(uploaded.status().as_u16(), 201);
    let view: Value = uploaded.json().await.unwrap();
    let path = format!("/api/attachments/{}", view["attachment_id"]);
    served_like_a_media_file(&sc, &path, &bytes).await;
    let (_, headers, _) = ask(&sc, reqwest::Method::GET, &path, Some("bytes=0-1")).await;
    assert_eq!(header(&headers, "content-type"), "video/mp4");
    assert!(header(&headers, "content-disposition").starts_with("inline"));
    assert_eq!(ask(&sc, reqwest::Method::GET, "/api/attachments/999999", Some("bytes=0-1")).await.0, 404);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_song_through_the_blackshard_proxy_is_streamed_in_byte_ranges() {
    let sc = scene(paced(20)).await;
    let bytes = clip();
    sc.fake.put_file("song1.mp3", "audio/mpeg", bytes.clone());
    let path = "/api/made/file/song1?ext=mp3";
    served_like_a_media_file(&sc, path, &bytes).await;
    let asks = sc.fake.file_asks();
    assert!(
        asks.iter().any(|(name, range)| name == "song1.mp3" && range.as_deref() == Some("bytes=0-99")),
        "{asks:?}"
    );
    let (_, headers, _) = ask(&sc, reqwest::Method::GET, path, Some("bytes=0-1")).await;
    assert_eq!(header(&headers, "content-type"), "audio/mpeg");
    assert_eq!(ask(&sc, reqwest::Method::GET, "/api/made/file/gone?ext=mp3", Some("bytes=0-1")).await.0, 404);
}
