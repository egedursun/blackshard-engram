use futures_util::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use serde::de::DeserializeOwned;
use serde::Serialize;

pub const PROTOCOL: libp2p::StreamProtocol = libp2p::StreamProtocol::new("/blackshard/mobile/1");
pub const MAX_HEADER: usize = 64 * 1024 * 1024;
pub const UNPAIRED_HEADER: usize = 16 * 1024;
pub const CHUNK: usize = 64 * 1024;
const MESSAGE: usize = 8000;

pub async fn read_frame<S: AsyncRead + Unpin>(stream: &mut S, limit: usize) -> std::io::Result<Vec<u8>> {
    let mut len = [0u8; 4];
    stream.read_exact(&mut len).await?;
    let len = u32::from_be_bytes(len) as usize;
    if len > limit {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "frame too large"));
    }
    let mut buf = vec![0u8; len];
    stream.read_exact(&mut buf).await?;
    Ok(buf)
}

pub async fn write_frame<S: AsyncWrite + Unpin>(stream: &mut S, bytes: &[u8]) -> std::io::Result<()> {
    let len = u32::try_from(bytes.len()).map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidInput, "frame too large"))?;
    stream.write_all(&len.to_be_bytes()).await?;
    stream.flush().await?;
    for piece in bytes.chunks(MESSAGE) {
        stream.write_all(piece).await?;
        stream.flush().await?;
    }
    Ok(())
}

pub async fn read_json<T: DeserializeOwned, S: AsyncRead + Unpin>(stream: &mut S, limit: usize) -> std::io::Result<T> {
    let bytes = read_frame(stream, limit).await?;
    serde_json::from_slice(&bytes).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
}

pub async fn write_json<T: Serialize, S: AsyncWrite + Unpin>(stream: &mut S, value: &T) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(value).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    write_frame(stream, &bytes).await
}

pub async fn read_body<S: AsyncRead + Unpin>(stream: &mut S, limit: usize) -> std::io::Result<Vec<u8>> {
    let mut body = Vec::new();
    loop {
        let chunk = read_frame(stream, CHUNK).await?;
        if chunk.is_empty() {
            return Ok(body);
        }
        if body.len() + chunk.len() > limit {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "body too large"));
        }
        body.extend_from_slice(&chunk);
    }
}

pub async fn write_body<S: AsyncWrite + Unpin>(stream: &mut S, bytes: &[u8]) -> std::io::Result<()> {
    for chunk in bytes.chunks(CHUNK) {
        write_frame(stream, chunk).await?;
    }
    write_frame(stream, &[]).await
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn frames_and_bodies_survive_the_round_trip_and_oversized_frames_are_refused() {
        let mut wire = futures_util::io::Cursor::new(Vec::new());
        super::write_json(&mut wire, &serde_json::json!({"t": "call", "cmd": "chat_list"})).await.unwrap();
        let body: Vec<u8> = (0..200_000u32).map(|n| (n % 251) as u8).collect();
        super::write_body(&mut wire, &body).await.unwrap();
        wire.set_position(0);
        let header: serde_json::Value = super::read_json(&mut wire, super::UNPAIRED_HEADER).await.unwrap();
        assert_eq!(header["cmd"], "chat_list");
        assert_eq!(super::read_body(&mut wire, 1 << 20).await.unwrap(), body);
        let mut big = futures_util::io::Cursor::new(Vec::new());
        super::write_frame(&mut big, &vec![0u8; super::CHUNK + 1]).await.unwrap();
        big.set_position(0);
        assert!(super::read_frame(&mut big, super::CHUNK).await.is_err());
    }
}
