/** A brand's name in a table row that opens on a click: a button, so the keyboard can open the row too. The row does the opening. */
export function BrandButton({ open, children }: { open: boolean; children: React.ReactNode }) {
  return open ? (
    <button type="button" className="max-w-full min-w-0 text-left">
      {children}
    </button>
  ) : (
    children
  );
}
