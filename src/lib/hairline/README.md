# Our own Hairline figures

Most pictures in the app come straight from the `@lucasmarkes/hairline` package. The ones in `figures/` are ours, drawn the same way, for jobs the package has no figure for.

- `core/` is Hairline's drawing code, copied as it is from version 0.5.1 (MIT, see `core/LICENSE`), because the package doesn't export it. It's best left alone, so a newer copy can drop in.
- `mount.ts` turns a figure into something a page can show. It's a shorter version of the package's own `mount.ts`.
- `figures/` holds one file per figure. `sheet.ts` is a page of text with many answers, one per writing skill. `visits.ts` holds the five that set up Visitors.

`src/lib/skillFigures.ts` says which figure each skill gets, and `src/components/Figure.tsx` shows it.

A few rules keep them looking like one family. They're drawn in a 400 by 320 box. One line at a time is bright. There are no fills, shadows or words. And each figure answers the pointer, then goes back to rest.

The thin-line covers for content pieces with no image aren't figures, so they live in `src/lib/covers.ts`.
