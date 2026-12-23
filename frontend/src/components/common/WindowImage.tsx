import { useContext, useEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import { LayerDocument } from "./layer/Layer";

type Props = ImgHTMLAttributes<HTMLImageElement>;

function DetachedImage({ src, ...props }: Props & { src: string }) {
  const [image, setImage] = useState<{ path: string; url: string }>();
  const ref = useRef<HTMLImageElement>(null);
  const lazy = props.loading === "lazy";
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    async function load() {
      const response = await fetch(src, { signal, redirect: "error" });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return;
      const blob = await response.blob();
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      setImage({ path: src, url });
    }
    function start() {
      void load().catch(error => { if (!signal.aborted) console.warn("[calls] Could not load window image", error); });
    }
    let observer: IntersectionObserver | undefined;
    const node = ref.current;
    const view = node?.ownerDocument.defaultView;
    if (lazy && view && node) {
      observer = new view.IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer?.disconnect();
        start();
      }, { rootMargin: "64px" });
      observer.observe(node);
    } else start();
    return () => {
      observer?.disconnect();
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, lazy]);
  return <img {...props} ref={ref} src={image?.path === src ? image.url : undefined} />;
}

export function WindowImage({ src, ...props }: Props) {
  const owner = useContext(LayerDocument);
  return owner && owner !== globalThis.document && src?.startsWith("/dmedia/") ?
    <DetachedImage {...props} src={src} /> : <img {...props} src={src} />;
}
