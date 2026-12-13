// A small in-memory stand-in for Supabase Storage, beside fakeDb.ts: files by "<bucket>/<path>", with the upload, copy
// and public-address calls the image code uses. As in Supabase, a copy onto a file that is already there fails.

type Reply<T> = { data: T; error: null } | { data: null; error: { message: string } };

const PUBLIC_ROOT = "https://storage.test";
const fail = (message: string): Reply<never> => ({ data: null, error: { message } });

export type FakeStorage = ReturnType<typeof fakeStorage>;

export function fakeStorage() {
  const files: Record<string, Uint8Array> = {};
  const key = (bucket: string, path: string) => `${bucket}/${path}`;
  return {
    files,
    from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array, opts: { upsert?: boolean } = {}): Promise<Reply<{ path: string }>> => {
        if (files[key(bucket, path)] && !opts.upsert) return fail("The resource already exists");
        files[key(bucket, path)] = bytes;
        return { data: { path }, error: null };
      },
      copy: async (from: string, to: string): Promise<Reply<{ path: string }>> => {
        const bytes = files[key(bucket, from)];
        if (!bytes) return fail("Object not found");
        if (files[key(bucket, to)]) return fail("The resource already exists");
        files[key(bucket, to)] = bytes;
        return { data: { path: to }, error: null };
      },
      getPublicUrl: (path: string) => ({ data: { publicUrl: `${PUBLIC_ROOT}/${key(bucket, path)}` } }),
    }),
  };
}

/** A fakeDb with storage: the same tables, plus `storage` and its `files`. */
export const withStorage = <D extends object>(db: D) => {
  const storage = fakeStorage();
  return Object.assign(db, { storage, files: storage.files });
};
