// The names of the image styles and one line on each: what the Brand Kit's picker shows and what the kit learner reads.
// The drawing is in imageStyles.ts, which is heavy, so the browser loads only this list.
export const IMAGE_STYLES = [
  { id: "hairline", label: "Hairline", line: "Fine isometric line drawings, with one line in your color" },
  { id: "editorial", label: "Editorial", line: "A quiet page with a centered title, thin rules and one small drawing" },
  { id: "swiss", label: "Swiss", line: "One solid color and one huge object cut by the edge" },
  { id: "flat", label: "Flat", line: "Solid color shapes on a soft background" },
  { id: "duotone", label: "Duotone", line: "Two big silhouettes that mix where they overlap" },
  { id: "bento", label: "Bento", line: "Rounded tiles of different sizes, one idea in each" },
  { id: "glass", label: "Glass", line: "Frosted panels over your colors" },
  { id: "aurora", label: "Aurora", line: "Soft blurred light behind a large centered title" },
  { id: "glow", label: "Glow", line: "Lines of light on a dark background" },
  { id: "blueprint", label: "Blueprint", line: "White technical lines on a deep grid" },
  { id: "soft3d", label: "Soft 3D", line: "Chunky objects with depth and soft shadows" },
  { id: "emoji", label: "3D emoji", line: "Shiny, friendly 3D objects on your color" },
  { id: "sticker", label: "Sticker", line: "Cut-out stickers with a white edge, a little crooked" },
  { id: "papercut", label: "Paper cut", line: "Layers of cut paper with real depth" },
  { id: "watercolor", label: "Watercolor", line: "Loose washes in your colors with fine ink lines" },
  { id: "sketch", label: "Sketch", line: "Pencil lines and hatching on warm paper" },
  { id: "riso", label: "Riso print", line: "Two inks slightly out of line, with paper grain" },
  { id: "halftone", label: "Halftone", line: "Objects made of printed dots" },
  { id: "bauhaus", label: "Bauhaus", line: "A grid of circles, arcs and squares" },
  { id: "pattern", label: "Pattern", line: "Objects repeated like wrapping paper, the title on a card" },
  { id: "pixel", label: "Pixel", line: "Objects in big square pixels" },
  { id: "offset", label: "Offset", line: "Ink outlines with hard color shadows" },
] as const;
export type ImageStyleId = (typeof IMAGE_STYLES)[number]["id"];
export const isImageStyle = (v: unknown): v is ImageStyleId => IMAGE_STYLES.some((s) => s.id === v);
