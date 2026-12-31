const SHORT_TO_LONG = Object.freeze({"e":"effect","r":"roll","p":"page","n":"name","t":"type","k":"rank","s":"sin","d":"dice","l":"skills","c":"desc","o":"slot","u":"source","v":"pages","m":"max"});
export function expandEmbeddedJson(value) {
  if (Array.isArray(value)) { for (const item of value) expandEmbeddedJson(item); return value; }
  if (!value || typeof value !== "object") return value;
  for (const shortKey of Object.keys(value)) {
    const longKey = SHORT_TO_LONG[shortKey];
    if (longKey) {
      if (Object.prototype.hasOwnProperty.call(value, longKey)) throw new Error("Embedded JSON key collision: " + shortKey + " / " + longKey);
      value[longKey] = value[shortKey];
      delete value[shortKey];
    }
    expandEmbeddedJson(value[longKey || shortKey]);
  }
  return value;
}
export function parseEmbeddedJson(html, id) {
  const open = '<script id="' + id + '" type="application/json">';
  const start = html.indexOf(open);
  if (start < 0) throw new Error("Embedded JSON not found: " + id);
  const contentStart = start + open.length;
  const end = html.indexOf("</script>", contentStart);
  if (end < 0) throw new Error("Embedded JSON is not closed: " + id);
  return expandEmbeddedJson(JSON.parse(html.slice(contentStart, end)));
}
