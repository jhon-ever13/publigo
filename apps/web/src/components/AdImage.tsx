import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { api, mediaUrl } from '../lib/api.js';

type Props = ImgHTMLAttributes<HTMLImageElement> & { src: string; authenticated?: boolean };

export function AdImage({ src, authenticated, alt, ...attributes }: Props) {
  const [image, setImage] = useState<{ path: string; url: string }>();
  useEffect(() => {
    if (!authenticated) return;
    const controller = new AbortController();
    let url: string | undefined;
    void api.privateImage(src, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setImage({ path: src, url });
    }).catch(() => {});
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, authenticated]);
  const url = authenticated ? (image?.path === src ? image.url : undefined) : mediaUrl(src);
  return url ? <img {...attributes} src={url} alt={alt} /> : null;
}
