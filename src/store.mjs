import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';

const FILE = path.join(import.meta.dirname, '..', 'data', 'store.json');
let data = null;

const blank = () => ({ favorites: {}, notes: {}, activity: [] });

export async function getStore() {
  if (data) return data;
  try {
    data = JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    data = blank();
  }
  data.favorites ||= {};
  data.notes ||= {};
  data.activity ||= [];
  return data;
}

export async function saveStore() {
  await mkdir(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  await writeFile(tmp, JSON.stringify(data, null, 2));
  await rename(tmp, FILE);
}

export async function logActivity(kind, device, detail = '') {
  const s = await getStore();
  s.activity.unshift({ at: new Date().toISOString(), kind, device, detail });
  s.activity = s.activity.slice(0, 60);
  await saveStore();
}
