// Workers bundle: iconv-lite's dynamic requires break esbuild. The API only handles UTF-8.
module.exports = {
  encodingExists: (name) => /^utf-?8$/i.test(String(name)),
  decode: (buffer) => new TextDecoder("utf-8").decode(buffer),
  encode: (text) => new TextEncoder().encode(String(text)),
};
