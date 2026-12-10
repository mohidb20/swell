declare module 'wawoff2' {
  const w: { decompress(buf: Uint8Array): Promise<Uint8Array> };
  export default w;
}
