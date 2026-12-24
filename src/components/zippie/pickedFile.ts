// Files people pick or paste for Zippie, read in the browser: in the chat box and in Knowledge.

/** A file ready to send: text as text, the rest as base64 for the server to read (lib/chatFiles.ts). */
export type PickedFile = { name: string; content?: string; pdf?: string; office?: string; image?: string };

export const FILE_TYPES = ".pdf,.docx,.xlsx,.xlsm,.csv,.txt,.md,.markdown,.json,.html,.htm,.xml,.png,.jpg,.jpeg,.webp,.gif";

/** Pictures are sent no bigger than this: enough to read a screenshot, and small enough to keep in the chat. */
const PICTURE_EDGE = 2000;
const PICTURE_BYTES = 1_000_000;

async function base64(f: Blob): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** A picture as it is when it's small enough, or drawn again smaller. Opening it here also proves it isn't damaged. */
async function picture(f: File): Promise<Blob> {
  const cant = `Couldn't open ${f.name}. Save it as a PNG or JPG and try again.`;
  const img = await createImageBitmap(f).catch(() => {
    throw new Error(cant);
  });
  const scale = Math.min(1, PICTURE_EDGE / Math.max(img.width, img.height));
  if (scale === 1 && f.size <= PICTURE_BYTES && ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(f.type)) return f;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const draw = canvas.getContext("2d");
  if (!draw) throw new Error(cant);
  // A JPEG has no see-through parts, and they would turn black.
  draw.fillStyle = "white";
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!out) throw new Error(cant);
  return out;
}

export async function readFile(f: File): Promise<PickedFile> {
  if (f.size > 10_000_000) throw new Error(`${f.name} is over 10 MB.`);
  const ext = f.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || f.type === "application/pdf") return { name: f.name, pdf: await base64(f) };
  // Old .doc and .xls files go too: the server says how to save them in the new format.
  if (["docx", "xlsx", "xlsm", "doc", "xls"].includes(ext)) return { name: f.name, office: await base64(f) };
  if (f.type.startsWith("image/") && f.type !== "image/svg+xml") return { name: f.name, image: await base64(await picture(f)) };
  const content = await f.text();
  // Text never holds a null character; almost every other kind of file does.
  if (content.includes("\0")) throw new Error(`Zippie can't read ${f.name}. Try a PDF, Word, Excel, text or picture file.`);
  return { name: f.name, content };
}
