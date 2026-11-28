import sanitizeHtml from "sanitize-html";

/**
 * Job descriptions come from third-party feeds: keep structure and links, drop everything that
 * can run code or break layout (scripts, styles, iframes, inline handlers, classes and styles).
 */
export function sanitizeDescription(html: string): string {
  return unwrapListWrappers(cleanHtml(html));
}

/**
 * Some feeds wrap list items in divs (<ul><div><li>…), which breaks list semantics for screen
 * readers. Inside a list, drop any div or p that sits between the list and its items.
 */
export function unwrapListWrappers(html: string): string {
  return html.replace(/<(ul|ol)>([\s\S]*?)<\/\1>/g, (_m, tag: string, inner: string) => {
    const items = inner.replace(/<\/?(div|p)>/g, "");
    return `<${tag}>${items}</${tag}>`;
  });
}

function cleanHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "div",
      "p",
      "br",
      "ul",
      "ol",
      "li",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "a",
      "h2",
      "h3",
      "h4",
      "blockquote",
      "code",
      "pre",
      "hr",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
    ],
    allowedAttributes: { a: ["href", "rel", "target"] },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      h1: "h3",
      h2: "h3",
      h5: "h4",
      h6: "h4",
      a: (tagName, attribs) => ({
        tagName,
        attribs: { ...attribs, rel: "nofollow noopener noreferrer", target: "_blank" },
      }),
    },
    exclusiveFilter: (frame) =>
      ["p", "li", "strong", "b", "em"].includes(frame.tag) &&
      !frame.text.trim() &&
      !frame.mediaChildren.length,
  });
}
