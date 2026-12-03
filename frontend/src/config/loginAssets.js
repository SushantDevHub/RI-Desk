export const LOGIN_BG_LAYERS = [
  {
    key: 'sky',
    src: '/images/zoho-mountain-1x.avif',
    srcSet: '/images/zoho-mountain-2x.avif 2x, /images/zoho-mountain-1x.avif 1x',
    className: 'ri-login-bg-sky',
  },
  {
    key: 'agent',
    src: '/images/zoho-agent-1x.avif',
    srcSet: '/images/zoho-agent-2x.avif 2x, /images/zoho-agent-1x.avif 1x',
    className: 'ri-login-bg-agent',
  },
];

const preloadedImages = [];
let hasPreloaded = false;

/**
 * Fetches and decodes local login background assets into browser memory
 * so navigating or logging out to /login paints the background immediately.
 */
export function preloadLoginBackgrounds() {
  if (hasPreloaded || typeof window === 'undefined' || typeof Image === 'undefined') {
    return;
  }
  hasPreloaded = true;

  for (const layer of LOGIN_BG_LAYERS) {
    const img = new Image();
    img.decoding = 'sync';
    img.srcset = layer.srcSet;
    img.src = layer.src;
    if (typeof img.decode === 'function') {
      img.decode().catch(() => {});
    }
    preloadedImages.push(img);
  }
}
