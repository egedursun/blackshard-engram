import { memo } from "react";
import { AudioLines, Film } from "lucide-react";

import { fileUrl, type MediaItem } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { AudioPlayer } from "@/components/media-player";
import { IconFill, TileCard, TileFrame, TileText, VideoFill } from "@/components/tile-card";
import { whenOf } from "@/pages/gallery/photo-card";

function MediaText({ item, label, category }: { item: MediaItem; label: string | null; category: string }) {
  return <TileText top={[category, whenOf(item.takenOn, item.createdAt)]} title={item.caption ?? label ?? item.originalName} titleMuted={!item.caption} detail={label} foot={[item.caption || label ? item.originalName : "", formatBytes(item.byteSize)]} />;
}

export const VideoCard = memo(function VideoCard({ item, label, category, onOpen }: { item: MediaItem; label: string | null; category: string; onOpen: (id: string) => void }) {
  return (
    <TileCard
      label={item.caption ?? item.originalName}
      onOpen={() => onOpen(item.id)}
      tile={
        <TileFrame>
          <VideoFill src={fileUrl(item.path)} fallback={Film} />
        </TileFrame>
      }
      text={<MediaText item={item} label={label} category={category} />}
    />
  );
});

export const AudioCard = memo(function AudioCard({ item, label, category, onOpen }: { item: MediaItem; label: string | null; category: string; onOpen: (id: string) => void }) {
  return (
    <TileCard
      label={item.caption ?? item.originalName}
      onOpen={() => onOpen(item.id)}
      tile={
        <TileFrame>
          <IconFill icon={AudioLines} tone="audio" />
        </TileFrame>
      }
      text={<MediaText item={item} label={label} category={category} />}
      after={<AudioPlayer item={item} />}
    />
  );
});
