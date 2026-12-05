import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { engagementImage } from '../lib/engagement';

export function ContentCover({ path, viewer }: { path?: string | null; viewer: string | null }) {
  const image = useQuery({ queryKey: ['engagement-image', viewer, path], enabled: !!path,
    queryFn: () => path ? engagementImage(path, viewer) : null, staleTime: 240_000 });
  return image.data ? <Image source={{ uri: image.data }} alt="" contentFit="cover"
    style={{ width: '100%', aspectRatio: 2, borderRadius: 12 }} /> : null;
}

