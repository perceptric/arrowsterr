// A PDF's text on the server, for Knowledge and for files attached in the chat box (chatFiles.ts).

/** A PDF's text, its pages joined. */
export async function readPdf(base64: string): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(base64, "base64")));
  const { text } = await extractText(pdf, { mergePages: true });
  // Runs of spaces and tabs become one space: "a \t  b" → "a b". Line breaks stay: "a\nb" is left as it is.
  return String(text).replace(/[ \t]+/g, " ").trim();
}
