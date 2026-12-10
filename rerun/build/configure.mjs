import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const changes = new Map([
  ["https://rerun-app.invalid", process.env.NEXT_PUBLIC_APP_URL],
  ["https://rerun-db.invalid", process.env.NEXT_PUBLIC_SUPABASE_URL],
  ["rerun_public_key_at_install", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY],
]);

// Only URL origins and public API keys may enter the precompiled JS and HTML.
for (const [marker, value] of changes) {
  const allowed = marker.startsWith("https:")
    ? /^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/i
    : /^[a-zA-Z0-9._-]+$/;
  if (!value || !allowed.test(value)) throw new Error("Missing or invalid public setting for " + marker);
}

async function configure(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await configure(path);
    else if (/\.(js|json|html|rsc|body|txt)$/.test(entry.name)) {
      const original = await readFile(path, "utf8");
      let result = original;
      for (const [marker, value] of changes) result = result.replaceAll(marker, value);
      if (result !== original) await writeFile(path, result);
    }
  }
}

await configure(".next");
