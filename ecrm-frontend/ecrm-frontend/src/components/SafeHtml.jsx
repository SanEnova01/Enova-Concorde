import React, { useMemo } from 'react';

// Muestra texto que puede traer HTML (correos, formularios públicos) sin ejecutar nada.
// Se analiza en un documento inerte y solo se reconstruyen como elementos de React las etiquetas
// permitidas, sin atributos salvo enlaces e imágenes con http(s). Nunca se inserta HTML directo.
const ALLOWED = new Set([
  'p', 'br', 'hr', 'b', 'strong', 'i', 'em', 'u', 's', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'pre', 'code', 'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'div', 'span'
]);
// Estas se descartan con todo su contenido; cualquier otra etiqueta desconocida conserva su texto
const DROPPED = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript', 'head', 'title', 'link', 'meta', 'base']);
const VOID = new Set(['br', 'hr', 'img']);
const TABLE_PARENTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr']);

const LINK_OK = /^(https?:|mailto:|tel:)/i;
const IMG_OK = /^https?:/i;

// "Juan <juan@tienda.com>" y "<https://...>" no son etiquetas: sin esto el navegador los oculta
const keepAngleText = (text) => String(text).replace(/<(?=[^\s<>"']+@[^\s<>]+>|https?:\/\/)/gi, '&lt;');

function toReact(node, key) {
  if (node.nodeType === 3) {
    if (TABLE_PARENTS.has(node.parentNode?.nodeName.toLowerCase()) && !node.nodeValue.trim()) return null;
    return node.nodeValue;
  }
  if (node.nodeType !== 1) return null;
  const tag = node.nodeName.toLowerCase();
  if (DROPPED.has(tag)) return null;

  const children = VOID.has(tag) ? undefined : [...node.childNodes].map(toReact);
  if (!ALLOWED.has(tag)) return <React.Fragment key={key}>{children}</React.Fragment>;

  const props = { key };
  if (tag === 'a') {
    const href = (node.getAttribute('href') || '').trim();
    if (LINK_OK.test(href)) Object.assign(props, { href, target: '_blank', rel: 'noopener noreferrer' });
  }
  if (tag === 'img') {
    const src = (node.getAttribute('src') || '').trim();
    if (!IMG_OK.test(src)) return null;
    Object.assign(props, { src, alt: node.getAttribute('alt') || '', style: { maxWidth: '100%' } });
  }
  return React.createElement(tag, props, children);
}

function SafeHtml({ html, ...rest }) {
  const content = useMemo(() => {
    const doc = new DOMParser().parseFromString(keepAngleText(html || ''), 'text/html');
    return [...doc.body.childNodes].map(toReact);
  }, [html]);
  return <div {...rest}>{content}</div>;
}

export default SafeHtml;
